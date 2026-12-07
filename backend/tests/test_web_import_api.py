"""Web preview API: preview, list, reopen, cancel and zero formal writes."""

from __future__ import annotations

import asyncio
import socket
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import USER_ID_HEADER

USER_A = "user-a"
USER_B = "user-b"
HEADERS_A = {USER_ID_HEADER: USER_A}
HEADERS_B = {USER_ID_HEADER: USER_B}
PUBLIC_IP = "93.184.216.34"

ARTICLE = """<!doctype html>
<html><head><title>特征值分解入门 - 示例站</title><meta charset="utf-8"></head>
<body><article><h1>特征值分解入门</h1>
<p>第一段：矩阵的特征值描述线性变换的缩放比例。这是足够长的正文，用来验证中文正文可以稳定提取。</p>
<p>第二段：特征向量在变换后方向保持不变。第二段同样包含足够多的文字，避免被当成噪声过滤。</p>
</article></body></html>
"""


class FakeWriter:
    def __init__(self, peer: tuple[str, int]) -> None:
        self._peer = peer

    def get_extra_info(self, name: str) -> object:
        return self._peer if name == "peername" else None

    def write(self, _value: bytes) -> None:
        return None

    async def drain(self) -> None:
        return None

    def close(self) -> None:
        return None

    async def wait_closed(self) -> None:
        return None


def make_connection(body: bytes = ARTICLE.encode(), content_type: str = "text/html"):
    response = (
        f"HTTP/1.1 200 OK\r\nContent-Length: {len(body)}\r\nContent-Type: {content_type}\r\n\r\n"
    ).encode("ascii") + body

    async def factory(
        host: str, port: int, **_kwargs: object
    ) -> tuple[asyncio.StreamReader, FakeWriter]:
        reader = asyncio.StreamReader()
        reader.feed_data(response)
        reader.feed_eof()
        return reader, FakeWriter((host, port))

    return factory


@pytest.fixture
def settings(migrated_database_url: str) -> Settings:
    return Settings(
        _env_file=None,
        database_url=migrated_database_url,
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
    )


@pytest.fixture
def client(
    settings: Settings, header_identity_resolver, migrated_database_url: str
) -> Iterator[TestClient]:
    async def public_dns(
        _self: asyncio.AbstractEventLoop, _host: str, port: int, **_kwargs: object
    ) -> list[tuple[int, int, int, str, tuple[str, int]]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (PUBLIC_IP, port))]

    original = asyncio.BaseEventLoop.getaddrinfo
    asyncio.BaseEventLoop.getaddrinfo = public_dns  # type: ignore[method-assign]
    app: FastAPI = create_app(
        settings,
        identity_resolver=header_identity_resolver,
        web_connection_factory=make_connection(),
    )
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        asyncio.BaseEventLoop.getaddrinfo = original  # type: ignore[method-assign]


def _project(client: TestClient) -> str:
    response = client.post("/api/projects", json={"name": "网页学习"}, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _preview(client: TestClient, project_id: str | None = None) -> dict[str, Any]:
    body: dict[str, Any] = {"url": "https://example.org/article"}
    if project_id is not None:
        body["projectId"] = project_id
    response = client.post("/api/resources/web/previews", json=body, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return response.json()


def test_preview_list_detail_cancel_and_zero_formal_writes(client: TestClient) -> None:
    project_id = _project(client)
    before_resources = client.get("/api/resources", headers=HEADERS_A).json()
    before_activities = client.get("/api/activities", headers=HEADERS_A).json()

    created = _preview(client, project_id)
    assert created["projectId"] == project_id
    assert created["title"].startswith("特征值分解入门")
    assert created["sourceName"] == "example.org"
    assert created["paragraphCount"] >= 3
    assert "text" not in created
    assert created["excerpt"]

    listed = client.get("/api/resources/web/previews", headers=HEADERS_A).json()["items"]
    assert [item["candidateId"] for item in listed] == [created["candidateId"]]
    assert "text" not in listed[0]

    detail = client.get(f"/api/resources/web/previews/{created['candidateId']}", headers=HEADERS_A)
    assert detail.status_code == 200
    assert "特征值描述线性变换" in detail.json()["text"]
    assert detail.json()["expiresAt"]

    assert client.get("/api/resources", headers=HEADERS_A).json() == before_resources
    assert client.get("/api/activities", headers=HEADERS_A).json() == before_activities

    cancel = client.delete(
        f"/api/resources/web/previews/{created['candidateId']}", headers=HEADERS_A
    )
    assert cancel.status_code == 204
    assert (
        client.delete(
            f"/api/resources/web/previews/{created['candidateId']}", headers=HEADERS_A
        ).status_code
        == 204
    )
    assert client.get("/api/resources/web/previews", headers=HEADERS_A).json()["items"] == []
    gone = client.get(f"/api/resources/web/previews/{created['candidateId']}", headers=HEADERS_A)
    assert gone.status_code == 410
    assert gone.json()["code"] == "web_preview_cancelled"


def test_preview_capacity_and_cross_account(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.domain import web_import

    monkeypatch.setattr(web_import, "MAX_PENDING_PREVIEWS", 1)
    first = _preview(client)
    second = client.post(
        "/api/resources/web/previews",
        json={"url": "https://example.org/article"},
        headers=HEADERS_A,
    )
    assert second.status_code == 409
    assert second.json()["code"] == "web_preview_capacity_reached"

    assert client.get("/api/resources/web/previews", headers=HEADERS_B).json()["items"] == []
    foreign = client.get(f"/api/resources/web/previews/{first['candidateId']}", headers=HEADERS_B)
    assert foreign.status_code == 404
    assert foreign.json()["code"] == "web_preview_not_found"


def test_preview_rejects_wrong_project_and_fetch_failures(client: TestClient) -> None:
    other_project = client.post(
        "/api/projects", json={"name": "别人的项目"}, headers=HEADERS_B
    ).json()["id"]
    stolen = client.post(
        "/api/resources/web/previews",
        json={"url": "https://example.org/article", "projectId": other_project},
        headers=HEADERS_A,
    )
    assert stolen.status_code == 404
    assert stolen.json()["code"] == "web_preview_project_unavailable"

    invalid = client.post(
        "/api/resources/web/previews",
        json={"url": "http://127.0.0.1/article"},
        headers=HEADERS_A,
    )
    assert invalid.status_code == 422
    assert invalid.json()["code"] == "web_preview_private_address"

    assert client.get("/api/resources", headers=HEADERS_A).json() == []


def test_confirm_creates_one_web_resource_and_replay_follows_its_life(
    client: TestClient,
) -> None:
    project_id = _project(client)
    preview = _preview(client, project_id)

    confirmed = client.post(
        f"/api/resources/web/previews/{preview['candidateId']}/confirm",
        headers=HEADERS_A,
    )
    assert confirmed.status_code == 201, confirmed.text
    resource = confirmed.json()
    assert resource["type"] == "web"
    assert resource["sourceUrl"] == "https://example.org/article"
    assert resource["projectIds"] == [project_id]
    assert "file" not in resource
    assert resource["webSnapshot"]["resolvedUrl"] == "https://example.org/article"
    assert resource["webSnapshot"]["textBytes"] > 0

    replay = client.post(
        f"/api/resources/web/previews/{preview['candidateId']}/confirm",
        headers=HEADERS_A,
    )
    assert replay.status_code == 200
    assert replay.json()["id"] == resource["id"]

    foreign = client.post(
        f"/api/resources/web/previews/{preview['candidateId']}/confirm",
        headers=HEADERS_B,
    )
    assert foreign.status_code == 404

    listed = client.get("/api/resources", headers=HEADERS_A).json()
    assert [item["id"] for item in listed] == [resource["id"]]
    assert listed[0]["webSnapshot"]["requestedUrl"] == "https://example.org/article"

    deleted = client.delete(f"/api/resources/{resource['id']}", headers=HEADERS_A)
    assert deleted.status_code == 204
    deleted_replay = client.post(
        f"/api/resources/web/previews/{preview['candidateId']}/confirm",
        headers=HEADERS_A,
    )
    assert deleted_replay.status_code == 410
    assert deleted_replay.json()["code"] == "web_preview_resource_deleted"


def test_confirmed_replay_after_project_unlink_does_not_recreate_the_link(
    client: TestClient,
) -> None:
    project_id = _project(client)
    preview = _preview(client, project_id)
    resource = client.post(
        f"/api/resources/web/previews/{preview['candidateId']}/confirm",
        headers=HEADERS_A,
    ).json()

    unlinked = client.patch(
        f"/api/resources/{resource['id']}",
        json={"projectIds": []},
        headers=HEADERS_A,
    )
    assert unlinked.status_code == 200
    assert unlinked.json()["projectIds"] == []

    replay = client.post(
        f"/api/resources/web/previews/{preview['candidateId']}/confirm",
        headers=HEADERS_A,
    )
    assert replay.status_code == 200
    assert replay.json()["id"] == resource["id"]
    assert replay.json()["projectIds"] == []
