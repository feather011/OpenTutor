"""Structured learning-path generation: validation, evidence and retry boundaries."""

from __future__ import annotations

import base64
import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

from app.core.app import create_app
from app.core.config import Settings
from app.domain.learning_path_generation import (
    EvidenceItem,
    GenerationContext,
    LearningPathGenerationInvalid,
    parse_generation_output,
)
from app.mentor.fake_runtime import FakeMentorRuntime

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
NOTE = "\n\n".join(
    [
        "特征向量方向不变，特征值描述缩放比例。",
        "矩阵可以对角化时，可以用特征向量组成可逆矩阵。",
    ]
)


class SequenceCompletionRuntime(FakeMentorRuntime):
    def __init__(self, outputs: list[str]) -> None:
        super().__init__()
        self.outputs = list(outputs)

    async def complete(
        self,
        system_prompt: str,
        user_content: str,
        credential_payload: dict[str, Any],
        model_name: str,
        parameters: dict[str, Any] | None = None,
        *,
        max_tokens: int = 1200,
        timeout_seconds: float = 90.0,
    ) -> str:
        self.validate_credential(credential_payload)
        if not self.outputs:
            return await super().complete(
                system_prompt,
                user_content,
                credential_payload,
                model_name,
                parameters,
                max_tokens=max_tokens,
                timeout_seconds=timeout_seconds,
            )
        return self.outputs.pop(0)


def _settings(database_url: str) -> Settings:
    return Settings(
        _env_file=None,
        database_url=database_url,
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
        mentor_enabled=True,
        mentor_credential_key=MENTOR_KEY,
    )


def _resolver():
    from app.core.identity import build_identity_resolver

    return build_identity_resolver("header")


@contextmanager
def _client(database_url: str, runtime: FakeMentorRuntime) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        _settings(database_url),
        identity_resolver=_resolver(),
        mentor_runtime=runtime,
    )
    with TestClient(app) as client:
        yield client


@pytest.fixture
def generation_client(migrated_database_url: str) -> Iterator[TestClient]:
    with _client(migrated_database_url, FakeMentorRuntime()) as client:
        yield client


def _project(client: TestClient, name: str = "路径项目") -> str:
    response = client.post("/api/projects", json={"name": name}, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _resource(client: TestClient, project_id: str, text: str = NOTE) -> str:
    response = client.post(
        f"/api/resources/import?filename=path-note.md&projectId={project_id}",
        content=text.encode(),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _credential(client: TestClient) -> None:
    response = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret"},
            "model": "fake-model",
        },
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text


def _draft(client: TestClient, project_id: str) -> dict[str, Any]:
    response = client.post(
        "/api/learning-path/drafts",
        json={"projectId": project_id, "goal": "四周掌握特征值", "timeframe": "4 周"},
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text
    draft: dict[str, Any] = response.json()
    return draft


def _select(client: TestClient, draft_id: str, *, resource_ids: list[str], version: int) -> Any:
    return client.put(
        f"/api/learning-path/drafts/{draft_id}/sources",
        json={"resourceIds": resource_ids, "candidateIds": [], "version": version},
        headers=HEADERS_A,
    )


def _generate(client: TestClient, draft_id: str, version: int) -> Any:
    return client.post(
        f"/api/learning-path/drafts/{draft_id}/generate",
        json={"version": version},
        headers=HEADERS_A,
    )


def _counts(settings: Settings) -> dict[str, int]:
    path = Path(make_url(settings.database_url).database or "")
    tables = ("resources", "knowledge_nodes", "tasks", "plan_entries", "assessments")
    with sqlite3.connect(path) as connection:
        return {
            table: connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            for table in tables
        }


def _context() -> GenerationContext:
    return GenerationContext(
        goal="四周掌握特征值",
        timeframe="4 周",
        start_date=date(2026, 12, 1),
        weeks=4,
        evidence=(
            EvidenceItem(
                kind="resource",
                source_id="r-1",
                paragraph_id="p0",
                source_name="笔记.md",
                page=None,
                text="特征向量方向不变。",
            ),
        ),
        existing_node_ids=frozenset({"node-1"}),
    )


def _step(**overrides: Any) -> dict[str, Any]:
    step = {
        "id": "step-1",
        "title": "理解特征值",
        "objective": "读完第一段并总结定义。",
        "estimatedMinutes": 30,
        "plannedDate": "2026-12-02",
        "prerequisiteIds": [],
        "sources": [{"kind": "resource", "id": "r-1", "paragraphId": "p0"}],
    }
    step.update(overrides)
    return step


def test_valid_generation_persists_server_resolved_steps_and_writes_no_learning_rows(
    generation_client: TestClient, migrated_settings: Settings
) -> None:
    project_id = _project(generation_client)
    resource_id = _resource(generation_client, project_id)
    _credential(generation_client)
    draft = _draft(generation_client, project_id)
    selected = _select(generation_client, draft["id"], resource_ids=[resource_id], version=1)
    assert selected.status_code == 200, selected.text
    before = _counts(migrated_settings)

    generated = _generate(generation_client, draft["id"], version=2)
    assert generated.status_code == 200, generated.text
    body = generated.json()
    assert body["selectedResourceIds"] == [resource_id]
    assert body["version"] == 3
    assert len(body["steps"]) == 1
    step = body["steps"][0]
    assert step["sources"][0] == {
        "kind": "resource",
        "id": resource_id,
        "paragraphId": "p0",
        "sourceName": "path-note.md",
        "page": None,
    }
    assert "quote" not in step["sources"][0]

    reopened = generation_client.get(
        f"/api/learning-path/drafts/{draft['id']}", headers=HEADERS_A
    ).json()
    assert reopened["steps"] == body["steps"]
    assert _counts(migrated_settings) == before


def test_selection_is_versioned_and_rejects_foreign_or_pending_sources(
    generation_client: TestClient,
) -> None:
    project_id = _project(generation_client)
    resource_id = _resource(generation_client, project_id)
    other_project = _project(generation_client, "另一个项目")
    other_resource = _resource(generation_client, other_project, "另一份资料。")
    draft = _draft(generation_client, project_id)

    stale = _select(generation_client, draft["id"], resource_ids=[resource_id], version=99)
    assert stale.status_code == 409
    foreign = _select(generation_client, draft["id"], resource_ids=[other_resource], version=1)
    assert foreign.status_code == 404

    pending = generation_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/links",
        json={"url": "https://example.org/pending", "version": 1},
        headers=HEADERS_A,
    )
    assert pending.status_code == 200, pending.text
    pending_id = pending.json()["candidates"][0]["id"]
    rejected = generation_client.put(
        f"/api/learning-path/drafts/{draft['id']}/sources",
        json={"resourceIds": [], "candidateIds": [pending_id], "version": 2},
        headers=HEADERS_A,
    )
    assert rejected.status_code == 422


def test_validated_candidate_can_be_selected_and_used_as_evidence(
    generation_client: TestClient,
) -> None:
    project_id = _project(generation_client)
    _credential(generation_client)
    draft = _draft(generation_client, project_id)
    uploaded = generation_client.post(
        f"/api/learning-path/drafts/{draft['id']}/candidates/files",
        params={"filename": "candidate.md", "version": 1},
        content=b"# Candidate\n\nValidated evidence paragraph.",
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert uploaded.status_code == 200, uploaded.text
    candidate = uploaded.json()["candidates"][0]
    selected = generation_client.put(
        f"/api/learning-path/drafts/{draft['id']}/sources",
        json={"resourceIds": [], "candidateIds": [candidate["id"]], "version": 2},
        headers=HEADERS_A,
    )
    assert selected.status_code == 200, selected.text
    assert selected.json()["selectedCandidateIds"] == [candidate["id"]]

    generated = _generate(generation_client, draft["id"], version=3)
    assert generated.status_code == 200, generated.text
    source = generated.json()["steps"][0]["sources"][0]
    assert source["kind"] == "candidate"
    assert source["id"] == candidate["id"]
    assert source["paragraphId"].startswith("p")


def test_cross_account_cannot_select_sources(generation_client: TestClient) -> None:
    project_id = _project(generation_client)
    resource_id = _resource(generation_client, project_id)
    draft = _draft(generation_client, project_id)
    response = generation_client.put(
        f"/api/learning-path/drafts/{draft['id']}/sources",
        json={"resourceIds": [resource_id], "candidateIds": [], "version": 1},
        headers=HEADERS_B,
    )
    assert response.status_code == 404


def test_no_evidence_does_not_call_the_model(generation_client: TestClient) -> None:
    project_id = _project(generation_client)
    _credential(generation_client)
    draft = _draft(generation_client, project_id)

    generated = _generate(generation_client, draft["id"], version=1)
    assert generated.status_code == 422
    assert generated.json()["code"] == "learning_path_insufficient_evidence"
    current = generation_client.get(
        f"/api/learning-path/drafts/{draft['id']}", headers=HEADERS_A
    ).json()
    assert current["steps"] == []
    assert current["version"] == 1


def test_invalid_output_keeps_the_draft_retryable(migrated_database_url: str) -> None:
    with _client(migrated_database_url, SequenceCompletionRuntime(["不是 JSON"])) as client:
        project_id = _project(client)
        resource_id = _resource(client, project_id)
        _credential(client)
        draft = _draft(client, project_id)
        assert (
            _select(client, draft["id"], resource_ids=[resource_id], version=1).status_code == 200
        )
        failed = _generate(client, draft["id"], version=2)
        assert failed.status_code == 502
        assert failed.json()["code"] == "learning_path_generation_invalid"
        current = client.get(f"/api/learning-path/drafts/{draft['id']}", headers=HEADERS_A).json()
        assert current["version"] == 2
        assert current["steps"] == []
        retried = _generate(client, draft["id"], version=2)
        assert retried.status_code == 200, retried.text
        assert len(retried.json()["steps"]) == 1


def test_generation_conflict_does_not_overwrite_a_newer_edit(
    migrated_database_url: str,
) -> None:
    # A model response computed for version 2 must not land after a version-3 edit.
    runtime = SequenceCompletionRuntime([])
    with _client(migrated_database_url, runtime) as client:
        project_id = _project(client)
        resource_id = _resource(client, project_id)
        _credential(client)
        draft = _draft(client, project_id)
        assert (
            _select(client, draft["id"], resource_ids=[resource_id], version=1).status_code == 200
        )
        edited = client.patch(
            f"/api/learning-path/drafts/{draft['id']}",
            json={"goal": "新的目标", "version": 2},
            headers=HEADERS_A,
        )
        assert edited.status_code == 200
        conflict = _generate(client, draft["id"], version=2)
        assert conflict.status_code == 409


def test_parse_rejects_unknown_sources_forward_prerequisites_and_bad_dates() -> None:
    context = _context()
    valid = {
        "status": "ok",
        "steps": [
            _step(
                plannedDate="2026-12-29",
                prerequisiteIds=["node-1"],
                sources=[
                    {
                        "kind": "resource",
                        "id": "r-1",
                        "paragraphId": "p0",
                        "sourceName": "模型伪造的名称",
                        "quote": "模型伪造的原文",
                    }
                ],
            )
        ],
    }
    parsed = parse_generation_output(json.dumps(valid, ensure_ascii=False), context)
    assert parsed[0]["id"] == "step-1"
    assert parsed[0]["sources"][0]["sourceName"] == "笔记.md"
    assert "quote" not in parsed[0]["sources"][0]

    unknown = {
        "status": "ok",
        "steps": [_step(sources=[{"kind": "resource", "id": "r-1", "paragraphId": "p99"}])],
    }
    with pytest.raises(LearningPathGenerationInvalid) as unknown_error:
        parse_generation_output(json.dumps(unknown, ensure_ascii=False), context)
    assert "未选择" in str(unknown_error.value.details["reason"])

    forward = {
        "status": "ok",
        "steps": [
            _step(prerequisiteIds=["step-2"]),
            _step(id="step-2"),
        ],
    }
    with pytest.raises(LearningPathGenerationInvalid) as forward_error:
        parse_generation_output(json.dumps(forward, ensure_ascii=False), context)
    assert "先修" in str(forward_error.value.details["reason"])

    bad_date = {"status": "ok", "steps": [_step(plannedDate="2027-01-01")]}
    with pytest.raises(LearningPathGenerationInvalid) as date_error:
        parse_generation_output(json.dumps(bad_date, ensure_ascii=False), context)
    assert "时间范围" in str(date_error.value.details["reason"])


def test_parse_rejects_too_many_steps_and_duplicate_ids() -> None:
    context = _context()
    too_many = {"status": "ok", "steps": [_step(id=f"step-{i}") for i in range(1, 14)]}
    with pytest.raises(LearningPathGenerationInvalid) as many_error:
        parse_generation_output(json.dumps(too_many, ensure_ascii=False), context)
    assert "步骤数量" in str(many_error.value.details["reason"])

    duplicate = {"status": "ok", "steps": [_step(), _step()]}
    with pytest.raises(LearningPathGenerationInvalid) as duplicate_error:
        parse_generation_output(json.dumps(duplicate, ensure_ascii=False), context)
    assert "重复" in str(duplicate_error.value.details["reason"])


def test_editing_steps_keeps_server_sources_and_input_changes_mark_them_stale(
    generation_client: TestClient,
) -> None:
    project_id = _project(generation_client)
    resource_id = _resource(generation_client, project_id)
    _credential(generation_client)
    draft = _draft(generation_client, project_id)
    assert (
        _select(generation_client, draft["id"], resource_ids=[resource_id], version=1).status_code
        == 200
    )
    generated = _generate(generation_client, draft["id"], version=2)
    assert generated.status_code == 200, generated.text
    step = generated.json()["steps"][0]
    start_date = generated.json()["createdAt"][:10]
    assert generated.json()["stepsStale"] is False

    edited = generation_client.put(
        f"/api/learning-path/drafts/{draft['id']}/steps",
        json={
            "version": 3,
            "steps": [
                {
                    "id": step["id"],
                    "title": "编辑后的步骤",
                    "objective": "编辑后的目标",
                    "estimatedMinutes": 45,
                    "plannedDate": start_date,
                    "prerequisiteIds": [],
                    "sources": [{"kind": "candidate", "id": "forged", "paragraphId": "p99"}],
                }
            ],
        },
        headers=HEADERS_A,
    )
    assert edited.status_code == 200, edited.text
    edited_body = edited.json()
    assert edited_body["steps"][0]["title"] == "编辑后的步骤"
    assert edited_body["steps"][0]["sources"] == step["sources"]
    assert edited_body["stepsStale"] is False

    changed_input = generation_client.patch(
        f"/api/learning-path/drafts/{draft['id']}",
        json={"goal": "新的学习目标", "version": 4},
        headers=HEADERS_A,
    )
    assert changed_input.status_code == 200, changed_input.text
    changed = changed_input.json()
    assert changed["steps"] == edited_body["steps"]
    assert changed["stepsStale"] is True

    edited_again = generation_client.put(
        f"/api/learning-path/drafts/{draft['id']}/steps",
        json={
            "version": 5,
            "steps": [
                {
                    **{
                        key: edited_body["steps"][0][key]
                        for key in (
                            "id",
                            "title",
                            "objective",
                            "estimatedMinutes",
                            "plannedDate",
                            "prerequisiteIds",
                        )
                    },
                    "title": "仍然保留的编辑",
                }
            ],
        },
        headers=HEADERS_A,
    )
    assert edited_again.status_code == 200, edited_again.text
    assert edited_again.json()["stepsStale"] is True
    assert edited_again.json()["steps"][0]["sources"] == step["sources"]


def test_editing_steps_rejects_added_or_missing_step_ids(generation_client: TestClient) -> None:
    project_id = _project(generation_client)
    resource_id = _resource(generation_client, project_id)
    _credential(generation_client)
    draft = _draft(generation_client, project_id)
    assert (
        _select(generation_client, draft["id"], resource_ids=[resource_id], version=1).status_code
        == 200
    )
    generated = _generate(generation_client, draft["id"], version=2)
    assert generated.status_code == 200, generated.text
    step = generated.json()["steps"][0]
    response = generation_client.put(
        f"/api/learning-path/drafts/{draft['id']}/steps",
        json={
            "version": 3,
            "steps": [
                {
                    "id": step["id"],
                    "title": "标题",
                    "objective": "目标",
                    "estimatedMinutes": 30,
                    "plannedDate": None,
                    "prerequisiteIds": [],
                },
                {
                    "id": "step-extra",
                    "title": "额外步骤",
                    "objective": "额外目标",
                    "estimatedMinutes": 30,
                    "plannedDate": None,
                    "prerequisiteIds": [],
                },
            ],
        },
        headers=HEADERS_A,
    )
    assert response.status_code == 422
