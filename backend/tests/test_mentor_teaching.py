"""Per-turn teaching approach: send, persistence, retry and fixed-text branches."""

from __future__ import annotations

import asyncio
import base64
import json
from collections.abc import AsyncIterator, Iterator
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.core.app import create_app
from app.core.config import Settings
from app.db.session import create_database
from app.domain.mentor_events import MentorEvent, MentorTurnRequest
from app.mentor.fake_runtime import FakeMentorRuntime
from app.models.mentor import MentorMessageRow

HEADERS_A = {"X-User-ID": "user-a"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
NOTE = "第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例，可以为负数。"


class RecordingRuntime(FakeMentorRuntime):
    def __init__(self) -> None:
        super().__init__()
        self.requests: list[MentorTurnRequest] = []

    async def stream_turn(self, request: MentorTurnRequest) -> AsyncIterator[MentorEvent]:
        self.requests.append(request)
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
            "credential": {"type": "fake_credential", "api_key": "secret-key"},
            "model": "fake-model",
            "parameters": {},
        },
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text


def _project(client: TestClient) -> str:
    response = client.post("/api/projects", json={"name": "教学方式"}, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _session(client: TestClient, project_id: str) -> str:
    response = client.post(
        "/api/mentor/sessions", json={"projectId": project_id}, headers=HEADERS_A
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _import(client: TestClient, project_id: str, name: str, text: str) -> str:
    response = client.post(
        "/api/resources/import",
        params={"filename": name, "projectId": project_id},
        content=text.encode("utf-8"),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _send(
    client: TestClient,
    session: str,
    content: str,
    *,
    scope: str = "general",
    approach: str | None = None,
    client_message_id: str | None = None,
) -> str:
    payload: dict[str, Any] = {"content": content, "answerScope": scope}
    if approach is not None:
        payload["teachingApproach"] = approach
    if client_message_id is not None:
        payload["clientMessageId"] = client_message_id
    with client.stream(
        "POST",
        f"/api/mentor/sessions/{session}/messages",
        json=payload,
        headers=HEADERS_A,
    ) as response:
        assert response.status_code == 200, response.text
        return "".join(response.iter_text())


def _retry(client: TestClient, session: str, message_id: str) -> str:
    with client.stream(
        "POST",
        f"/api/mentor/sessions/{session}/messages/{message_id}/retry",
        headers=HEADERS_A,
    ) as response:
        assert response.status_code == 200, response.text
        return "".join(response.iter_text())


def _frames(body: str) -> list[tuple[str, dict[str, Any]]]:
    frames: list[tuple[str, dict[str, Any]]] = []
    event = ""
    for line in body.splitlines():
        if line.startswith("event: "):
            event = line[7:]
        elif line.startswith("data: "):
            frames.append((event, json.loads(line[6:])))
    return frames


def _messages(client: TestClient, session: str) -> list[dict[str, Any]]:
    response = client.get(f"/api/mentor/sessions/{session}/messages", headers=HEADERS_A)
    assert response.status_code == 200, response.text
    return list(response.json()["items"])


def _user(messages: list[dict[str, Any]]) -> dict[str, Any]:
    return [message for message in messages if message["role"] == "user"][-1]


def _assistant(messages: list[dict[str, Any]]) -> dict[str, Any]:
    return [message for message in messages if message["role"] == "assistant"][-1]


def _clear_teaching_mode(url: str, message_id: str) -> None:
    async def run() -> None:
        database = create_database(url)
        try:
            async with database.session_factory() as session:
                await session.execute(
                    update(MentorMessageRow)
                    .where(MentorMessageRow.id == message_id)
                    .values(teaching_mode=None)
                )
                await session.commit()
        finally:
            await database.dispose()

    asyncio.run(run())


def test_default_approach_is_auto_and_reported(settings: Settings, client: TestClient) -> None:
    _credential(client)
    session = _session(client, _project(client))

    body = _send(client, session, "你好")

    start = next(data for event, data in _frames(body) if event == "message_start")
    assert start["teachingApproach"] == "auto"
    assert _user(_messages(client, session))["teachingApproach"] == "auto"


def test_explicit_approach_reaches_the_runtime(
    client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    project = _project(client)
    _import(client, project, "note.md", NOTE)
    session = _session(client, project)

    body = _send(client, session, "特征值可以为负数吗？", scope="project", approach="hint")

    start = next(data for event, data in _frames(body) if event == "message_start")
    assert start["teachingApproach"] == "hint"
    assert _user(_messages(client, session))["teachingApproach"] == "hint"
    request = runtime.requests[-1]
    assert request.teaching_mode == "hint"
    assert "本轮教学方式：先给提示" in request.system_prompt


def test_invalid_approach_is_rejected_without_a_message(client: TestClient) -> None:
    _credential(client)
    session = _session(client, _project(client))

    response = client.post(
        f"/api/mentor/sessions/{session}/messages",
        json={"content": "你好", "teachingApproach": "socratic"},
        headers=HEADERS_A,
    )

    assert response.status_code == 422
    assert _messages(client, session) == []


def test_duplicate_client_message_keeps_the_original_approach(client: TestClient) -> None:
    _credential(client)
    session = _session(client, _project(client))

    _send(client, session, "你好", approach="hint", client_message_id="dup-1")
    duplicate = client.post(
        f"/api/mentor/sessions/{session}/messages",
        json={"content": "你好", "teachingApproach": "guided", "clientMessageId": "dup-1"},
        headers=HEADERS_A,
    )

    assert duplicate.status_code == 409
    assert _user(_messages(client, session))["teachingApproach"] == "hint"


def test_retry_reuses_the_recorded_approach(client: TestClient, runtime: RecordingRuntime) -> None:
    _credential(client)
    session = _session(client, _project(client))

    _send(client, session, "触发失败", approach="hint")
    messages = _messages(client, session)
    failed = _assistant(messages)
    assert failed["status"] == "failed"

    body = _retry(client, session, failed["id"])

    start = next(data for event, data in _frames(body) if event == "message_start")
    assert start["teachingApproach"] == "hint"
    assert runtime.requests[-1].teaching_mode == "hint"
    assert "本轮教学方式：先给提示" in runtime.requests[-1].system_prompt
    assert len([item for item in _messages(client, session) if item["role"] == "user"]) == 1


def test_legacy_retry_reports_no_request(
    settings: Settings, client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    session = _session(client, _project(client))

    _send(client, session, "触发失败", approach="hint")
    failed = _assistant(_messages(client, session))
    _clear_teaching_mode(settings.database_url, _user(_messages(client, session))["id"])

    body = _retry(client, session, failed["id"])

    start = next(data for event, data in _frames(body) if event == "message_start")
    assert "teachingApproach" in start
    assert start["teachingApproach"] is None
    assert runtime.requests[-1].teaching_mode is None
    assert "本轮教学方式" not in runtime.requests[-1].system_prompt
    assert _user(_messages(client, session))["teachingApproach"] is None


def test_project_scope_without_evidence_keeps_fixed_text(
    client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    session = _session(client, _project(client))
    before = len(runtime.requests)

    body = _send(client, session, "特征值可以为负数吗？", scope="project", approach="hint")

    assert "当前范围内没有可阅读的资料" in body
    assert len(runtime.requests) == before
    assert _user(_messages(client, session))["teachingApproach"] == "hint"


def test_suggestion_only_keeps_fixed_text(client: TestClient, runtime: RecordingRuntime) -> None:
    _credential(client)
    session = _session(client, _project(client))
    before = len(runtime.requests)

    body = _send(client, session, "接下来学什么", scope="project", approach="guided")

    assert "我已根据项目当前记录整理了下一步建议" in body
    assert len(runtime.requests) == before
    assert _user(_messages(client, session))["teachingApproach"] == "guided"


def test_composite_without_evidence_keeps_fixed_text_and_block(
    client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    session = _session(client, _project(client))
    before = len(runtime.requests)

    body = _send(client, session, "接下来学什么，解释一下特征值", scope="project", approach="hint")

    assert "当前范围内没有可阅读的资料" in body
    assert len(runtime.requests) == before
    assistant = _assistant(_messages(client, session))
    assert assistant["suggestions"] is not None


def test_general_suggestion_question_calls_the_model_with_the_approach(
    client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    session = _session(client, _project(client))

    _send(client, session, "接下来学什么", scope="general", approach="guided")

    request = runtime.requests[-1]
    assert request.teaching_mode == "guided"
    assert "本轮教学方式：引导思考" in request.system_prompt


def test_retry_meeting_a_fixed_branch_keeps_the_approach(
    client: TestClient, runtime: RecordingRuntime
) -> None:
    _credential(client)
    project = _project(client)
    resource = _import(client, project, "note.md", NOTE)
    session = _session(client, project)

    _send(client, session, "触发失败 特征值", scope="project", approach="guided")
    failed = _assistant(_messages(client, session))
    assert failed["status"] == "failed"
    assert len(runtime.requests) == 1

    deleted = client.delete(f"/api/resources/{resource}", headers=HEADERS_A)
    assert deleted.status_code == 204, deleted.text

    body = _retry(client, session, failed["id"])

    assert "当前范围内没有可阅读的资料" in body
    assert len(runtime.requests) == 1
    assert _user(_messages(client, session))["teachingApproach"] == "guided"
