"""Mentor focus and citation verification against a stored web snapshot."""

from __future__ import annotations

import asyncio
import base64
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.db.session import create_database
from app.domain.projects import ProjectDraft, ProjectService
from app.mentor.fake_runtime import FakeMentorRuntime
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow
from app.models.web_import import ResourceWebSnapshotRow

USER = "user-a"
HEADERS = {"X-User-ID": USER}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
RESOURCE_ID = "r-focus"
TEXT = "第一段：特征值描述线性变换。\n\n第二段：特征向量方向保持不变。"


async def _insert_snapshot(database_url: str, project_id: str) -> None:
    database = create_database(database_url)
    try:
        now = datetime.now(UTC)
        async with database.session_factory() as session:
            resource = ResourceRow(
                id=RESOURCE_ID,
                user_id=USER,
                title="焦点文章",
                type="web",
                source_name="example.org",
                source_url="https://example.org/article",
                summary_basis="none",
                keywords=[],
                created_at=now,
                updated_at=now,
            )
            resource.snapshot = ResourceWebSnapshotRow(
                resource_id=RESOURCE_ID,
                requested_url="https://example.org/article",
                resolved_url="https://example.org/article",
                content_type="text/html; charset=utf-8",
                charset="utf-8",
                text=TEXT,
                text_bytes=len(TEXT.encode()),
                html_sha256="h" * 64,
                text_sha256="t" * 64,
                extractor_version="trafilatura-2.4.0",
                coverage={
                    "htmlBytes": 1000,
                    "textChars": len(TEXT),
                    "paragraphCount": 2,
                    "characterLimit": 400_000,
                    "paragraphLimit": 5_000,
                    "truncated": False,
                    "truncationReason": None,
                },
                fetched_at=now,
                created_at=now,
            )
            session.add_all(
                [
                    resource,
                    ResourceProjectRow(resource_id=RESOURCE_ID, project_id=project_id),
                ]
            )
            await session.commit()
    finally:
        await database.dispose()


async def _project(database_url: str) -> str:
    database = create_database(database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                USER, ProjectDraft(name="焦点项目")
            )
            return project.id
    finally:
        await database.dispose()


@pytest.fixture
def client(migrated_database_url: str, header_identity_resolver) -> Iterator[TestClient]:
    settings = Settings(
        _env_file=None,
        database_url=migrated_database_url,
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
        mentor_enabled=True,
        mentor_credential_key=MENTOR_KEY,
    )
    app: FastAPI = create_app(
        settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=FakeMentorRuntime(),
    )
    with TestClient(app) as test_client:
        yield test_client


def _credential(client: TestClient) -> None:
    response = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret"},
            "model": "fake-model",
        },
        headers=HEADERS,
    )
    assert response.status_code == 201, response.text


def _session(client: TestClient, project_id: str) -> str:
    response = client.post("/api/mentor/sessions", json={"projectId": project_id}, headers=HEADERS)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _messages(client: TestClient, session_id: str) -> list[dict[str, Any]]:
    response = client.get(f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS)
    assert response.status_code == 200, response.text
    items: list[dict[str, Any]] = response.json()["items"]
    return items


def test_focus_citation_and_unlink_boundary(client: TestClient, migrated_database_url: str) -> None:
    project_id = asyncio.run(_project(migrated_database_url))
    asyncio.run(_insert_snapshot(migrated_database_url, project_id))
    _credential(client)
    session_id = _session(client, project_id)
    select = client.put(
        f"/api/mentor/sessions/{session_id}/resources",
        json={"resourceIds": [RESOURCE_ID]},
        headers=HEADERS,
    )
    assert select.status_code == 200, select.text

    with client.stream(
        "POST",
        f"/api/mentor/sessions/{session_id}/messages",
        json={
            "content": "这句话怎么理解？",
            "answerScope": "selected",
            "focus": {"resourceId": RESOURCE_ID, "paragraphId": "p1"},
        },
        headers=HEADERS,
    ) as response:
        assert response.status_code == 200, response.text
        "".join(response.iter_text())

    assistant = [item for item in _messages(client, session_id) if item["role"] == "assistant"][-1]
    assert assistant["status"] == "complete"
    citations = assistant["citations"]
    assert len(citations) == 1
    assert citations[0]["resourceId"] == RESOURCE_ID
    assert citations[0]["paragraphId"] == "p1"
    assert citations[0]["quote"] == TEXT.split("\n\n")[1]

    segment = client.get(
        f"/api/resources/{RESOURCE_ID}/segments/p1?projectId={project_id}",
        headers=HEADERS,
    )
    assert segment.status_code == 200
    assert segment.json()["text"] == citations[0]["quote"]

    unlinked = client.patch(
        f"/api/resources/{RESOURCE_ID}",
        json={"projectIds": []},
        headers=HEADERS,
    )
    assert unlinked.status_code == 200, unlinked.text
    assert (
        client.get(
            f"/api/resources/{RESOURCE_ID}/segments/p1?projectId={project_id}",
            headers=HEADERS,
        ).status_code
        == 404
    )
    with client.stream(
        "POST",
        f"/api/mentor/sessions/{session_id}/messages",
        json={
            "content": "再解释一次",
            "answerScope": "selected",
            "focus": {"resourceId": RESOURCE_ID, "paragraphId": "p1"},
        },
        headers=HEADERS,
    ) as response:
        assert response.status_code == 404

    deleted = client.delete(f"/api/resources/{RESOURCE_ID}", headers=HEADERS)
    assert deleted.status_code == 204
    assert (
        client.get(
            f"/api/resources/{RESOURCE_ID}/segments/p1?projectId={project_id}",
            headers=HEADERS,
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/resources/{RESOURCE_ID}/text?projectId={project_id}",
            headers=HEADERS,
        ).status_code
        == 404
    )


def test_quick_practice_rejects_web_snapshot(
    client: TestClient, migrated_database_url: str
) -> None:
    project_id = asyncio.run(_project(migrated_database_url))
    asyncio.run(_insert_snapshot(migrated_database_url, project_id))

    response = client.post(
        f"/api/resources/{RESOURCE_ID}/quick-practice",
        json={"projectId": project_id, "clientRequestId": "req-web-1"},
        headers=HEADERS,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "practice_unsupported_format"
    assessments = client.get(f"/api/assessments?projectId={project_id}", headers=HEADERS)
    assert assessments.status_code == 200
    assert assessments.json() == []
