"""Mentor credentials: encryption, ownership and fail-closed behavior."""

from __future__ import annotations

import base64
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import IdentityResolver
from app.core.secret_box import SecretBox, SecretBoxError
from app.mentor.fake_runtime import FakeMentorRuntime
from app.models.mentor import MentorCredentialRow

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
SECRET = "sk-test-do-not-leak"


def _settings(database_url: str) -> Settings:
    return Settings(
        _env_file=None,
        database_url=database_url,
        mentor_enabled=True,
        mentor_credential_key=KEY,
    )


@pytest.fixture
def credential_client(
    migrated_database_url: str, header_identity_resolver: IdentityResolver
) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        _settings(migrated_database_url),
        identity_resolver=header_identity_resolver,
        mentor_runtime=FakeMentorRuntime(),
    )
    with TestClient(app) as client:
        yield client


def _create(client: TestClient, secret: str, name: str | None = None) -> dict[str, Any]:
    payload: dict[str, object] = {
        "credential": {"type": "fake_credential", "api_key": secret},
        "model": "fake-model",
        "parameters": {"temperature": 0.2},
    }
    if name is not None:
        payload["name"] = name
    response = client.post("/api/mentor/credentials", json=payload, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    assert secret not in response.text
    return response.json()  # type: ignore[no-any-return]


def test_secret_box_round_trip_and_aad() -> None:
    box = SecretBox.from_base64(KEY)
    token = box.encrypt({"type": "fake", "api_key": SECRET}, aad="aad-a")
    assert SECRET not in token.token
    assert box.decrypt(token.token, aad="aad-a", format_version=1)["api_key"] == SECRET
    with pytest.raises(SecretBoxError):
        box.decrypt(token.token, aad="aad-b", format_version=1)
    with pytest.raises(SecretBoxError):
        box.decrypt(token.token, aad="aad-a", format_version=2)


def test_missing_key_fails_closed() -> None:
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            database_url="sqlite+aiosqlite:///unused.db",
            mentor_enabled=True,
            mentor_credential_key=SecretStr(""),
        )
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            database_url="sqlite+aiosqlite:///unused.db",
            mentor_enabled=True,
            mentor_credential_key=base64.b64encode(b"short").decode(),
        )


def test_credential_api_never_returns_secret(credential_client: TestClient) -> None:
    created = _create(credential_client, SECRET, name="我的 Key")
    assert created["provider"] == "fake_credential"
    assert created["name"] == "我的 Key"
    assert created["isActive"] is True
    assert created["id"]

    listed = credential_client.get("/api/mentor/credentials", headers=HEADERS_A)
    assert listed.status_code == 200
    assert SECRET not in listed.text
    body = listed.json()
    assert body["activeId"] == created["id"]
    assert [item["id"] for item in body["items"]] == [created["id"]]

    other = credential_client.get("/api/mentor/credentials", headers=HEADERS_B)
    assert other.json() == {"items": [], "activeId": None}


async def test_secret_is_ciphertext_in_database(
    credential_client: TestClient, migrated_session: AsyncSession
) -> None:
    _create(credential_client, SECRET)
    row = await migrated_session.scalar(select(MentorCredentialRow))
    assert row is not None
    assert SECRET not in row.secret_ciphertext
    assert row.format_version == 1
    assert row.key_version == 1
    assert row.name == "fake_credential"
    assert row.is_active is True


def test_multiple_credentials_activate_and_fallback(credential_client: TestClient) -> None:
    first = _create(credential_client, "first-secret", name="第一把")
    second = _create(credential_client, "second-secret", name="第二把")
    assert first["isActive"] is True
    assert second["isActive"] is False

    activated = credential_client.post(
        f"/api/mentor/credentials/{second['id']}/activate", headers=HEADERS_A
    )
    assert activated.status_code == 200
    assert activated.json()["isActive"] is True
    items = credential_client.get("/api/mentor/credentials", headers=HEADERS_A).json()
    assert items["activeId"] == second["id"]
    assert {item["id"] for item in items["items"] if item["isActive"]} == {second["id"]}

    deleted = credential_client.delete(f"/api/mentor/credentials/{second['id']}", headers=HEADERS_A)
    assert deleted.status_code == 204
    remaining = credential_client.get("/api/mentor/credentials", headers=HEADERS_A).json()
    assert [item["id"] for item in remaining["items"]] == [first["id"]]
    assert remaining["activeId"] == first["id"]

    assert (
        credential_client.delete(
            f"/api/mentor/credentials/{first['id']}", headers=HEADERS_A
        ).status_code
        == 204
    )
    assert credential_client.get("/api/mentor/credentials", headers=HEADERS_A).json() == {
        "items": [],
        "activeId": None,
    }


def test_update_rotates_secret_and_respects_ownership(
    credential_client: TestClient,
) -> None:
    created = _create(credential_client, "first-secret")
    updated = credential_client.patch(
        f"/api/mentor/credentials/{created['id']}",
        json={
            "credential": {"type": "fake_credential", "api_key": "rotated-secret"},
            "model": "fake-model-2",
            "parameters": {},
            "name": "轮换后",
        },
        headers=HEADERS_A,
    )
    assert updated.status_code == 200, updated.text
    assert "rotated-secret" not in updated.text
    assert updated.json()["model"] == "fake-model-2"
    assert updated.json()["name"] == "轮换后"

    foreign = credential_client.patch(
        f"/api/mentor/credentials/{created['id']}",
        json={
            "credential": {"type": "fake_credential", "api_key": "x"},
            "model": "fake-model",
        },
        headers=HEADERS_B,
    )
    assert foreign.status_code == 404
    assert (
        credential_client.delete(
            f"/api/mentor/credentials/{created['id']}", headers=HEADERS_B
        ).status_code
        == 404
    )
    assert (
        credential_client.post(
            f"/api/mentor/credentials/{created['id']}/activate", headers=HEADERS_B
        ).status_code
        == 404
    )


def test_provider_schemas_have_no_values(credential_client: TestClient) -> None:
    response = credential_client.get("/api/mentor/credentials/providers", headers=HEADERS_A)
    assert response.status_code == 200
    assert isinstance(response.json()["providers"], list)
    assert response.json()["providers"]
