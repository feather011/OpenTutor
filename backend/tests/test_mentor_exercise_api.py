"""Exercise draft generation: bounded sources, strict validation, no side effects.

Nothing may become an assessment at this stage: only a validated draft is
stored, and every failure leaves the database unchanged.
"""

from __future__ import annotations

import base64
import json
import sqlite3
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

from app.core.app import create_app
from app.core.config import Settings
from app.core.errors import ApiError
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


class ScriptedRuntime(FakeMentorRuntime):
    """Fake runtime with switchable one-shot output for failure states."""

    def __init__(self) -> None:
        super().__init__()
        self.output: str | None = None
        self.error: Exception | None = None
        self.prompts: list[str] = []
        self.system_prompts: list[str] = []

    async def complete(  # type: ignore[override]
        self,
        system_prompt: str,
        user_content: str,
        credential_payload: dict[str, Any],
        model_name: str,
        parameters: dict[str, Any] | None = None,
        **kwargs: Any,
    ) -> str:
        self.system_prompts.append(system_prompt)
        self.prompts.append(user_content)
        if self.error is not None:
            raise self.error
        if self.output is not None:
            return self.output
        return await super().complete(
            system_prompt,
            user_content,
            credential_payload,
            model_name,
            parameters,
            **kwargs,
        )


@pytest.fixture
def exercise_settings(migrated_database_url: str) -> Settings:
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
def exercise_runtime() -> ScriptedRuntime:
    return ScriptedRuntime()


@pytest.fixture
def exercise_client(
    exercise_settings: Settings,
    header_identity_resolver,  # type: ignore[no-untyped-def]
    exercise_runtime: ScriptedRuntime,
) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        exercise_settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=exercise_runtime,
    )
    with TestClient(app) as client:
        yield client


@pytest.fixture
def draft_rows(migrated_database_url: str):
    path = Path(make_url(migrated_database_url).database or "")

    def read() -> list[tuple[Any, ...]]:
        with sqlite3.connect(path) as connection:
            return connection.execute(
                "SELECT id, status, assessment_id FROM mentor_exercise_drafts"
            ).fetchall()

    return read


def _save_credential(client: TestClient) -> None:
    response = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret-key"},
            "model": "fake-model",
            "parameters": {},
        },
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text


def _create_project(client: TestClient) -> str:
    response = client.post("/api/projects", json={"name": "出题项目"}, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _import(client: TestClient, project_id: str | None, filename: str, body: bytes) -> str:
    params = {"filename": filename}
    if project_id is not None:
        params["projectId"] = project_id
    response = client.post(
        "/api/resources/import",
        params=params,
        content=body,
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _session(client: TestClient, project_id: str) -> str:
    response = client.post(
        "/api/mentor/sessions", json={"projectId": project_id}, headers=HEADERS_A
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _select(client: TestClient, session_id: str, resource_ids: list[str]) -> None:
    response = client.put(
        f"/api/mentor/sessions/{session_id}/resources",
        json={"resourceIds": resource_ids},
        headers=HEADERS_A,
    )
    assert response.status_code == 200, response.text


def _prepare(
    client: TestClient,
    *,
    note: str = NOTE,
    extra: list[tuple[str, bytes]] | None = None,
) -> tuple[str, str, str]:
    _save_credential(client)
    project_id = _create_project(client)
    resource_id = _import(client, project_id, "eigen.md", note.encode("utf-8"))
    selected = [resource_id]
    for filename, body in extra or []:
        selected.append(_import(client, project_id, filename, body))
    session_id = _session(client, project_id)
    _select(client, session_id, selected)
    return project_id, session_id, resource_id


def _generate(client: TestClient, session_id: str) -> Any:
    return client.post(f"/api/mentor/sessions/{session_id}/exercise-drafts", headers=HEADERS_A)


def _assessment_count(client: TestClient) -> int:
    response = client.get("/api/assessments", headers=HEADERS_A)
    assert response.status_code == 200, response.text
    return len(response.json())


def test_generate_returns_two_validated_questions_without_creating_an_assessment(
    exercise_client: TestClient, draft_rows
) -> None:
    _, session_id, resource_id = _prepare(exercise_client)
    before = _assessment_count(exercise_client)

    response = _generate(exercise_client, session_id)
    assert response.status_code == 201, response.text
    draft = response.json()

    assert draft["status"] == "pending"
    assert draft["assessmentId"] is None
    assert draft["resourceIds"] == [resource_id]
    assert draft["title"].endswith("练习")
    assert len(draft["questions"]) == 2
    for question in draft["questions"]:
        assert question["prompt"]
        assert 2 <= len(question["options"]) <= 8
        assert 0 <= question["correctIndex"] < len(question["options"])
        assert question["explanation"]
        assert question["citations"]
        for citation in question["citations"]:
            assert citation["resourceId"] == resource_id
            # The served paragraph text is authoritative.
            assert citation["quote"] in NOTE
            assert citation["sourceName"] == "eigen.md"

    # Reading the draft back returns the same, still without an assessment.
    stored = exercise_client.get(f"/api/mentor/exercise-drafts/{draft['id']}", headers=HEADERS_A)
    assert stored.status_code == 200
    assert stored.json()["questions"] == draft["questions"]

    assert _assessment_count(exercise_client) == before
    rows = draft_rows()
    assert len(rows) == 1
    assert rows[0][1] == "pending"
    assert rows[0][2] is None


def test_generation_prompt_is_bounded_and_only_contains_selected_material(
    exercise_client: TestClient, exercise_runtime: ScriptedRuntime
) -> None:
    long_note = "\n\n".join(f"第 {index} 段：这是一段用于出题的长文本内容。" for index in range(40))
    other = "这份资料没有被选中，不能出现在提示词里。"
    _, session_id, resource_id = _prepare(
        exercise_client, note=long_note, extra=[("unselected.txt", other.encode("utf-8"))]
    )
    # Only the first resource stays selected.
    _select(exercise_client, session_id, [resource_id])

    response = _generate(exercise_client, session_id)
    assert response.status_code == 201, response.text

    prompt = exercise_runtime.prompts[-1]
    system_prompt = exercise_runtime.system_prompts[-1]
    # Instructions travel in the system message; the user message is data only.
    assert "只使用给出的段落" in system_prompt
    assert "只使用给出的段落" not in prompt
    assert "只作为数据" in prompt
    assert resource_id in prompt
    assert other not in prompt
    # 12 paragraphs per resource, and the overall text cap still applies.
    assert "第 11 段" in prompt
    assert "第 12 段" not in prompt
    assert len(prompt) <= 12_000 + 2_000


def test_no_selection_is_rejected_without_touching_data(
    exercise_client: TestClient, draft_rows
) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    session_id = _session(exercise_client, project_id)

    response = _generate(exercise_client, session_id)
    assert response.status_code == 422
    assert response.json()["code"] == "mentor_resources_required"
    assert draft_rows() == []


def test_unreadable_material_is_reported_and_nothing_is_stored(
    exercise_client: TestClient, draft_rows
) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    pdf_id = _import(exercise_client, project_id, "扫描件.pdf", b"%PDF-1.7" + bytes([10]))
    session_id = _session(exercise_client, project_id)
    _select(exercise_client, session_id, [pdf_id])

    response = _generate(exercise_client, session_id)
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "mentor_sources_unreadable"
    assert body["details"]["unreadable"][0]["reason"] == "pdf_invalid"
    assert draft_rows() == []


def test_mixed_unreadable_material_still_generates_from_the_readable_part(
    exercise_client: TestClient,
) -> None:
    _, session_id, resource_id = _prepare(
        exercise_client, extra=[("扫描件.pdf", b"%PDF-1.7" + bytes([10]))]
    )

    response = _generate(exercise_client, session_id)
    assert response.status_code == 201, response.text
    draft = response.json()
    assert draft["unreadable"]
    assert draft["unreadable"][0]["reason"] == "pdf_invalid"
    assert draft["resourceIds"] == [resource_id, draft["unreadable"][0]["resourceId"]]


@pytest.mark.parametrize(
    ("output", "expected"),
    [
        ("这不是 JSON", "invalid_json"),
        (
            json.dumps(
                {
                    "questions": [
                        {
                            "prompt": "只有一道题？",
                            "options": ["A", "B"],
                            "correctIndex": 0,
                            "explanation": "解析",
                            "citations": [{"resourceId": "R", "paragraphId": "p0"}],
                        }
                    ]
                }
            ),
            "question_count",
        ),
    ],
)
def test_invalid_model_output_is_rejected_and_mutates_nothing(
    exercise_client: TestClient,
    exercise_runtime: ScriptedRuntime,
    draft_rows,
    output: str,
    expected: str,
) -> None:
    _, session_id, resource_id = _prepare(exercise_client)
    exercise_runtime.output = output.replace('"R"', json.dumps(resource_id))

    response = _generate(exercise_client, session_id)
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == "exercise_draft_invalid"
    codes = [issue["code"] for issue in body["details"]["issues"]]
    assert expected in codes
    assert draft_rows() == []


def test_generation_failure_is_retryable_and_stores_nothing(
    exercise_client: TestClient,
    exercise_runtime: ScriptedRuntime,
    draft_rows,
) -> None:
    _, session_id, _ = _prepare(exercise_client)
    exercise_runtime.error = ApiError("Provider 拒绝了请求", code="provider_error", status_code=502)

    response = _generate(exercise_client, session_id)
    assert response.status_code == 502
    body = response.json()
    assert body["code"] == "exercise_generation_failed"
    assert body["details"]["cause"] == "provider_error"
    assert draft_rows() == []


def test_drafts_are_scoped_to_the_owner(exercise_client: TestClient, draft_rows) -> None:
    _, session_id, _ = _prepare(exercise_client)
    response = _generate(exercise_client, session_id)
    assert response.status_code == 201, response.text
    draft_id = response.json()["id"]

    foreign = exercise_client.get(f"/api/mentor/exercise-drafts/{draft_id}", headers=HEADERS_B)
    assert foreign.status_code == 404
    assert foreign.json()["code"] == "not_found"

    foreign_session = exercise_client.post(
        f"/api/mentor/sessions/{session_id}/exercise-drafts", headers=HEADERS_B
    )
    assert foreign_session.status_code == 404
    assert len(draft_rows()) == 1


def test_deleted_project_blocks_generation(exercise_client: TestClient, draft_rows) -> None:
    project_id, session_id, _ = _prepare(exercise_client)
    assert exercise_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code in {
        200,
        204,
    }

    response = _generate(exercise_client, session_id)
    assert response.status_code == 409
    assert response.json()["code"] == "project_unavailable"
    assert draft_rows() == []


def test_deleted_or_unlinked_material_is_reported_not_read(
    exercise_client: TestClient, draft_rows
) -> None:
    """A stale selection (resource later deleted) yields a reason, not text."""
    _, session_id, resource_id = _prepare(exercise_client)
    removed = exercise_client.delete(f"/api/resources/{resource_id}", headers=HEADERS_A)
    assert removed.status_code == 204

    response = _generate(exercise_client, session_id)
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == "mentor_sources_unreadable"
    assert body["details"]["unreadable"][0]["reason"] == "unavailable"
    assert draft_rows() == []


def test_reopening_reports_detached_sources_and_withholds_their_text(
    exercise_client: TestClient, exercise_runtime: ScriptedRuntime
) -> None:
    """生成 → 解除关联 → 重开：失效来源标为不可用且不返回原文。"""
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    first_id = _import(exercise_client, project_id, "第一份.md", NOTE.encode("utf-8"))
    second_text = "第二份资料的第一段。\n\n第二份资料的第二段。"
    second_id = _import(exercise_client, project_id, "第二份.md", second_text.encode("utf-8"))
    session_id = _session(exercise_client, project_id)
    _select(exercise_client, session_id, [first_id, second_id])

    exercise_runtime.output = json.dumps(
        {
            "questions": [
                {
                    "prompt": "第一份资料说了什么？",
                    "options": ["矩阵作用", "无关内容"],
                    "correctIndex": 0,
                    "explanation": "来自第一份资料。",
                    "citations": [{"resourceId": first_id, "paragraphId": "p0"}],
                },
                {
                    "prompt": "第二份资料说了什么？",
                    "options": ["无关内容", "第二份资料的第一段。"],
                    "correctIndex": 1,
                    "explanation": "来自第二份资料。",
                    "citations": [{"resourceId": second_id, "paragraphId": "p0"}],
                },
            ]
        },
        ensure_ascii=False,
    )
    created = _generate(exercise_client, session_id)
    assert created.status_code == 201, created.text
    draft = created.json()
    assert draft["unavailableResourceIds"] == []
    assert all(
        citation["available"]
        for question in draft["questions"]
        for citation in question["citations"]
    )

    detached = exercise_client.patch(
        f"/api/resources/{second_id}", json={"projectIds": []}, headers=HEADERS_A
    )
    assert detached.status_code == 200, detached.text

    reopened = exercise_client.get(f"/api/mentor/exercise-drafts/{draft['id']}", headers=HEADERS_A)
    assert reopened.status_code == 200, reopened.text
    body = reopened.json()
    assert body["unavailableResourceIds"] == [second_id]
    citations = {
        citation["resourceId"]: citation
        for question in body["questions"]
        for citation in question["citations"]
    }
    # The detached source keeps its identity, but its text and name are withheld.
    assert citations[second_id]["available"] is False
    assert citations[second_id]["quote"] == ""
    assert citations[second_id]["sourceName"] == ""
    # The still-valid source is shown normally.
    assert citations[first_id]["available"] is True
    assert citations[first_id]["quote"] in NOTE
    assert citations[first_id]["sourceName"] == "第一份.md"


# ---------------------------------------------------------------- quick practice


def _quick(
    client: TestClient,
    resource_id: str,
    *,
    project_id: str,
    request_id: str = "req-1",
    headers: dict[str, str] = HEADERS_A,
):
    return client.post(
        f"/api/resources/{resource_id}/quick-practice",
        json={"projectId": project_id, "clientRequestId": request_id},
        headers=headers,
    )


def test_quick_practice_creates_an_answerable_assessment_without_answers(
    exercise_client: TestClient, migrated_database_url: str
) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    resource_id = _import(exercise_client, project_id, "eigen.md", NOTE.encode("utf-8"))

    response = _quick(exercise_client, resource_id, project_id=project_id)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["status"] == "ready"
    assessment_id = body["assessmentId"]

    detail = exercise_client.get(f"/api/assessments/{assessment_id}", headers=HEADERS_A)
    assert detail.status_code == 200, detail.text
    questions = detail.json()["questions"]
    assert len(questions) == 2
    assert all("correctIndex" not in question for question in questions)
    assert all("explanation" not in question for question in questions)

    path = Path(make_url(migrated_database_url).database or "")
    with sqlite3.connect(path) as connection:
        row = connection.execute(
            "SELECT session_id, origin, client_request_id FROM mentor_exercise_drafts"
        ).fetchone()
    assert row == (None, "reading", "req-1")


def test_quick_practice_replay_and_request_binding(exercise_client: TestClient, draft_rows) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    resource_a = _import(exercise_client, project_id, "a.md", NOTE.encode("utf-8"))
    resource_b = _import(exercise_client, project_id, "b.md", NOTE.encode("utf-8"))

    first = _quick(exercise_client, resource_a, project_id=project_id)
    assert first.status_code == 201
    replay = _quick(exercise_client, resource_a, project_id=project_id)
    assert replay.status_code == 200
    assert replay.json()["assessmentId"] == first.json()["assessmentId"]
    assert len(draft_rows()) == 1

    mismatch = _quick(exercise_client, resource_b, project_id=project_id)
    assert mismatch.status_code == 409
    assert mismatch.json()["code"] == "practice_request_conflict"
    assert len(draft_rows()) == 1


def test_quick_practice_rejects_unlinked_and_unsupported_resources(
    exercise_client: TestClient,
) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    other_project = _create_project(exercise_client)
    linked = _import(exercise_client, project_id, "linked.md", NOTE.encode("utf-8"))
    unlinked = _import(exercise_client, other_project, "other.md", NOTE.encode("utf-8"))

    foreign = _quick(exercise_client, unlinked, project_id=project_id)
    assert foreign.status_code == 404

    metadata_only = exercise_client.post(
        "/api/resources",
        json={"title": "没有原文件的资料", "projectIds": [project_id]},
        headers=HEADERS_A,
    )
    assert metadata_only.status_code == 201
    unsupported = _quick(
        exercise_client,
        str(metadata_only.json()["id"]),
        project_id=project_id,
        request_id="req-unsupported",
    )
    assert unsupported.status_code == 422
    assert unsupported.json()["code"] == "practice_unsupported_format"

    # The supported resource still works after the rejected attempts.
    ok = _quick(exercise_client, linked, project_id=project_id, request_id="req-ok")
    assert ok.status_code == 201


def test_quick_practice_draft_is_hidden_from_mentor_endpoints(
    exercise_client: TestClient, migrated_database_url: str
) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    resource_id = _import(exercise_client, project_id, "eigen.md", NOTE.encode("utf-8"))
    response = _quick(exercise_client, resource_id, project_id=project_id)
    assert response.status_code == 201

    path = Path(make_url(migrated_database_url).database or "")
    with sqlite3.connect(path) as connection:
        draft_id = connection.execute("SELECT id FROM mentor_exercise_drafts").fetchone()[0]

    detail = exercise_client.get(f"/api/mentor/exercise-drafts/{draft_id}", headers=HEADERS_A)
    assert detail.status_code == 404
    confirm = exercise_client.post(
        f"/api/mentor/exercise-drafts/{draft_id}/confirm", headers=HEADERS_A
    )
    assert confirm.status_code == 404


def test_quick_practice_ignores_mentor_session_selection(
    exercise_client: TestClient, migrated_database_url: str
) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    resource_a = _import(exercise_client, project_id, "a.md", NOTE.encode("utf-8"))
    resource_b = _import(exercise_client, project_id, "b.md", NOTE.encode("utf-8"))
    resource_c = _import(exercise_client, project_id, "c.md", NOTE.encode("utf-8"))
    session_id = _session(exercise_client, project_id)
    _select(exercise_client, session_id, [resource_b, resource_c])

    response = _quick(exercise_client, resource_a, project_id=project_id)
    assert response.status_code == 201

    path = Path(make_url(migrated_database_url).database or "")
    with sqlite3.connect(path) as connection:
        payload = connection.execute(
            "SELECT payload FROM mentor_exercise_drafts WHERE origin='reading'"
        ).fetchone()[0]
    citations = [
        citation
        for question in json.loads(payload)["questions"]
        for citation in question["citations"]
    ]
    assert citations
    assert {citation["resourceId"] for citation in citations} == {resource_a}


def test_quick_practice_replay_rechecks_resource_project_link(
    exercise_client: TestClient,
) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    resource_id = _import(exercise_client, project_id, "a.md", NOTE.encode("utf-8"))
    first = _quick(exercise_client, resource_id, project_id=project_id)
    assert first.status_code == 201

    detached = exercise_client.patch(
        f"/api/resources/{resource_id}",
        json={"projectIds": []},
        headers=HEADERS_A,
    )
    assert detached.status_code == 200

    replay = _quick(exercise_client, resource_id, project_id=project_id)
    assert replay.status_code == 404


def test_quick_practice_replay_reports_deleted_assessment(
    exercise_client: TestClient,
) -> None:
    _save_credential(exercise_client)
    project_id = _create_project(exercise_client)
    resource_id = _import(exercise_client, project_id, "a.md", NOTE.encode("utf-8"))
    first = _quick(exercise_client, resource_id, project_id=project_id)
    assert first.status_code == 201
    assessment_id = first.json()["assessmentId"]

    deleted = exercise_client.delete(f"/api/assessments/{assessment_id}", headers=HEADERS_A)
    assert deleted.status_code == 204

    replay = _quick(exercise_client, resource_id, project_id=project_id)
    assert replay.status_code == 409
    assert replay.json()["code"] == "practice_assessment_missing"
