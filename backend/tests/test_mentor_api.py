"""Mentor API integration tests against an isolated migrated database."""

from __future__ import annotations

import base64
import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.mentor.fake_runtime import FakeMentorRuntime

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()


@pytest.fixture
def mentor_settings(migrated_database_url: str) -> Settings:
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
def mentor_app(mentor_settings: Settings, header_identity_resolver):  # type: ignore[no-untyped-def]
    return create_app(
        mentor_settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=FakeMentorRuntime(),
    )


@pytest.fixture
def mentor_client(mentor_app: FastAPI) -> Iterator[TestClient]:
    with TestClient(mentor_app) as client:
        yield client


def _create_project(client: TestClient, headers: dict[str, str] = HEADERS_A) -> str:
    response = client.post("/api/projects", json={"name": "Mentor 项目"}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _save_credential(client: TestClient, headers: dict[str, str] = HEADERS_A) -> None:
    response = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret-key"},
            "model": "fake-model",
            "parameters": {},
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    assert "secret-key" not in response.text


def _create_session(client: TestClient, project_id: str) -> str:
    response = client.post(
        "/api/mentor/sessions", json={"projectId": project_id}, headers=HEADERS_A
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _frames(text: str) -> list[tuple[str, dict[str, Any]]]:
    frames: list[tuple[str, dict[str, Any]]] = []
    event = ""
    for line in text.splitlines():
        if line.startswith("event: "):
            event = line[7:]
        elif line.startswith("data: "):
            frames.append((event, json.loads(line[6:])))
    return frames


def test_create_session_send_and_read_messages(mentor_client: TestClient) -> None:
    project_id = _create_project(mentor_client)
    _save_credential(mentor_client)
    session_id = _create_session(mentor_client, project_id)

    with mentor_client.stream(
        "POST",
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": "这个项目有哪些任务？"},
        headers=HEADERS_A,
    ) as response:
        assert response.status_code == 200
        body = "".join(response.iter_text())
    frames = _frames(body)
    assert frames[0][0] == "message_start"
    assert any(event == "tool_start" for event, _ in frames)
    assert any(event == "tool_end" for event, _ in frames)
    assert any(event == "text_delta" for event, _ in frames)
    assert frames[-1][0] == "message_end"

    messages = mentor_client.get(f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A)
    assert messages.status_code == 200, messages.text
    payload = messages.json()
    assert [item["role"] for item in payload["items"]] == ["user", "assistant"]
    assistant = payload["items"][1]
    assert assistant["status"] == "complete"
    assert "没有可读取的开放任务" in assistant["content"]
    assert assistant["toolCalls"][0]["name"] == "list_tasks"

    sessions = mentor_client.get(f"/api/mentor/sessions?projectId={project_id}", headers=HEADERS_A)
    assert sessions.status_code == 200
    assert sessions.json()["items"][0]["id"] == session_id


def test_cross_account_isolation(mentor_client: TestClient) -> None:
    project_id = _create_project(mentor_client)
    _save_credential(mentor_client)
    session_id = _create_session(mentor_client, project_id)

    assert (
        mentor_client.get(f"/api/mentor/sessions/{session_id}", headers=HEADERS_B).status_code
        == 404
    )
    assert (
        mentor_client.get(
            f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_B
        ).status_code
        == 404
    )
    assert (
        mentor_client.post(
            f"/api/mentor/sessions/{session_id}/messages",
            json={"content": "hi"},
            headers=HEADERS_B,
        ).status_code
        == 404
    )
    assert (
        mentor_client.post(
            f"/api/mentor/sessions/{session_id}/interrupt", headers=HEADERS_B
        ).status_code
        == 404
    )
    assert (
        mentor_client.delete(f"/api/mentor/sessions/{session_id}", headers=HEADERS_B).status_code
        == 404
    )
    assert mentor_client.get("/api/mentor/credentials", headers=HEADERS_B).json()["items"] == []


def test_interrupt_on_idle_session_is_accepted_and_harmless(
    mentor_client: TestClient,
) -> None:
    project_id = _create_project(mentor_client)
    _save_credential(mentor_client)
    session_id = _create_session(mentor_client, project_id)

    response = mentor_client.post(f"/api/mentor/sessions/{session_id}/interrupt", headers=HEADERS_A)
    assert response.status_code == 202
    assert response.json()["status"] == "accepted"

    session = mentor_client.get(f"/api/mentor/sessions/{session_id}", headers=HEADERS_A)
    assert session.status_code == 200
    assert (
        mentor_client.get(f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A).json()[
            "items"
        ]
        == []
    )


def test_project_deletion_preserves_history_and_blocks_generation(
    mentor_client: TestClient,
) -> None:
    project_id = _create_project(mentor_client)
    _save_credential(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    with mentor_client.stream(
        "POST",
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": "你好"},
        headers=HEADERS_A,
    ) as response:
        response.read()

    assert mentor_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 204

    session = mentor_client.get(f"/api/mentor/sessions/{session_id}", headers=HEADERS_A)
    assert session.status_code == 200
    assert session.json()["projectAvailable"] is False
    messages = mentor_client.get(f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A)
    assert len(messages.json()["items"]) == 2

    blocked = mentor_client.post(
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": "继续"},
        headers=HEADERS_A,
    )
    assert blocked.status_code == 409
    assert blocked.json()["code"] == "project_unavailable"


def _stream(client: TestClient, method: str, path: str, **kwargs: object) -> str:
    with client.stream(method, path, **kwargs) as response:  # type: ignore[arg-type]
        assert response.status_code == 200
        return "".join(response.iter_text())


def test_client_message_id_is_idempotent(mentor_client: TestClient) -> None:
    project_id = _create_project(mentor_client)
    _save_credential(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    body = {"content": "只发一次", "clientMessageId": "client-1"}
    _stream(
        mentor_client,
        "POST",
        f"/api/mentor/sessions/{session_id}/messages",
        json=body,
        headers=HEADERS_A,
    )
    duplicate = mentor_client.post(
        f"/api/mentor/sessions/{session_id}/messages",
        json=body,
        headers=HEADERS_A,
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "mentor_duplicate_message"
    payload = mentor_client.get(
        f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A
    ).json()
    assert len([item for item in payload["items"] if item["role"] == "user"]) == 1


def test_retry_reuses_user_message(mentor_client: TestClient) -> None:
    project_id = _create_project(mentor_client)
    _save_credential(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    _stream(
        mentor_client,
        "POST",
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": "触发失败"},
        headers=HEADERS_A,
    )
    payload = mentor_client.get(
        f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A
    ).json()
    failed = next(item for item in payload["items"] if item["status"] == "failed")
    _stream(
        mentor_client,
        "POST",
        f"/api/mentor/sessions/{session_id}/messages/{failed['id']}/retry",
        headers=HEADERS_A,
    )
    after = mentor_client.get(
        f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A
    ).json()
    assert len([item for item in after["items"] if item["role"] == "user"]) == 1
    assert after["items"][-1]["status"] == "complete"


def test_project_exposes_real_mentor_session_ids(mentor_client: TestClient) -> None:
    project_id = _create_project(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    project = mentor_client.get(f"/api/projects/{project_id}", headers=HEADERS_A).json()
    assert project["mentorSessionIds"] == [session_id]
    assert project["relationsAvailability"]["mentorSessionIds"] == "available"


def test_model_catalog_endpoint(mentor_client: TestClient) -> None:
    response = mentor_client.get(
        "/api/mentor/credentials/models?provider=fake_credential", headers=HEADERS_A
    )
    assert response.status_code == 200, response.text
    models = response.json()["models"]
    assert [item["name"] for item in models] == ["fake-model", "fake-legacy"]
    assert models[0]["status"] == "active"
    assert models[1]["status"] == "sunset"
    assert models[1]["deprecatedAt"]
    assert models[0]["contextSize"] == 8192

    unknown = mentor_client.get(
        "/api/mentor/credentials/models?provider=no_such", headers=HEADERS_A
    )
    assert unknown.status_code == 422
    assert unknown.json()["code"] == "invalid_provider"


def test_credential_test_endpoint_does_not_persist_or_echo_secret(
    mentor_client: TestClient,
) -> None:
    response = mentor_client.post(
        "/api/mentor/credentials/test",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret-test-key"},
            "model": "fake-model",
        },
        headers=HEADERS_A,
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["ok"] is True
    assert payload["latencyMs"] >= 0
    assert "secret-test-key" not in response.text
    assert mentor_client.get("/api/mentor/credentials", headers=HEADERS_A).json()["items"] == []

    failed = mentor_client.post(
        "/api/mentor/credentials/test",
        json={
            "credential": {"type": "fake_credential", "api_key": ""},
            "model": "fake-model",
        },
        headers=HEADERS_A,
    )
    assert failed.status_code == 502
    assert failed.json()["code"] == "provider_auth_failed"


def test_missing_credential_blocks_send_without_writing(mentor_client: TestClient) -> None:
    project_id = _create_project(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    response = mentor_client.post(
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": "hi"},
        headers=HEADERS_A,
    )
    assert response.status_code == 409
    assert response.json()["code"] == "mentor_credential_required"
    payload = mentor_client.get(
        f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A
    ).json()
    assert payload["items"] == []


def test_deleted_credential_blocks_new_send(mentor_client: TestClient) -> None:
    project_id = _create_project(mentor_client)
    _save_credential(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    credential_id = mentor_client.get("/api/mentor/credentials", headers=HEADERS_A).json()["items"][
        0
    ]["id"]
    assert (
        mentor_client.delete(
            f"/api/mentor/credentials/{credential_id}", headers=HEADERS_A
        ).status_code
        == 204
    )
    response = mentor_client.post(
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": "hi"},
        headers=HEADERS_A,
    )
    assert response.status_code == 409
    assert response.json()["code"] == "mentor_credential_required"


def _import_note(
    client: TestClient,
    project_id: str | None,
    filename: str,
    text: str,
    headers: dict[str, str] = HEADERS_A,
) -> str:
    params = {"filename": filename}
    if project_id is not None:
        params["projectId"] = project_id
    response = client.post(
        "/api/resources/import",
        params=params,
        content=text.encode("utf-8"),
        headers={**headers, "content-type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def test_session_selection_accepts_only_owned_project_resources(
    mentor_client: TestClient,
) -> None:
    project_id = _create_project(mentor_client)
    other_project = _create_project(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    note_id = _import_note(mentor_client, project_id, "精读笔记.md", "# 标题\n\n正文。")
    elsewhere = _import_note(mentor_client, other_project, "别项目.txt", "别项目")
    foreign = _import_note(mentor_client, None, "别人的.txt", "别人的", HEADERS_B)

    selected = mentor_client.put(
        f"/api/mentor/sessions/{session_id}/resources",
        json={"resourceIds": [note_id]},
        headers=HEADERS_A,
    )
    assert selected.status_code == 200, selected.text
    assert selected.json()["selectedResourceIds"] == [note_id]

    reloaded = mentor_client.get(f"/api/mentor/sessions/{session_id}", headers=HEADERS_A)
    assert reloaded.json()["selectedResourceIds"] == [note_id]

    # Another project's resource and another account's resource are the same 404.
    for hidden_id in (elsewhere, foreign):
        hidden = mentor_client.put(
            f"/api/mentor/sessions/{session_id}/resources",
            json={"resourceIds": [hidden_id]},
            headers=HEADERS_A,
        )
        assert hidden.status_code == 404, hidden.text
        assert hidden.json()["code"] == "not_found"

    unchanged = mentor_client.get(f"/api/mentor/sessions/{session_id}", headers=HEADERS_A)
    assert unchanged.json()["selectedResourceIds"] == [note_id]

    too_many = mentor_client.put(
        f"/api/mentor/sessions/{session_id}/resources",
        json={"resourceIds": [f"resource-{index}" for index in range(21)]},
        headers=HEADERS_A,
    )
    assert too_many.status_code == 422


def test_answer_citations_come_from_the_resource_tool(mentor_client: TestClient) -> None:
    _save_credential(mentor_client)
    project_id = _create_project(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    note_id = _import_note(
        mentor_client,
        project_id,
        "精读笔记.md",
        "张量是多重线性映射。\n\n指标记法用上下标区分协变与逆变。",
    )
    mentor_client.put(
        f"/api/mentor/sessions/{session_id}/resources",
        json={"resourceIds": [note_id]},
        headers=HEADERS_A,
    )

    with mentor_client.stream(
        "POST",
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": "讲讲张量"},
        headers=HEADERS_A,
    ) as response:
        assert response.status_code == 200
        body = "".join(response.iter_text())

    frames = _frames(body)
    tool_end = [data for event, data in frames if event == "tool_end"]
    assert tool_end and tool_end[0]["citations"]
    assert tool_end[0]["citations"][0]["paragraphId"] == "p0"
    assert tool_end[0]["citations"][0]["quote"] == "张量是多重线性映射。"

    messages = mentor_client.get(
        f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A
    ).json()["items"]
    assistant = next(item for item in messages if item["role"] == "assistant")
    assert assistant["status"] == "complete"
    assert assistant["citations"] == [
        {
            "resourceId": note_id,
            "paragraphId": "p0",
            "quote": "张量是多重线性映射。",
            "sourceName": "精读笔记.md",
        },
        {
            "resourceId": note_id,
            "paragraphId": "p1",
            "quote": "指标记法用上下标区分协变与逆变。",
            "sourceName": "精读笔记.md",
        },
    ]
    assert "张量是多重线性映射。" in assistant["content"]

    # The citation expands to exactly the stored paragraph.
    segment = mentor_client.get(
        f"/api/resources/{note_id}/segments/p1",
        params={"projectId": project_id},
        headers=HEADERS_A,
    )
    assert segment.status_code == 200, segment.text
    assert segment.json()["text"] == "指标记法用上下标区分协变与逆变。"
    foreign_read = mentor_client.get(
        f"/api/resources/{note_id}/segments/p0",
        params={"projectId": project_id},
        headers=HEADERS_B,
    )
    assert foreign_read.status_code == 404


def test_unreadable_selection_is_reported_not_invented(mentor_client: TestClient) -> None:
    _save_credential(mentor_client)
    project_id = _create_project(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    response = mentor_client.post(
        "/api/resources/import",
        params={"filename": "扫描件.pdf", "projectId": project_id},
        content=b"%PDF-1.7\n",
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    pdf_id = str(response.json()["id"])
    mentor_client.put(
        f"/api/mentor/sessions/{session_id}/resources",
        json={"resourceIds": [pdf_id]},
        headers=HEADERS_A,
    )

    with mentor_client.stream(
        "POST",
        f"/api/mentor/sessions/{session_id}/messages",
        json={"content": "读一下这份 PDF"},
        headers=HEADERS_A,
    ) as response:
        body = "".join(response.iter_text())

    tool_end = [data for event, data in _frames(body) if event == "tool_end"]
    assert tool_end[0]["status"] == "error"
    assert tool_end[0]["citations"] == []
    messages = mentor_client.get(
        f"/api/mentor/sessions/{session_id}/messages", headers=HEADERS_A
    ).json()["items"]
    assistant = next(item for item in messages if item["role"] == "assistant")
    assert assistant["citations"] == []
    assert "只支持" in assistant["content"] or "原文件" in assistant["content"]
    # The original stays downloadable even when it cannot be read.
    download = mentor_client.get(f"/api/resources/{pdf_id}/file", headers=HEADERS_A)
    assert download.status_code == 200


def test_exercise_draft_is_persisted_without_creating_assessment(
    mentor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Codex 留下草稿测试的复用版：提示词只含选中的资料，生成后不产生评估。"""
    project_id = _create_project(mentor_client)
    _save_credential(mentor_client)
    session_id = _create_session(mentor_client, project_id)
    quote = "植物通过光合作用把光能转化为化学能。"
    resource_id = _import_note(mentor_client, project_id, "植物.txt", quote)
    _import_note(mentor_client, project_id, "无关.txt", "未选中的资料")
    selection = mentor_client.put(
        f"/api/mentor/sessions/{session_id}/resources",
        json={"resourceIds": [resource_id]},
        headers=HEADERS_A,
    )
    assert selection.status_code == 200, selection.text

    async def complete(
        self: FakeMentorRuntime,
        system_prompt: str,
        user_content: str,
        credential_payload: dict[str, Any],
        model_name: str,
        parameters: dict[str, Any] | None = None,
        **kwargs: Any,
    ) -> str:
        del self, parameters, kwargs
        assert "只使用给出的段落" in system_prompt
        assert "只使用给出的段落" not in user_content
        assert "光合作用" in user_content
        assert "未选中的资料" not in user_content
        assert model_name == "fake-model"
        assert credential_payload["type"] == "fake_credential"
        citation = {"resourceId": resource_id, "paragraphId": "p0"}
        return json.dumps(
            {
                "questions": [
                    {
                        "prompt": prompt_text,
                        "options": options,
                        "correctIndex": 0,
                        "explanation": quote,
                        "citations": [citation],
                    }
                    for prompt_text, options in [
                        ("植物利用什么作为能量来源？", ["光能", "声能"]),
                        ("植物把光能转化为什么？", ["化学能", "热能"]),
                    ]
                ]
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr(FakeMentorRuntime, "complete", complete, raising=True)
    created = mentor_client.post(
        f"/api/mentor/sessions/{session_id}/exercise-drafts", headers=HEADERS_A
    )
    assert created.status_code == 201, created.text
    draft = created.json()
    assert draft["status"] == "pending"
    assert draft["assessmentId"] is None
    assert draft["projectId"] == project_id
    assert draft["resourceIds"] == [resource_id]
    assert [question["correctIndex"] for question in draft["questions"]] == [0, 0]
    # 引用原文来自服务端提供的段落，而不是模型自述。
    assert draft["questions"][0]["citations"] == [
        {
            "resourceId": resource_id,
            "paragraphId": "p0",
            "quote": quote,
            "sourceName": "植物.txt",
            "available": True,
        }
    ]

    reloaded = mentor_client.get(f"/api/mentor/exercise-drafts/{draft['id']}", headers=HEADERS_A)
    assert reloaded.status_code == 200, reloaded.text
    assert reloaded.json() == draft

    assessments = mentor_client.get("/api/assessments", headers=HEADERS_A)
    assert assessments.status_code == 200, assessments.text
    assert assessments.json() == []
