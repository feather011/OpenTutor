"""Read-only execution view for an applied learning path."""

from __future__ import annotations

import asyncio
import base64
import sqlite3
from collections.abc import Iterator
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.core.app import create_app
from app.core.config import Settings
from app.db.session import create_database
from app.domain.learning_path_execution import _begin_read_snapshot
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourcePatch, ResourceService
from app.domain.tasks import TaskDraft, TaskService
from app.mentor.fake_runtime import FakeMentorRuntime

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
NOTE = "第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。"


@pytest.fixture
def execution_settings(migrated_database_url: str) -> Settings:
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
def execution_client(
    execution_settings: Settings, header_identity_resolver, migrated_database_url: str
) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        execution_settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=FakeMentorRuntime(),
    )
    with TestClient(app) as client:
        yield client


def _setup_applied(
    client: TestClient, *, planned: date | None = None
) -> tuple[str, str, str, dict[str, Any]]:
    project = client.post("/api/projects", json={"name": "执行视图"}, headers=HEADERS_A)
    assert project.status_code == 201, project.text
    project_id = project.json()["id"]
    resource = client.post(
        f"/api/resources/import?filename=exec.md&projectId={project_id}",
        content=NOTE.encode(),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert resource.status_code == 201, resource.text
    resource_id = resource.json()["id"]
    credential = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret"},
            "model": "fake-model",
        },
        headers=HEADERS_A,
    )
    assert credential.status_code == 201, credential.text
    draft = client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "两步掌握特征值", "timeframe": "4 周"},
        headers=HEADERS_A,
    )
    assert draft.status_code == 201, draft.text
    draft_id = draft.json()["id"]
    selected = client.put(
        f"/api/learning-path/drafts/{draft_id}/sources",
        json={"resourceIds": [resource_id], "candidateIds": [], "version": 1},
        headers=HEADERS_A,
    )
    assert selected.status_code == 200, selected.text
    generated = client.post(
        f"/api/learning-path/drafts/{draft_id}/generate",
        json={"version": 2},
        headers=HEADERS_A,
    )
    assert generated.status_code == 200, generated.text
    body = client.get(f"/api/learning-path/drafts/{draft_id}", headers=HEADERS_A).json()
    steps = body["steps"]
    assert [step["id"] for step in steps] == ["step-1", "step-2"]
    steps[0]["plannedDate"] = (planned or date.today()).isoformat()
    steps[1]["plannedDate"] = None
    saved = client.put(
        f"/api/learning-path/drafts/{draft_id}/steps",
        json={
            "version": body["version"],
            "steps": [
                {
                    "id": step["id"],
                    "title": step["title"],
                    "objective": step["objective"],
                    "estimatedMinutes": step["estimatedMinutes"],
                    "plannedDate": step["plannedDate"],
                    "prerequisiteIds": step["prerequisiteIds"],
                }
                for step in steps
            ],
        },
        headers=HEADERS_A,
    )
    assert saved.status_code == 200, saved.text
    applied = client.post(
        f"/api/learning-path/drafts/{draft_id}/apply",
        json={"version": saved.json()["version"]},
        headers=HEADERS_A,
    )
    assert applied.status_code == 200, applied.text
    return project_id, resource_id, draft_id, applied.json()


def _execution(
    client: TestClient,
    draft_id: str,
    *,
    headers: dict[str, str] = HEADERS_A,
    today: date | None = None,
):
    return client.get(
        f"/api/learning-path/drafts/{draft_id}/execution",
        params={"today": (today or date.today()).isoformat()},
        headers=headers,
    )


def _create_assessment(
    client: TestClient, project_id: str, node_ids: list[str], *, wrong: bool = False
) -> dict[str, Any]:
    created = client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "步骤评估",
            "knowledgeNodeIds": node_ids,
            "questions": [
                {
                    "kind": "single-choice",
                    "prompt": "特征向量方向会怎样？",
                    "options": ["不变", "反转"],
                    "correctIndex": 0,
                    "points": 1,
                }
            ],
        },
        headers=HEADERS_A,
    )
    assert created.status_code == 201, created.text
    assessment_id = created.json()["id"]
    detail = client.get(f"/api/assessments/{assessment_id}", headers=HEADERS_A).json()
    question_id = detail["questions"][0]["id"]
    submitted = client.post(
        f"/api/assessments/{assessment_id}/submit",
        json={"answers": [{"questionId": question_id, "selectedIndex": 1 if wrong else 0}]},
        headers=HEADERS_A,
    )
    assert submitted.status_code == 200, submitted.text
    return {"id": assessment_id, "questionId": question_id}


def test_execution_reports_steps_task_and_separates_completion_from_evidence(
    execution_client: TestClient,
) -> None:
    today = date.today()
    project_id, resource_id, draft_id, applied = _setup_applied(execution_client, planned=today)
    body = _execution(execution_client, draft_id).json()

    assert body["draftId"] == draft_id
    assert body["projectId"] == project_id
    assert [step["stepId"] for step in body["steps"]] == ["step-1", "step-2"]
    first = body["steps"][0]
    assert first["originalPlannedDate"] == today.isoformat()
    assert first["currentPlannedDate"] == today.isoformat()
    assert first["resources"][0]["state"] == "available"
    assert first["resources"][0]["id"] in applied["resourceIds"]
    assert first["task"]["state"] == "available"
    assert first["evidence"]["state"] == "not-assessed"
    assert first["evidence"]["mastery"] is None
    assert first["evidence"]["practice"]["attemptCount"] == 0
    assert "due" in {item["code"] for item in body["suggestions"]}

    # A completed task does not become evidence; it produces an evidence-gap suggestion.
    task_id = applied["taskIds"]["step-1"]
    done = execution_client.patch(
        f"/api/tasks/{task_id}", json={"status": "done"}, headers=HEADERS_A
    )
    assert done.status_code == 200, done.text
    body = _execution(execution_client, draft_id).json()
    first = body["steps"][0]
    assert first["task"]["status"] == "done"
    assert first["evidence"]["state"] == "not-assessed"
    codes = {item["code"] for item in body["suggestions"]}
    assert "completed-without-evidence" in codes
    assert resource_id


def test_rescheduled_and_removed_plan_dates_control_due_suggestions(
    execution_client: TestClient,
) -> None:
    today = date.today()
    _project, _resource, draft_id, applied = _setup_applied(execution_client, planned=today)
    entry_id = applied["planEntryIds"]["step-1"]
    next_week = today + timedelta(days=7)
    moved = execution_client.patch(
        f"/api/plan/entries/{entry_id}",
        json={"plannedDate": next_week.isoformat()},
        headers=HEADERS_A,
    )
    assert moved.status_code == 200, moved.text
    body = _execution(execution_client, draft_id).json()
    first = body["steps"][0]
    assert first["originalPlannedDate"] == today.isoformat()
    assert first["currentPlannedDate"] == next_week.isoformat()
    assert "due" not in {item["code"] for item in body["suggestions"]}

    execution_client.delete(f"/api/plan/entries/{entry_id}", headers=HEADERS_A)
    body = _execution(execution_client, draft_id).json()
    first = body["steps"][0]
    assert first["originalPlannedDate"] == today.isoformat()
    assert first["currentPlannedDate"] is None
    assert first["planEntry"]["state"] == "removed"
    assert "due" not in {item["code"] for item in body["suggestions"]}


def test_assessment_evidence_and_shared_aggregate(execution_client: TestClient) -> None:
    project_id, _resource, draft_id, applied = _setup_applied(execution_client)
    node_id = applied["nodeIds"]["step-1"]
    assessment = _create_assessment(execution_client, project_id, [node_id])

    body = _execution(execution_client, draft_id).json()
    evidence = body["steps"][0]["evidence"]
    assert evidence["state"] == "recorded"
    assert evidence["mastery"]["display"] == "node"
    assert evidence["assessments"][0]["id"] == assessment["id"]
    assert evidence["assessments"][0]["shared"] is False

    # A second knowledge node outside the path turns the assessment into a shared one.
    chapter = execution_client.get(
        f"/api/knowledge/chapters?projectId={project_id}", headers=HEADERS_A
    ).json()[0]
    outside = execution_client.post(
        "/api/knowledge/nodes",
        json={"chapterId": chapter["id"], "title": "路径外知识点"},
        headers=HEADERS_A,
    )
    assert outside.status_code == 201, outside.text
    shared = _create_assessment(execution_client, project_id, [node_id, outside.json()["id"]])
    body = _execution(execution_client, draft_id).json()
    evidence = body["steps"][0]["evidence"]
    assert evidence["mastery"]["display"] == "aggregate-with-shared"
    by_id = {item["id"]: item for item in evidence["assessments"]}
    assert by_id[shared["id"]]["shared"] is True
    assert by_id[shared["id"]]["coveredNodeCount"] == 2
    assert by_id[assessment["id"]]["shared"] is False


def test_practice_attempts_never_become_mastery(execution_client: TestClient) -> None:
    project_id, _resource, draft_id, applied = _setup_applied(execution_client)
    node_id = applied["nodeIds"]["step-1"]
    assessment = _create_assessment(execution_client, project_id, [node_id], wrong=True)
    item = execution_client.post(
        "/api/question-bank/items",
        json={"assessmentId": assessment["id"], "questionId": assessment["questionId"]},
        headers=HEADERS_A,
    )
    assert item.status_code == 201, item.text
    item_id = item.json()["id"]
    linked = execution_client.put(
        f"/api/question-bank/items/{item_id}/nodes",
        json={"knowledgeNodeIds": [node_id]},
        headers=HEADERS_A,
    )
    assert linked.status_code == 200, linked.text
    for selected in (1, 0):
        attempt = execution_client.post(
            f"/api/question-bank/items/{item_id}/attempts",
            json={"selectedIndex": selected},
            headers=HEADERS_A,
        )
        assert attempt.status_code == 201, attempt.text
    execution_client.delete(f"/api/assessments/{assessment['id']}", headers=HEADERS_A)

    body = _execution(execution_client, draft_id).json()
    evidence = body["steps"][0]["evidence"]
    assert evidence["state"] == "not-assessed"
    assert evidence["mastery"] is None
    practice = evidence["practice"]
    assert practice["itemCount"] == 1
    assert practice["attemptCount"] == 2
    assert practice["correctAttemptCount"] == 1
    assert practice["lastCorrect"] is True
    assert practice["lastAnsweredAt"] is not None
    assert practice["items"][0]["id"] == item_id
    assert practice["items"][0]["prompt"]
    assert practice["items"][0]["attemptCount"] == 2
    assert practice["items"][0]["lastCorrect"] is True

    # Unlinking the bank item from the node removes the practice record.
    unlinked = execution_client.put(
        f"/api/question-bank/items/{item_id}/nodes",
        json={"knowledgeNodeIds": []},
        headers=HEADERS_A,
    )
    assert unlinked.status_code == 200, unlinked.text
    body = _execution(execution_client, draft_id).json()
    assert body["steps"][0]["evidence"]["practice"]["attemptCount"] == 0
    assert body["steps"][0]["evidence"]["practice"]["items"] == []


def test_deleted_and_unlinked_records_are_explicit(execution_client: TestClient) -> None:
    project_id, resource_id, draft_id, applied = _setup_applied(execution_client)
    node_id = applied["nodeIds"]["step-1"]
    task_id = applied["taskIds"]["step-1"]

    unlinked = execution_client.patch(
        f"/api/resources/{resource_id}",
        json={"projectIds": []},
        headers=HEADERS_A,
    )
    assert unlinked.status_code == 200, unlinked.text
    body = _execution(execution_client, draft_id).json()
    resource = body["steps"][0]["resources"][0]
    assert resource["state"] == "out-of-project"
    assert "text" not in resource
    assert "content" not in resource
    assert any(item["code"] == "resource-unavailable" for item in body["suggestions"])

    deleted_task = execution_client.delete(f"/api/tasks/{task_id}", headers=HEADERS_A)
    assert deleted_task.status_code == 204
    body = _execution(execution_client, draft_id).json()
    assert body["steps"][0]["task"]["state"] == "deleted"
    assert any(item["code"] == "task-unavailable" for item in body["suggestions"])

    deleted_node = execution_client.delete(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A)
    assert deleted_node.status_code == 204, deleted_node.text
    body = _execution(execution_client, draft_id).json()
    first = body["steps"][0]
    assert first["node"]["state"] == "deleted"
    assert first["evidence"]["state"] == "node-missing"
    assert first["evidence"]["mastery"] is None
    assert all(item["code"] != "completed-without-evidence" for item in body["suggestions"])
    assert project_id


def test_execution_requires_applied_draft_and_owner(execution_client: TestClient) -> None:
    project = execution_client.post("/api/projects", json={"name": "未应用"}, headers=HEADERS_A)
    project_id = project.json()["id"]
    draft = execution_client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "未应用路径"},
        headers=HEADERS_A,
    )
    draft_id = draft.json()["id"]
    unapplied = _execution(execution_client, draft_id)
    assert unapplied.status_code == 422, unapplied.text
    assert _execution(execution_client, draft_id, headers=HEADERS_B).status_code == 404
    _project, _resource, applied_draft, _applied = _setup_applied(execution_client)
    assert _execution(execution_client, applied_draft, headers=HEADERS_B).status_code == 404
    invalid = execution_client.get(
        f"/api/learning-path/drafts/{applied_draft}/execution",
        params={"today": "not-a-date"},
        headers=HEADERS_A,
    )
    assert invalid.status_code == 422


@pytest.mark.parametrize("operation", ["unlink-resource", "delete-task", "delete-project"])
async def test_read_snapshot_isolates_concurrent_writes(
    migrated_database_url: str, operation: str
) -> None:
    is_postgres = migrated_database_url.startswith("postgresql")
    journal_mode = ""
    if not is_postgres:
        path = Path(make_url(migrated_database_url).database or "")
        with sqlite3.connect(path) as connection:
            journal_mode = connection.execute("PRAGMA journal_mode").fetchone()[0]
            busy_timeout = connection.execute("PRAGMA busy_timeout").fetchone()[0]
        print(f"sqlite journal_mode={journal_mode} busy_timeout={busy_timeout}ms")
        assert journal_mode in {"delete", "truncate", "persist", "wal", "memory"}

    first = create_database(migrated_database_url)
    second = create_database(migrated_database_url)
    try:
        async with first.session_factory() as setup:
            project = await ProjectService(setup).create_project(
                "user-a", ProjectDraft(name="快照")
            )
            resource = await ResourceService(setup).import_file(
                "user-a",
                filename="snap.md",
                content=NOTE.encode(),
                project_id=project.id,
            )
            task = await TaskService(setup).create(
                "user-a", TaskDraft(project_id=project.id, title="快照任务")
            )
            await setup.commit()
            project_id = project.id
            resource_id = resource.id
            task_id = task.id

        table, column, value = {
            "unlink-resource": ("resource_projects", "resource_id", resource_id),
            "delete-task": ("tasks", "id", task_id),
            "delete-project": ("learning_projects", "id", project_id),
        }[operation]

        async def count(session) -> int:
            return int(
                await session.scalar(
                    text(f"SELECT COUNT(*) FROM {table} WHERE {column} = :value"),
                    {"value": value},
                )
                or 0
            )

        async def mutate_and_commit() -> None:
            async with first.session_factory() as writer:
                if operation == "unlink-resource":
                    await ResourceService(writer).update(
                        "user-a", resource_id, ResourcePatch(project_ids=())
                    )
                elif operation == "delete-task":
                    await TaskService(writer).delete("user-a", task_id)
                else:
                    await ProjectService(writer).delete_project("user-a", project_id)

        async with second.session_factory() as reader:
            await _begin_read_snapshot(reader)
            before = await count(reader)
            assert before == 1

            commit_task = asyncio.create_task(mutate_and_commit())
            if is_postgres or journal_mode == "wal":
                # The writer must have committed before the second read; only then
                # does the old snapshot prove isolation rather than timing.
                await asyncio.wait_for(commit_task, timeout=5)
            else:
                await asyncio.sleep(0.2)
                # Rollback-journal readers block the writer's commit.
                assert not commit_task.done()
            during = await count(reader)
            assert during == 1
            await reader.rollback()
            if not commit_task.done():
                await asyncio.wait_for(commit_task, timeout=5)
        async with second.session_factory() as after:
            assert await count(after) == 0
    finally:
        await first.dispose()
        await second.dispose()


async def test_postgresql_read_snapshot_uses_serializable_isolation(
    migrated_database_url: str,
) -> None:
    if not migrated_database_url.startswith("postgresql"):
        pytest.skip("PostgreSQL isolation check")
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            await _begin_read_snapshot(session)
            isolation = await session.scalar(text("SHOW transaction_isolation"))
            assert isolation == "serializable"
            read_only = await session.scalar(text("SHOW transaction_read_only"))
            assert read_only == "on"
            await session.rollback()
    finally:
        await database.dispose()


def test_moved_node_and_deleted_resource_states(execution_client: TestClient) -> None:
    project_id, resource_id, draft_id, applied = _setup_applied(execution_client)
    node_id = applied["nodeIds"]["step-1"]
    chapter = execution_client.post(
        "/api/knowledge/chapters",
        json={"projectId": project_id, "title": "新章节"},
        headers=HEADERS_A,
    )
    assert chapter.status_code == 201, chapter.text
    moved = execution_client.patch(
        f"/api/knowledge/nodes/{node_id}",
        json={"chapterId": chapter.json()["id"]},
        headers=HEADERS_A,
    )
    assert moved.status_code == 200, moved.text
    body = _execution(execution_client, draft_id).json()
    node = body["steps"][0]["node"]
    assert node["state"] == "moved"
    assert node["chapterTitle"] == "新章节"

    deleted = execution_client.delete(f"/api/resources/{resource_id}", headers=HEADERS_A)
    assert deleted.status_code == 204
    body = _execution(execution_client, draft_id).json()
    resource = body["steps"][0]["resources"][0]
    assert resource["state"] == "deleted"
    assert any(item["code"] == "resource-unavailable" for item in body["suggestions"])


def test_project_delete_makes_execution_not_found(execution_client: TestClient) -> None:
    project_id, _resource, draft_id, _applied = _setup_applied(execution_client)
    deleted = execution_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A)
    assert deleted.status_code == 204
    assert _execution(execution_client, draft_id).status_code == 404


def test_low_score_suggestion_cites_aggregate_totals(execution_client: TestClient) -> None:
    project_id, _resource, draft_id, applied = _setup_applied(execution_client)
    node_id = applied["nodeIds"]["step-1"]
    _create_assessment(execution_client, project_id, [node_id], wrong=True)
    chapter = execution_client.get(
        f"/api/knowledge/chapters?projectId={project_id}", headers=HEADERS_A
    ).json()[0]
    outside = execution_client.post(
        "/api/knowledge/nodes",
        json={"chapterId": chapter["id"], "title": "路径外知识点"},
        headers=HEADERS_A,
    )
    assert outside.status_code == 201, outside.text
    _create_assessment(execution_client, project_id, [node_id, outside.json()["id"]])

    body = _execution(execution_client, draft_id).json()
    suggestions = [item for item in body["suggestions"] if item["code"] == "review-below-threshold"]
    assert len(suggestions) == 1
    assert "1/2 分（50%）" in suggestions[0]["reason"]
    assert "整份评估成绩" in suggestions[0]["reason"]
