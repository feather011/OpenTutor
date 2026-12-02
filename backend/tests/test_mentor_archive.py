"""Mentor session archive/restore and permanent-delete cleanup."""

from __future__ import annotations

import base64
import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

from app.core.app import create_app
from app.core.config import Settings
from app.mentor.fake_runtime import FakeMentorRuntime

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
NOTE = "\n\n".join(
    [
        "矩阵作用到某些向量上时只改变长度，不改变方向，这样的向量称为特征向量。",
        "缩放倍数就是特征值。特征值可以是负数，此时方向反转。",
        "对称矩阵的特征值都是实数，且不同特征值对应的特征向量彼此正交。",
    ]
)


@pytest.fixture
def archive_settings(migrated_database_url: str) -> Settings:
    return Settings(
        _env_file=None,
        database_url=migrated_database_url,
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
        mentor_enabled=True,
        mentor_credential_key=MENTOR_KEY,
    )


@pytest.fixture
def archive_client(
    archive_settings: Settings,
    header_identity_resolver,  # type: ignore[no-untyped-def]
) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        archive_settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=FakeMentorRuntime(),
    )
    with TestClient(app) as client:
        yield client


def _save_credential(client: TestClient) -> None:
    response = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret"},
            "model": "fake-model",
        },
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text


def _project(client: TestClient) -> str:
    response = client.post("/api/projects", json={"name": "归档项目"}, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _session(client: TestClient, project_id: str, title: str = "归档会话") -> str:
    response = client.post(
        "/api/mentor/sessions",
        json={"projectId": project_id, "title": title},
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _message(client: TestClient, session_id: str, content: str) -> None:
    response = client.post(
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": content},
        headers=HEADERS_A,
    )
    assert response.status_code == 200, response.text
    _ = response.text


def test_archive_restore_filters_and_is_idempotent(archive_client: TestClient) -> None:
    project = _project(archive_client)
    first = _session(archive_client, project, "活跃")
    second = _session(archive_client, project, "将归档")

    archived = archive_client.post(f"/api/mentor/sessions/{second}/archive", headers=HEADERS_A)
    assert archived.status_code == 200, archived.text
    assert archived.json()["archivedAt"]
    repeated = archive_client.post(f"/api/mentor/sessions/{second}/archive", headers=HEADERS_A)
    assert repeated.status_code == 200
    assert repeated.json()["archivedAt"] == archived.json()["archivedAt"]

    active = archive_client.get("/api/mentor/sessions", headers=HEADERS_A).json()["items"]
    assert [item["id"] for item in active] == [first]
    archived_items = archive_client.get(
        "/api/mentor/sessions", params={"status": "archived"}, headers=HEADERS_A
    ).json()["items"]
    assert [item["id"] for item in archived_items] == [second]

    restored = archive_client.post(f"/api/mentor/sessions/{second}/restore", headers=HEADERS_A)
    assert restored.status_code == 200
    assert restored.json()["archivedAt"] is None
    assert (
        archive_client.post(f"/api/mentor/sessions/{second}/restore", headers=HEADERS_A).status_code
        == 200
    )


def test_archive_is_owner_scoped(archive_client: TestClient) -> None:
    project = _project(archive_client)
    session = _session(archive_client, project, "私有")
    response = archive_client.post(f"/api/mentor/sessions/{session}/archive", headers=HEADERS_B)
    assert response.status_code == 404
    response = archive_client.post(f"/api/mentor/sessions/{session}/restore", headers=HEADERS_B)
    assert response.status_code == 404
    assert (
        archive_client.delete(f"/api/mentor/sessions/{session}", headers=HEADERS_B).status_code
        == 404
    )


def test_archived_session_is_read_only(archive_client: TestClient) -> None:
    _save_credential(archive_client)
    project = _project(archive_client)
    session = _session(archive_client, project, "只读")
    archive_client.post(f"/api/mentor/sessions/{session}/archive", headers=HEADERS_A)

    send = archive_client.post(
        f"/api/mentor/sessions/{session}/messages",
        json={"content": "还能继续吗"},
        headers=HEADERS_A,
    )
    assert send.status_code == 409
    assert send.json()["code"] == "mentor_session_archived"

    selected = archive_client.put(
        f"/api/mentor/sessions/{session}/resources",
        json={"resourceIds": []},
        headers=HEADERS_A,
    )
    assert selected.status_code == 409

    exercise = archive_client.post(
        f"/api/mentor/sessions/{session}/exercise-drafts", headers=HEADERS_A
    )
    assert exercise.status_code == 409

    stopped = archive_client.post(f"/api/mentor/sessions/{session}/interrupt", headers=HEADERS_A)
    assert stopped.status_code == 409


def test_permanent_delete_cleans_session_rows_and_drafts_but_keeps_assessment(
    archive_client: TestClient, archive_settings: Settings
) -> None:
    _save_credential(archive_client)
    project = _project(archive_client)
    session = _session(archive_client, project, "删除会话")
    imported = archive_client.post(
        "/api/resources/import",
        params={"filename": "note.md", "projectId": project},
        content=NOTE.encode(),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert imported.status_code == 201, imported.text
    resource_id = imported.json()["id"]
    archive_client.put(
        f"/api/mentor/sessions/{session}/resources",
        json={"resourceIds": [resource_id]},
        headers=HEADERS_A,
    )
    _message(archive_client, session, "普通问题")

    draft = archive_client.post(
        f"/api/mentor/sessions/{session}/exercise-drafts", headers=HEADERS_A
    )
    assert draft.status_code == 201, draft.text
    draft_id = draft.json()["id"]
    confirmed = archive_client.post(
        f"/api/mentor/exercise-drafts/{draft_id}/confirm", headers=HEADERS_A
    )
    assert confirmed.status_code == 200, confirmed.text
    assessment_id = confirmed.json()["assessmentId"]
    assert assessment_id

    deleted = archive_client.delete(f"/api/mentor/sessions/{session}", headers=HEADERS_A)
    assert deleted.status_code == 204
    assert (
        archive_client.get(f"/api/mentor/sessions/{session}", headers=HEADERS_A).status_code == 404
    )
    assert (
        archive_client.get(f"/api/mentor/exercise-drafts/{draft_id}", headers=HEADERS_A).status_code
        == 404
    )
    assert (
        archive_client.get(f"/api/assessments/{assessment_id}", headers=HEADERS_A).status_code
        == 200
    )

    path = Path(make_url(archive_settings.database_url).database or "")
    with sqlite3.connect(path) as connection:
        assert (
            connection.execute(
                "SELECT COUNT(*) FROM mentor_sessions WHERE id = ?", (session,)
            ).fetchone()[0]
            == 0
        )
        assert (
            connection.execute(
                "SELECT COUNT(*) FROM mentor_messages WHERE session_id = ?", (session,)
            ).fetchone()[0]
            == 0
        )
        assert (
            connection.execute(
                "SELECT COUNT(*) FROM mentor_exercise_drafts WHERE session_id = ?", (session,)
            ).fetchone()[0]
            == 0
        )
        assert (
            connection.execute(
                "SELECT COUNT(*) FROM assessments WHERE id = ?", (assessment_id,)
            ).fetchone()[0]
            == 1
        )


def test_archive_conflicts_with_an_active_run(archive_client: TestClient) -> None:
    project = _project(archive_client)
    session = _session(archive_client, project, "运行中")
    service = archive_client.app.state.mentor_service
    service._registry.runs[session] = None  # type: ignore[attr-defined]
    try:
        response = archive_client.post(f"/api/mentor/sessions/{session}/archive", headers=HEADERS_A)
        assert response.status_code == 409
        assert response.json()["code"] == "mentor_run_conflict"
    finally:
        service._registry.runs.pop(session, None)  # type: ignore[attr-defined]


def test_archived_session_disappears_from_project_summary(archive_client: TestClient) -> None:
    project = _project(archive_client)
    session = _session(archive_client, project, "项目会话")
    before = archive_client.get(f"/api/projects/{project}", headers=HEADERS_A).json()
    assert session in before["mentorSessionIds"]
    archive_client.post(f"/api/mentor/sessions/{session}/archive", headers=HEADERS_A)
    after = archive_client.get(f"/api/projects/{project}", headers=HEADERS_A).json()
    assert session not in after["mentorSessionIds"]
