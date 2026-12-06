"""Version-bound apply API and idempotency boundaries."""

from __future__ import annotations

import asyncio
import base64
import json
import sqlite3
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.engine import make_url

from app.core.app import create_app
from app.core.config import Settings
from app.db.session import create_database
from app.domain.learning_path_apply_coordinator import LearningPathApplyCoordinator
from app.domain.tasks import TaskService
from app.mentor.fake_runtime import FakeMentorRuntime
from app.models.learning_path import LearningPathArtifactRow, LearningPathDraftRow
from app.models.plan_entry import PlanEntryRow
from app.models.task import TaskRow

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
NOTE = "第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。"


@pytest.fixture
def apply_settings(migrated_database_url: str) -> Settings:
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
def apply_client(
    apply_settings: Settings, header_identity_resolver, migrated_database_url: str
) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        apply_settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=FakeMentorRuntime(),
    )
    with TestClient(app) as client:
        yield client


def _setup(client: TestClient) -> tuple[str, str, str]:
    project = client.post("/api/projects", json={"name": "应用 API"}, headers=HEADERS_A)
    assert project.status_code == 201
    project_id = project.json()["id"]
    resource = client.post(
        f"/api/resources/import?filename=apply.md&projectId={project_id}",
        content=NOTE.encode(),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert resource.status_code == 201
    resource_id = resource.json()["id"]
    credential = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret"},
            "model": "fake-model",
        },
        headers=HEADERS_A,
    )
    assert credential.status_code == 201
    draft = client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "掌握特征值", "timeframe": "4 周"},
        headers=HEADERS_A,
    )
    assert draft.status_code == 201
    draft_id = draft.json()["id"]
    selected = client.put(
        f"/api/learning-path/drafts/{draft_id}/sources",
        json={"resourceIds": [resource_id], "candidateIds": [], "version": 1},
        headers=HEADERS_A,
    )
    assert selected.status_code == 200
    generated = client.post(
        f"/api/learning-path/drafts/{draft_id}/generate",
        json={"version": 2},
        headers=HEADERS_A,
    )
    assert generated.status_code == 200, generated.text
    assert generated.json()["version"] == 3
    return project_id, resource_id, draft_id


def _apply(client: TestClient, draft_id: str, version: int, headers: dict[str, str] = HEADERS_A):
    return client.post(
        f"/api/learning-path/drafts/{draft_id}/apply",
        json={"version": version},
        headers=headers,
    )


def _row_counts(database_url: str) -> dict[str, int]:
    path = Path(make_url(database_url).database or "")
    tables = ("resources", "tasks", "knowledge_nodes", "plan_entries", "learning_path_artifacts")
    with sqlite3.connect(path) as connection:
        return {
            table: connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            for table in tables
        }


def test_first_apply_returns_stable_ids_and_repeat_is_idempotent(
    apply_client: TestClient, migrated_database_url: str
) -> None:
    project_id, resource_id, draft_id = _setup(apply_client)
    before = _row_counts(migrated_database_url)

    first = _apply(apply_client, draft_id, 3)
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["draftId"] == draft_id
    assert body["version"] == 3
    assert body["chapterId"]
    assert body["nodeIds"]
    assert body["taskIds"]
    assert body["planEntryIds"] == {}
    assert len(body["artifactIds"]) == 3
    after_first = _row_counts(migrated_database_url)
    assert after_first["resources"] == before["resources"]
    assert after_first["tasks"] == before["tasks"] + 1
    assert after_first["knowledge_nodes"] == before["knowledge_nodes"] + 1
    assert after_first["learning_path_artifacts"] == before["learning_path_artifacts"] + 3

    repeated = _apply(apply_client, draft_id, 3)
    assert repeated.status_code == 200, repeated.text
    assert repeated.json() == body
    assert _row_counts(migrated_database_url) == after_first

    draft = apply_client.get(f"/api/learning-path/drafts/{draft_id}", headers=HEADERS_A).json()
    assert draft["status"] == "applied"
    assert draft["appliedVersion"] == 3
    assert draft["appliedResult"] == body
    assert "projectId" in draft and project_id
    assert resource_id


def test_old_version_stale_steps_and_applied_edits_are_rejected_without_writes(
    apply_client: TestClient, migrated_database_url: str
) -> None:
    project_id, _resource_id, draft_id = _setup(apply_client)
    before = _row_counts(migrated_database_url)
    old = _apply(apply_client, draft_id, 2)
    assert old.status_code == 409
    assert old.json()["code"] == "learning_path_draft_conflict"

    stale = apply_client.patch(
        f"/api/learning-path/drafts/{draft_id}",
        json={"goal": "改变后的目标", "version": 3},
        headers=HEADERS_A,
    )
    assert stale.status_code == 200
    assert stale.json()["stepsStale"] is True
    blocked = _apply(apply_client, draft_id, 4)
    assert blocked.status_code == 409
    assert blocked.json()["code"] == "learning_path_steps_stale"
    assert _row_counts(migrated_database_url) == before

    # Regeneration clears the stale flag and produces the applicable version.
    regenerated = apply_client.post(
        f"/api/learning-path/drafts/{draft_id}/generate",
        json={"version": 4},
        headers=HEADERS_A,
    )
    assert regenerated.status_code == 200, regenerated.text
    assert regenerated.json()["stepsStale"] is False
    applied = _apply(apply_client, draft_id, 5)
    assert applied.status_code == 200, applied.text
    applied_body = applied.json()

    old_after = _apply(apply_client, draft_id, 4)
    assert old_after.status_code == 409
    assert old_after.json()["code"] == "learning_path_draft_already_applied"
    edit_after = apply_client.patch(
        f"/api/learning-path/drafts/{draft_id}",
        json={"goal": "不能再改", "version": 5},
        headers=HEADERS_A,
    )
    assert edit_after.status_code == 409
    assert edit_after.json()["code"] == "learning_path_draft_applied"
    assert _row_counts(migrated_database_url)["resources"] == before["resources"]
    assert applied_body["chapterId"]
    assert project_id


def test_cross_account_apply_is_not_found(apply_client: TestClient) -> None:
    _project, _resource, draft_id = _setup(apply_client)
    response = _apply(apply_client, draft_id, 3, HEADERS_B)
    assert response.status_code == 404


async def test_two_connections_apply_same_version_and_return_same_ids(
    apply_client: TestClient, migrated_database_url: str
) -> None:
    _project, _resource, draft_id = _setup(apply_client)
    before = _row_counts(migrated_database_url)

    async def attempt() -> Any:
        handle = create_database(migrated_database_url)
        try:
            async with handle.session_factory() as session:
                return await LearningPathApplyCoordinator(session).apply(
                    "user-a", draft_id, expected_version=3
                )
        finally:
            await handle.dispose()

    results = await asyncio.gather(attempt(), attempt())
    assert results[0].as_dict() == results[1].as_dict()

    after = _row_counts(migrated_database_url)
    assert after["tasks"] == before["tasks"] + 1
    assert after["knowledge_nodes"] == before["knowledge_nodes"] + 1
    assert after["learning_path_artifacts"] == before["learning_path_artifacts"] + 3

    handle = create_database(migrated_database_url)
    try:
        async with handle.session_factory() as session:
            draft = await session.get(LearningPathDraftRow, draft_id)
            assert draft is not None and draft.status == "applied"
            assert (
                await session.scalar(
                    select(func.count())
                    .select_from(LearningPathArtifactRow)
                    .where(LearningPathArtifactRow.draft_id == draft_id)
                )
                == 3
            )
            assert (
                await session.scalar(
                    select(func.count())
                    .select_from(TaskRow)
                    .where(TaskRow.project_id == draft.project_id)
                )
                == 1
            )
            assert await session.scalar(select(func.count()).select_from(PlanEntryRow)) == 0
    finally:
        await handle.dispose()


def _candidate_setup(client: TestClient) -> tuple[str, str, str]:
    project = client.post("/api/projects", json={"name": "候选应用 API"}, headers=HEADERS_A)
    project_id = project.json()["id"]
    credential = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret"},
            "model": "fake-model",
        },
        headers=HEADERS_A,
    )
    assert credential.status_code in {201, 422}
    draft = client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "候选应用", "timeframe": "4 周"},
        headers=HEADERS_A,
    ).json()
    uploaded = client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/files",
        params={"filename": "candidate.md", "version": 1},
        content=NOTE.encode(),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert uploaded.status_code == 200, uploaded.text
    candidate_id = uploaded.json()["candidates"][0]["id"]
    selected = client.put(
        f"/api/learning-path/drafts/{draft['id']}/sources",
        json={"resourceIds": [], "candidateIds": [candidate_id], "version": 2},
        headers=HEADERS_A,
    )
    assert selected.status_code == 200
    generated = client.post(
        f"/api/learning-path/drafts/{draft['id']}/generate",
        json={"version": 3},
        headers=HEADERS_A,
    )
    assert generated.status_code == 200, generated.text
    return project_id, candidate_id, draft["id"]


def test_candidate_digest_mismatch_is_rejected_before_any_formal_write(
    apply_client: TestClient, migrated_database_url: str
) -> None:
    project_id, candidate_id, draft_id = _candidate_setup(apply_client)
    before = _row_counts(migrated_database_url)
    path = Path(make_url(migrated_database_url).database or "")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "UPDATE learning_path_candidates SET content = ? WHERE id = ?",
            (b"tampered", candidate_id),
        )
        connection.commit()

    response = _apply(apply_client, draft_id, 4)
    assert response.status_code == 422
    assert "内容已变化" in response.json()["message"]
    assert _row_counts(migrated_database_url) == before
    draft = apply_client.get(f"/api/learning-path/drafts/{draft_id}", headers=HEADERS_A).json()
    assert draft["status"] == "draft"
    assert project_id


def test_failure_rolls_back_applying_state_and_allows_retry(
    apply_client: TestClient,
    migrated_database_url: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    project_id, _resource_id, draft_id = _setup(apply_client)
    before = _row_counts(migrated_database_url)

    async def fail_task(*_args: object, **_kwargs: object) -> object:
        raise RuntimeError("injected apply failure")

    monkeypatch.setattr(TaskService, "create_without_commit", fail_task)
    with pytest.raises(RuntimeError, match="injected"):
        _apply(apply_client, draft_id, 3)
    monkeypatch.undo()

    draft = apply_client.get(f"/api/learning-path/drafts/{draft_id}", headers=HEADERS_A).json()
    assert draft["status"] == "draft"
    assert draft["version"] == 3
    assert _row_counts(migrated_database_url) == before

    retried = _apply(apply_client, draft_id, 3)
    assert retried.status_code == 200, retried.text
    assert _row_counts(migrated_database_url)["tasks"] == before["tasks"] + 1
    assert project_id


def test_source_outside_selection_is_rejected_without_formal_rows(
    apply_client: TestClient, migrated_database_url: str
) -> None:
    _project, _resource_id, draft_id = _setup(apply_client)
    before = _row_counts(migrated_database_url)
    path = Path(make_url(migrated_database_url).database or "")
    with sqlite3.connect(path) as connection:
        row = connection.execute(
            "SELECT steps FROM learning_path_drafts WHERE id = ?", (draft_id,)
        ).fetchone()
        steps = json.loads(row[0])
        steps[0]["sources"][0]["id"] = "not-selected"
        connection.execute(
            "UPDATE learning_path_drafts SET steps = ? WHERE id = ?",
            (json.dumps(steps, ensure_ascii=False), draft_id),
        )
        connection.commit()

    response = _apply(apply_client, draft_id, 3)
    assert response.status_code == 422
    assert "未选择" in response.json()["message"]
    assert _row_counts(migrated_database_url) == before
