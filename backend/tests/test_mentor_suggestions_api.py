"""Mentor suggestion block: intent, scopes, SSE and persistence."""

from __future__ import annotations

import base64
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.domain.mentor_events import MentorEvent, MentorTurnRequest
from app.domain.mentor_suggestions import MentorSuggestionService
from app.mentor.fake_runtime import FakeMentorRuntime

HEADERS_A = {"X-User-ID": "user-a"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
NOTE = "第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。"
TODAY = date.today().isoformat()


class RecordingRuntime(FakeMentorRuntime):
    def __init__(self) -> None:
        super().__init__()
        self.requests: list[MentorTurnRequest] = []
        self.conflicting = False
        self.fail_next = False

    async def stream_turn(self, request: MentorTurnRequest) -> AsyncIterator[MentorEvent]:
        self.requests.append(request)
        if self.fail_next:
            self.fail_next = False
            yield MentorEvent(
                "error",
                {
                    "messageId": request.message_id,
                    "code": "provider_error",
                    "message": "导师暂时无法回答，请稍后重试。",
                    "retryable": True,
                },
            )
            return
        if self.conflicting:
            text = "我已经帮你完成了任务并改到了明天。"
            yield MentorEvent("text_delta", {"messageId": request.message_id, "delta": text})
            yield MentorEvent(
                "message_end", {"messageId": request.message_id, "status": "complete"}
            )
            return
        async for event in super().stream_turn(request):
            yield event


@pytest.fixture
def settings(migrated_database_url: str) -> Settings:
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
def runtime() -> RecordingRuntime:
    return RecordingRuntime()


@pytest.fixture
def client(
    settings: Settings, header_identity_resolver, runtime: RecordingRuntime
) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=runtime,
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
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text


def _project(client: TestClient, name: str = "建议") -> str:
    response = client.post("/api/projects", json={"name": name}, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _task(client: TestClient, project_id: str, title: str, due: str | None = TODAY) -> str:
    response = client.post(
        "/api/tasks",
        json={"projectId": project_id, "title": title, "dueDate": due},
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _import(client: TestClient, project_id: str, name: str = "note.md") -> str:
    response = client.post(
        f"/api/resources/import?filename={name}&projectId={project_id}",
        content=NOTE.encode(),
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


def _select(client: TestClient, session: str, ids: list[str]) -> None:
    response = client.put(
        f"/api/mentor/sessions/{session}/resources",
        json={"resourceIds": ids},
        headers=HEADERS_A,
    )
    assert response.status_code == 200, response.text


def _send(
    client: TestClient,
    session: str,
    content: str,
    scope: str = "project",
    *,
    focus: dict[str, str] | None = None,
    timezone: str | None = None,
) -> str:
    payload: dict[str, Any] = {"content": content, "answerScope": scope}
    if focus:
        payload["focus"] = focus
    if timezone:
        payload["clientTimezone"] = timezone
    with client.stream(
        "POST", f"/api/mentor/sessions/{session}/messages", json=payload, headers=HEADERS_A
    ) as response:
        assert response.status_code == 200, response.text
        return "".join(response.iter_text())


def _messages(client: TestClient, session: str) -> list[dict[str, Any]]:
    response = client.get(f"/api/mentor/sessions/{session}/messages", headers=HEADERS_A)
    assert response.status_code == 200, response.text
    items: list[dict[str, Any]] = response.json()["items"]
    return items


def _assistant(client: TestClient, session: str) -> dict[str, Any]:
    return [item for item in _messages(client, session) if item["role"] == "assistant"][-1]


def _codes(block: dict[str, Any] | None) -> list[str]:
    return [item["code"] for item in (block or {}).get("items", [])]


def test_pure_project_suggestion_works_without_resources_and_persists(
    client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    project_id = _project(client)
    _task(client, project_id, "今天复习特征值")
    session = _session(client, project_id)
    before_calls = len(runtime.requests)

    body = _send(client, session, "今天做什么", "project", timezone="Asia/Shanghai")

    assert "event: message_start" in body
    assert "event: suggestions" in body
    assert body.index("event: message_start") < body.index("event: suggestions")
    assert body.index("event: suggestions") < body.index("event: text_delta")
    assert body.index("event: text_delta") < body.index("event: message_end")
    assert "我已根据项目当前记录整理了下一步建议" in body
    assert len(runtime.requests) == before_calls
    assistant = _assistant(client, session)
    assert "今天复习特征值" not in assistant["content"]
    assert "任务截止日期" not in assistant["content"]
    assert _codes(assistant["suggestions"]) == ["task_due"]
    assert assistant["suggestions"]["status"] == "ok"
    assert assistant["suggestions"]["dateBasis"] == "client"
    assert assistant["suggestions"]["items"][0]["reason"].startswith("任务截止日期")


def test_suggestion_read_failure_keeps_client_date_context(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _credential(client)
    project_id = _project(client)
    _task(client, project_id, "今天复习特征值")
    session = _session(client, project_id)

    async def _fail(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("suggestion read failed")

    monkeypatch.setattr(MentorSuggestionService, "suggest", _fail)

    expected_as_of = datetime.now(UTC).astimezone(ZoneInfo("Asia/Shanghai")).date().isoformat()
    _send(client, session, "今天做什么", "project", timezone="Asia/Shanghai")
    assistant = _assistant(client, session)
    block = assistant["suggestions"]
    assert block["status"] == "failed"
    assert block["dateBasis"] == "client"
    assert block["asOf"] == expected_as_of
    assert block["items"] == []
    assert "这次没能读取项目记录" in assistant["content"]
    assert "建议读取失败" not in assistant["content"]


def test_ordinary_no_evidence_keeps_existing_behavior(
    client: TestClient,
) -> None:
    _credential(client)
    project_id = _project(client)
    session = _session(client, project_id)

    body = _send(client, session, "解释一下特征值", "project")

    assert "event: suggestions" not in body
    assistant = _assistant(client, session)
    assert assistant["suggestions"] is None
    assert "没有找到" in assistant["content"] or "资料" in assistant["content"]


def test_selected_empty_allows_only_pure_suggestion(
    client: TestClient,
) -> None:
    _credential(client)
    project_id = _project(client)
    _task(client, project_id, "今天复习")
    session = _session(client, project_id)

    body = _send(client, session, "今天做什么", "selected")
    assert "event: suggestions" in body
    assert _codes(_assistant(client, session)["suggestions"]) == ["task_due"]

    ordinary = client.post(
        f"/api/mentor/sessions/{session}/messages",
        json={"content": "解释一下特征值", "answerScope": "selected"},
        headers=HEADERS_A,
    )
    assert ordinary.status_code == 422
    assert ordinary.json()["code"] == "mentor_scope_empty"


def test_focus_never_gets_project_suggestions(client: TestClient) -> None:
    _credential(client)
    project_id = _project(client)
    _task(client, project_id, "今天复习")
    resource_id = _import(client, project_id)
    session = _session(client, project_id)
    _select(client, session, [resource_id])

    body = _send(
        client,
        session,
        "接下来学什么",
        "selected",
        focus={"resourceId": resource_id, "paragraphId": "p0"},
    )
    assert "event: suggestions" not in body
    assert _assistant(client, session)["suggestions"] is None


def test_composite_no_evidence_keeps_gap_and_block(client: TestClient) -> None:
    _credential(client)
    project_id = _project(client)
    _task(client, project_id, "今天复习")
    session = _session(client, project_id)

    body = _send(client, session, "解释特征值，然后告诉我今天做什么", "project")
    assert "event: suggestions" in body
    assistant = _assistant(client, session)
    assert _codes(assistant["suggestions"]) == ["task_due"]
    assert "资料" in assistant["content"] or "没有找到" in assistant["content"]


def test_conflicting_model_text_does_not_change_block(
    client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    project_id = _project(client)
    _task(client, project_id, "今天复习")
    _import(client, project_id)
    session = _session(client, project_id)
    runtime.conflicting = True

    _send(client, session, "解释特征值，然后告诉我接下来学什么", "project")
    assistant = _assistant(client, session)
    assert "我已经帮你完成" in assistant["content"]
    assert _codes(assistant["suggestions"]) == ["task_due"]
    assert all(item["code"] != "fabricated" for item in assistant["suggestions"]["items"])


def test_timezone_errors_and_retry_body_compatibility(
    client: TestClient,
) -> None:
    _credential(client)
    project_id = _project(client)
    _task(client, project_id, "今天复习")
    _import(client, project_id)
    session = _session(client, project_id)

    invalid = client.post(
        f"/api/mentor/sessions/{session}/messages",
        json={"content": "今天做什么", "answerScope": "project", "clientTimezone": "Mars/Olympus"},
        headers=HEADERS_A,
    )
    assert invalid.status_code == 422

    runtime = client.app.state.mentor_service._runtime  # type: ignore[attr-defined]
    runtime.fail_next = True
    _send(client, session, "特征值可以小于零吗？", "project")
    failed = _assistant(client, session)
    assert failed["status"] == "failed"
    response = client.post(
        f"/api/mentor/sessions/{session}/messages/{failed['id']}/retry",
        headers=HEADERS_A,
    )
    assert response.status_code == 200
    response.close()


def test_retry_creates_a_new_block_for_the_new_assistant_message(
    client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    project_id = _project(client)
    _task(client, project_id, "今天复习")
    _import(client, project_id)
    session = _session(client, project_id)
    runtime.fail_next = True

    _send(client, session, "解释特征值，然后告诉我接下来学什么", "project")
    failed = _assistant(client, session)
    assert failed["status"] == "failed"
    first_block = failed["suggestions"]
    assert _codes(first_block) == ["task_due"]

    with client.stream(
        "POST",
        f"/api/mentor/sessions/{session}/messages/{failed['id']}/retry",
        headers=HEADERS_A,
    ) as response:
        assert response.status_code == 200
        "".join(response.iter_text())
    assistant = _assistant(client, session)
    assert assistant["id"] != failed["id"]
    assert _codes(assistant["suggestions"]) == ["task_due"]
    assert assistant["suggestions"]["asOf"] == first_block["asOf"]
