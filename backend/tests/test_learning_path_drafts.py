"""Learning-path draft API: review data only, no formal learning rows."""

from __future__ import annotations

import asyncio
import sqlite3
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

from app.core.config import Settings
from app.core.errors import Conflict
from app.db.session import create_database
from app.domain.learning_path import LearningPathDraftPatch, LearningPathDraftService
from app.domain.safe_public_fetch import FetchedPublicFile

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}

DRAFT_FIELDS = {
    "id",
    "projectId",
    "goal",
    "timeframe",
    "studyEffort",
    "querySuggestions",
    "selectedResourceIds",
    "selectedCandidateIds",
    "steps",
    "stepsStale",
    "appliedVersion",
    "appliedAt",
    "appliedResult",
    "candidates",
    "status",
    "version",
    "createdAt",
    "updatedAt",
}


def _project(client: TestClient, headers: dict[str, str], name: str = "线性代数") -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _create(
    client: TestClient,
    project_id: str,
    *,
    goal: str = "两周掌握特征值与矩阵对角化",
    headers: dict[str, str] = HEADERS_A,
) -> dict[str, Any]:
    response = client.post(
        "/api/learning-path/drafts",
        json={
            "projectId": project_id,
            "goal": goal,
            "timeframe": "两周",
            "studyEffort": "每天 1 小时",
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def _counts(settings: Settings) -> dict[str, int]:
    path = Path(make_url(settings.database_url).database or "")
    tables = ("resources", "knowledge_nodes", "tasks", "plan_entries")
    with sqlite3.connect(path) as connection:
        return {
            table: connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            for table in tables
        }


def test_create_draft_is_project_scoped_and_creates_no_learning_rows(
    migrated_client: TestClient, migrated_settings: Settings
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    before = _counts(migrated_settings)

    body = _create(migrated_client, project_id)

    assert set(body) == DRAFT_FIELDS
    assert body["projectId"] == project_id
    assert body["status"] == "draft"
    assert body["version"] == 1
    assert body["candidates"] == []
    suggestions = body["querySuggestions"]
    assert isinstance(suggestions, list) and len(suggestions) == 3
    assert all("两周掌握特征值与矩阵对角化" in item for item in suggestions)
    assert all("http" not in item for item in suggestions)
    assert _counts(migrated_settings) == before


def test_list_and_get_are_owner_scoped(migrated_client: TestClient) -> None:
    first = _project(migrated_client, HEADERS_A, "项目甲")
    second = _project(migrated_client, HEADERS_A, "项目乙")
    draft_a = _create(migrated_client, first, goal="甲目标")
    _create(migrated_client, second, goal="乙目标")

    listed = migrated_client.get(
        "/api/learning-path/drafts", params={"projectId": first}, headers=HEADERS_A
    )
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [draft_a["id"]]

    assert (
        migrated_client.get(
            f"/api/learning-path/drafts/{draft_a['id']}", headers=HEADERS_B
        ).status_code
        == 404
    )
    assert (
        migrated_client.get(
            "/api/learning-path/drafts", params={"projectId": first}, headers=HEADERS_B
        ).status_code
        == 404
    )


def test_update_requires_current_version_and_refreshes_suggestions(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    draft = _create(migrated_client, project_id)
    draft_id = str(draft["id"])

    updated = migrated_client.patch(
        f"/api/learning-path/drafts/{draft_id}",
        json={"goal": "三周完成概率论复习", "version": 1},
        headers=HEADERS_A,
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body["version"] == 2
    assert body["goal"] == "三周完成概率论复习"
    assert all("概率论" in item for item in body["querySuggestions"])

    stale = migrated_client.patch(
        f"/api/learning-path/drafts/{draft_id}",
        json={"goal": "旧版本覆盖", "version": 1},
        headers=HEADERS_A,
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "learning_path_draft_conflict"


def test_draft_rejects_empty_goal_and_foreign_project(migrated_client: TestClient) -> None:
    project_id = _project(migrated_client, HEADERS_A)

    empty = migrated_client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "   "},
        headers=HEADERS_A,
    )
    assert empty.status_code == 422

    foreign = migrated_client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "借用别人的项目"},
        headers=HEADERS_B,
    )
    assert foreign.status_code == 404


def test_deleting_project_removes_its_drafts(
    migrated_client: TestClient, migrated_settings: Settings
) -> None:
    project_id = _project(migrated_client, HEADERS_A, "将被删除")
    draft = _create(migrated_client, project_id)

    deleted = migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A)
    assert deleted.status_code == 204
    assert (
        migrated_client.get(
            f"/api/learning-path/drafts/{draft['id']}", headers=HEADERS_A
        ).status_code
        == 404
    )
    path = Path(make_url(migrated_settings.database_url).database or "")
    with sqlite3.connect(path) as connection:
        assert (
            connection.execute(
                "SELECT COUNT(*) FROM learning_path_drafts WHERE project_id = ?", (project_id,)
            ).fetchone()[0]
            == 0
        )


def test_candidate_upload_is_draft_only_and_bytes_stay_out_of_json(
    migrated_client: TestClient, migrated_settings: Settings
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    draft = _create(migrated_client, project_id)
    before = _counts(migrated_settings)
    uploaded = migrated_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/files",
        params={"filename": "../notes/lesson.md", "version": 1},
        headers={
            **HEADERS_A,
            "Content-Type": "application/octet-stream",
            "X-File-Content-Type": "text/markdown",
        },
        content=b"# Eigenvalues\nRead this first.",
    )
    assert uploaded.status_code == 200, uploaded.text
    body = uploaded.json()
    assert body["version"] == 2
    assert len(body["candidates"]) == 1
    candidate = body["candidates"][0]
    assert candidate["kind"] == "upload"
    assert candidate["filename"] == "lesson.md"
    assert candidate["status"] == "validated"
    assert candidate["sizeBytes"] == len(b"# Eigenvalues\nRead this first.")
    assert "content" not in candidate
    assert _counts(migrated_settings) == before
    path = Path(make_url(migrated_settings.database_url).database or "")
    with sqlite3.connect(path) as connection:
        stored = connection.execute(
            "SELECT content FROM learning_path_candidates WHERE id = ?", (candidate["id"],)
        ).fetchone()
    assert stored == (b"# Eigenvalues\nRead this first.",)
    reopened = migrated_client.get(f"/api/learning-path/drafts/{draft['id']}", headers=HEADERS_A)
    assert reopened.status_code == 200
    assert reopened.json()["candidates"][0]["id"] == candidate["id"]
    assert "content" not in reopened.json()["candidates"][0]

    deleted = migrated_client.delete(
        f"/api/learning-path/drafts/{draft['id']}/candidates/{candidate['id']}",
        params={"version": 2},
        headers=HEADERS_A,
    )
    assert deleted.status_code == 200, deleted.text
    assert deleted.json()["candidates"] == []
    assert deleted.json()["version"] == 3


def test_link_candidate_is_normalized_deduplicated_and_owner_scoped(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    draft = _create(migrated_client, project_id)
    url = "HTTPS://Example.org/lecture.pdf#page=2"
    first = migrated_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/links",
        json={"url": url, "title": "Lecture notes", "version": 1},
        headers=HEADERS_A,
    )
    assert first.status_code == 200, first.text
    body = first.json()
    candidate = body["candidates"][0]
    assert body["version"] == 2
    assert candidate["sourceUrl"] == "https://example.org/lecture.pdf"
    assert candidate["kind"] == "link"
    assert candidate["status"] == "link_pending"

    replay = migrated_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/links",
        json={"url": url, "title": "Lecture notes", "version": 1},
        headers=HEADERS_A,
    )
    assert replay.status_code == 200
    assert replay.json()["version"] == 2
    assert replay.json()["candidates"][0]["id"] == candidate["id"]
    assert (
        migrated_client.get(
            f"/api/learning-path/drafts/{draft['id']}", headers=HEADERS_B
        ).status_code
        == 404
    )


def test_project_delete_removes_candidate_bytes(
    migrated_client: TestClient, migrated_settings: Settings
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    draft = _create(migrated_client, project_id)
    uploaded = migrated_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/files",
        params={"filename": "lesson.txt", "version": 1},
        headers={
            **HEADERS_A,
            "Content-Type": "application/octet-stream",
            "X-File-Content-Type": "text/plain",
        },
        content=b"valid plain text source",
    )
    assert uploaded.status_code == 200, uploaded.text
    candidate_id = uploaded.json()["candidates"][0]["id"]

    deleted = migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A)
    assert deleted.status_code == 204
    path = Path(make_url(migrated_settings.database_url).database or "")
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "SELECT COUNT(*) FROM learning_path_candidates WHERE id = ?", (candidate_id,)
        ).fetchone() == (0,)
        assert connection.execute(
            "SELECT COUNT(*) FROM learning_path_drafts WHERE id = ?", (draft["id"],)
        ).fetchone() == (0,)


def test_imported_url_is_fetched_outside_draft_and_keeps_provenance(
    migrated_client: TestClient, monkeypatch: pytest.MonkeyPatch, migrated_settings: Settings
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    draft = _create(migrated_client, project_id)
    payload = b"A validated public handout."

    async def fake_fetch(url: str) -> FetchedPublicFile:
        return FetchedPublicFile(
            requested_url=url,
            resolved_url="https://cdn.example.org/handout.txt",
            filename="handout.txt",
            content_type="text/plain",
            content=payload,
            sha256="9" * 64,
        )

    monkeypatch.setattr("app.domain.learning_path.fetch_public_file", fake_fetch)
    before = _counts(migrated_settings)
    response = migrated_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/imports",
        json={"url": "https://example.org/handout.txt", "version": 1},
        headers=HEADERS_A,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    candidate = body["candidates"][0]
    assert body["version"] == 2
    assert candidate["sourceUrl"] == "https://example.org/handout.txt"
    assert candidate["resolvedUrl"] == "https://cdn.example.org/handout.txt"
    assert candidate["status"] == "validated"
    assert "content" not in candidate
    assert _counts(migrated_settings) == before


def test_stale_candidate_write_and_unsupported_upload_do_not_mutate_draft(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    draft = _create(migrated_client, project_id)
    invalid = migrated_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/files",
        params={"filename": "lesson.txt", "version": 1},
        headers={**HEADERS_A, "Content-Type": "application/octet-stream"},
        content=b"\xff not utf-8",
    )
    assert invalid.status_code == 422
    stale = migrated_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/links",
        json={"url": "https://example.org/lesson.pdf", "version": 9},
        headers=HEADERS_A,
    )
    assert stale.status_code == 409
    current = migrated_client.get(f"/api/learning-path/drafts/{draft['id']}", headers=HEADERS_A)
    assert current.json()["version"] == 1
    assert current.json()["candidates"] == []


async def test_two_concurrent_updates_with_the_same_version_cannot_both_commit(
    migrated_client: TestClient, migrated_database_url: str
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    draft = _create(migrated_client, project_id)
    draft_id = str(draft["id"])
    handle = create_database(migrated_database_url)

    async def attempt(goal: str) -> object:
        async with handle.session_factory() as session:
            try:
                return await LearningPathDraftService(session).update(
                    "user-a",
                    draft_id,
                    LearningPathDraftPatch(goal=goal, expected_version=1),
                )
            except Conflict as exc:
                return exc

    try:
        results = await asyncio.gather(attempt("并发目标甲"), attempt("并发目标乙"))
    finally:
        await handle.dispose()

    successes = [item for item in results if not isinstance(item, Conflict)]
    conflicts = [item for item in results if isinstance(item, Conflict)]
    assert len(successes) == 1
    assert len(conflicts) == 1
    current = migrated_client.get(f"/api/learning-path/drafts/{draft_id}", headers=HEADERS_A).json()
    assert current["version"] == 2


def test_timeframe_is_limited_to_one_to_four_weeks_and_normalized(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    normalized = migrated_client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "复习", "timeframe": "两周"},
        headers=HEADERS_A,
    )
    assert normalized.status_code == 201, normalized.text
    assert normalized.json()["timeframe"] == "2 周"

    rejected = migrated_client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "复习", "timeframe": "5 周"},
        headers=HEADERS_A,
    )
    assert rejected.status_code == 422


def test_supported_txt_markdown_and_pdf_candidates_stay_draft_only(
    migrated_client: TestClient, migrated_settings: Settings
) -> None:
    project_id = _project(migrated_client, HEADERS_A)
    draft = _create(migrated_client, project_id)
    version = int(draft["version"])
    pdf_bytes = (Path(__file__).parent / "fixtures" / "reading-multipage.pdf").read_bytes()
    uploads = [
        ("lesson.txt", "text/plain", "纯文本候选。".encode(), version),
        ("lesson.md", "text/markdown", "# Markdown 候选".encode(), version + 1),
        ("lesson.pdf", "application/pdf", pdf_bytes, version + 2),
    ]
    body = draft
    for filename, media_type, content, current_version in uploads:
        response = migrated_client.post(
            f"/api/learning-path/drafts/{draft['id']}/candidates/files",
            params={"filename": filename, "version": current_version},
            content=content,
            headers={
                **HEADERS_A,
                "content-type": "application/octet-stream",
                "X-File-Content-Type": media_type,
            },
        )
        assert response.status_code == 200, response.text
        body = response.json()

    assert [item["status"] for item in body["candidates"]] == [
        "validated",
        "validated",
        "validated",
    ]
    path = Path(make_url(migrated_settings.database_url).database or "")
    with sqlite3.connect(path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM resources").fetchone()[0] == 0
