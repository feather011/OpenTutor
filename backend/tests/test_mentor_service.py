"""Mentor service lifecycle, recovery, history replay and cancellation."""

from __future__ import annotations

import asyncio
import base64
from datetime import timedelta
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.errors import ApiError
from app.core.secret_box import SecretBox
from app.core.time import utc_now
from app.db.session import Database, create_database
from app.domain.mentor import MentorRunRegistry, MentorService
from app.domain.mentor_credentials import MentorCredentialService
from app.domain.mentor_events import MentorEvent, MentorTurnRequest
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourcePatch, ResourceService
from app.domain.tasks import TaskDraft, TaskService
from app.mentor.fake_runtime import FakeMentorRuntime
from app.models.assessment import AssessmentRow
from app.models.mentor import MentorExerciseDraftRow, MentorMessageRow

KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
USER = "user-a"


class RecordingRuntime(FakeMentorRuntime):
    def __init__(self) -> None:
        self.requests: list[MentorTurnRequest] = []
        self.fail_next = False

    async def stream_turn(self, request: MentorTurnRequest):  # type: ignore[no-untyped-def]
        self.requests.append(request)
        if self.fail_next:
            self.fail_next = False
            yield MentorEvent(
                "error",
                {
                    "messageId": request.message_id,
                    "code": "provider_error",
                    "message": "失败",
                    "retryable": True,
                },
            )
            return
        async for event in super().stream_turn(request):
            yield event


class SlowRuntime(FakeMentorRuntime):
    async def stream_turn(self, request: MentorTurnRequest):  # type: ignore[no-untyped-def]
        yield MentorEvent(
            "text_delta",
            {"messageId": request.message_id, "delta": "已经生成的部分"},
        )
        await asyncio.sleep(30)
        yield MentorEvent(
            "message_end",
            {"messageId": request.message_id, "status": "complete"},
        )


def _settings(database_url: str) -> Settings:
    return Settings(
        _env_file=None,
        database_url=database_url,
        mentor_enabled=True,
        mentor_credential_key=KEY,
    )


async def _service(
    database_url: str, runtime: FakeMentorRuntime
) -> tuple[Database, MentorService, MentorCredentialService]:
    database = create_database(database_url)
    settings = _settings(database_url)
    credentials = MentorCredentialService(
        database.session_factory,
        SecretBox.from_base64(KEY),
        validator=runtime.validate_credential,
    )
    service = MentorService(
        database.session_factory,
        settings,
        runtime,
        credentials,
        MentorRunRegistry(),
    )
    await credentials.create(
        USER,
        {"type": "fake_credential", "api_key": "secret"},
        "fake-model",
    )
    return database, service, credentials


async def _project(session_factory: async_sessionmaker[AsyncSession]) -> str:
    async with session_factory() as session:
        project = await ProjectService(session).create_project(
            USER, ProjectDraft(name="导师测试项目")
        )
        return project.id


async def _drain(service: MentorService, handle) -> list[str]:  # type: ignore[no-untyped-def]
    frames = []
    async for frame in service.stream_run(handle):
        frames.append(frame)
    if handle.task is not None:
        await handle.task
    return frames


async def test_turn_streams_and_records_tool_call(migrated_database_url: str) -> None:
    database, service, _ = await _service(migrated_database_url, FakeMentorRuntime())
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        async with database.session_factory() as db:
            await TaskService(db).create(USER, TaskDraft(project_id=project_id, title="完成习题"))
        handle = await service.start_message(USER, session.id, "我有哪些任务？")
        frames = await _drain(service, handle)
        assert any("event: text_delta" in frame for frame in frames)
        messages, _, _, _ = await service.list_messages(USER, session.id)
        assistant = messages[-1]
        assert assistant.status == "complete"
        assert assistant.tool_calls
        assert assistant.tool_calls[0]["name"] == "list_tasks"
        assert "完成习题" in assistant.content
    finally:
        await database.dispose()


async def test_cancel_persists_partial_and_releases_run(migrated_database_url: str) -> None:
    database, service, _ = await _service(migrated_database_url, SlowRuntime())
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        handle = await service.start_message(USER, session.id, "慢慢说")
        await asyncio.sleep(0.05)
        await service.interrupt_handle(handle)
        messages, _, _, running = await service.list_messages(USER, session.id)
        assistant = messages[-1]
        assert assistant.status == "interrupted"
        assert "已经生成的部分" in assistant.content
        assert running is False
        assert session.id not in service._registry.runs
    finally:
        await database.dispose()


async def test_concurrent_send_writes_no_second_user_message(
    migrated_database_url: str,
) -> None:
    database, service, _ = await _service(migrated_database_url, SlowRuntime())
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        handle = await service.start_message(USER, session.id, "第一条")
        await asyncio.sleep(0.02)
        with pytest.raises(ApiError) as conflict:
            await service.start_message(USER, session.id, "第二条")
        assert conflict.value.code == "mentor_run_conflict"
        await service.interrupt_handle(handle)
        messages, _, _, _ = await service.list_messages(USER, session.id)
        assert [message.content for message in messages].count("第二条") == 0
    finally:
        await database.dispose()


async def test_stale_recovery_only_touches_old_heartbeat(
    migrated_database_url: str,
) -> None:
    database, service, _ = await _service(migrated_database_url, FakeMentorRuntime())
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        now = utc_now()
        async with database.session_factory() as db:
            stale = MentorMessageRow(
                id="stale-message",
                session_id=session.id,
                user_id=USER,
                role="assistant",
                content="旧的部分",
                status="streaming",
                heartbeat_at=now - timedelta(seconds=120),
                created_at=now,
            )
            fresh = MentorMessageRow(
                id="fresh-message",
                session_id=session.id,
                user_id=USER,
                role="assistant",
                content="仍然活着",
                status="streaming",
                heartbeat_at=now,
                created_at=now,
            )
            db.add_all([stale, fresh])
            await db.commit()
        assert await service.recover_stale_runs() == 1
        assert await service.recover_stale_runs() == 0
        async with database.session_factory() as db:
            stale_row = await db.get(MentorMessageRow, "stale-message")
            fresh_row = await db.get(MentorMessageRow, "fresh-message")
        assert stale_row is not None and stale_row.status == "interrupted"
        assert stale_row.error_code == "run_stale"
        assert fresh_row is not None and fresh_row.status == "streaming"
    finally:
        await database.dispose()


async def test_history_replay_excludes_failed_turn_and_retry_injects_user_once(
    migrated_database_url: str,
) -> None:
    runtime = RecordingRuntime()
    database, service, _ = await _service(migrated_database_url, runtime)
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        handle = await service.start_message(USER, session.id, "第一问")
        await _drain(service, handle)
        runtime.fail_next = True
        failed = await service.start_message(USER, session.id, "第二问")
        await _drain(service, failed)
        messages, _, _, _ = await service.list_messages(USER, session.id)
        failed_message = next(message for message in messages if message.status == "failed")
        retry = await service.retry_message(USER, session.id, failed_message.id)
        frames = await _drain(service, retry)
        assert any("event: text_delta" in frame for frame in frames)
        last_request = runtime.requests[-1]
        assert last_request.user_content == "第二问"
        assert all("第二问" not in content for _, content in last_request.history)
        messages, _, _, _ = await service.list_messages(USER, session.id)
        assert len([message for message in messages if message.role == "user"]) == 2
    finally:
        await database.dispose()


async def test_project_deletion_cancels_active_run(migrated_database_url: str) -> None:
    database, service, _ = await _service(migrated_database_url, SlowRuntime())
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        handle = await service.start_message(USER, session.id, "先别停")
        await asyncio.sleep(0.05)
        await service.begin_project_deletion(USER, project_id)
        await service.finish_project_deletion(project_id)
        assert handle.task is not None and handle.task.done()
        messages, _, _, _ = await service.list_messages(USER, session.id)
        assert messages[-1].status == "interrupted"
    finally:
        await database.dispose()


async def test_recovery_does_not_touch_live_run(migrated_database_url: str) -> None:
    database, service, _ = await _service(migrated_database_url, SlowRuntime())
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        handle = await service.start_message(USER, session.id, "慢速运行")
        await asyncio.sleep(0.05)
        assert await service.recover_stale_runs() == 0
        messages, _, _, running = await service.list_messages(USER, session.id)
        assert running is True
        assert messages[-1].status == "streaming"
        await service.interrupt_handle(handle)
    finally:
        await database.dispose()


async def test_selection_reaches_the_runtime_and_is_recorded(
    migrated_database_url: str,
) -> None:
    runtime = RecordingRuntime()
    database, service, _ = await _service(migrated_database_url, runtime)
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        async with database.session_factory() as db:
            resource = await ResourceService(db).import_file(
                USER,
                filename="精读.md",
                content="张量是多重线性映射。\n\n指标记法区分协变与逆变。".encode(),
                project_id=project_id,
            )
        updated = await service.set_resources(USER, session.id, [resource.id])
        assert updated.selected_resource_ids == (resource.id,)

        handle = await service.start_message(USER, session.id, "讲讲张量")
        await _drain(service, handle)

        assert runtime.requests[-1].selected_resource_ids == (resource.id,)
        messages, _, _, _ = await service.list_messages(USER, session.id)
        assistant = messages[-1]
        assert assistant.status == "complete"
        assert [citation["paragraphId"] for citation in assistant.citations] == ["p0", "p1"]
        assert assistant.citations[0]["resourceId"] == resource.id
        assert assistant.citations[0]["sourceName"] == "精读.md"
    finally:
        await database.dispose()


def test_only_tool_returned_citations_are_recorded() -> None:
    """模型编造的来源、重复段和缺字段的条目都不会成为"已验证来源"。"""
    from app.domain.mentor import MentorRunHandle

    handle = MentorRunHandle(
        session_id="s",
        project_id="p",
        user_id="u",
        assistant_id="a",
        user_message_id="m",
    )
    MentorService._record_citations(
        handle,
        [
            {"resourceId": "r1", "paragraphId": "p0", "quote": "原文", "sourceName": "笔记.md"},
            {"resourceId": "r1", "paragraphId": "p0", "quote": "原文", "sourceName": "笔记.md"},
            {"resourceId": "r1", "paragraphId": "p1", "quote": "第二段"},
            {"paragraphId": "p2", "quote": "没有资料"},
            {"resourceId": "r2", "quote": "没有段落"},
            {"resourceId": "r2", "paragraphId": "p3", "quote": ""},
            "不是对象",
        ],
    )
    assert [(item["resourceId"], item["paragraphId"]) for item in handle.citations] == [
        ("r1", "p0"),
        ("r1", "p1"),
    ]
    assert handle.citations[1]["sourceName"] == ""

    # A non-list payload (no tool citations at all) changes nothing.
    MentorService._record_citations(handle, None)
    MentorService._record_citations(handle, "invented")
    assert len(handle.citations) == 2


class QuietCitationRuntime(FakeMentorRuntime):
    """Calls the resource tool but never puts citations in its own events.

    The adapter's tool-result text may be truncated for display; verified
    citations must not depend on that text at all.
    """

    async def stream_turn(self, request: MentorTurnRequest):  # type: ignore[no-untyped-def]
        tool = next(item for item in request.tools if item.__name__ == "read_resource_excerpt")
        yield MentorEvent(
            "tool_start",
            {
                "messageId": request.message_id,
                "toolCallId": "call-1",
                "name": "read_resource_excerpt",
                "inputSummary": "paragraphCount=9",
            },
        )
        await tool(resourceId=request.selected_resource_ids[0], startParagraph=0, paragraphCount=9)
        yield MentorEvent(
            "tool_end",
            {
                "messageId": request.message_id,
                "toolCallId": "call-1",
                "name": "read_resource_excerpt",
                "status": "success",
                "resultSummary": '{"citations": [{"resourc',  # 摘要被截断也不影响引用
                "durationMs": 1,
            },
        )
        yield MentorEvent("text_delta", {"messageId": request.message_id, "delta": "根据原文…"})
        yield MentorEvent("message_end", {"messageId": request.message_id, "status": "complete"})


async def test_citations_survive_regardless_of_tool_result_text(
    migrated_database_url: str,
) -> None:
    database, service, _ = await _service(migrated_database_url, QuietCitationRuntime())
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        async with database.session_factory() as db:
            resource = await ResourceService(db).import_file(
                USER,
                filename="九段.md",
                content="\n\n".join(f"第 {index} 段原文" for index in range(9)).encode(),
                project_id=project_id,
            )
        await service.set_resources(USER, session.id, [resource.id])

        handle = await service.start_message(USER, session.id, "讲讲这些段落")
        frames = await _drain(service, handle)

        tool_frames = [frame for frame in frames if frame.startswith("event: tool_end")]
        assert len(tool_frames) == 1
        assert '"paragraphId":"p8"' in tool_frames[0]

        messages, _, _, _ = await service.list_messages(USER, session.id)
        assistant = messages[-1]
        assert len(assistant.citations) == 9
        assert assistant.citations[-1]["paragraphId"] == "p8"
        assert assistant.citations[0]["quote"] == "第 0 段原文"
    finally:
        await database.dispose()


class PausingExerciseRuntime(FakeMentorRuntime):
    """Holds the one-shot completion open so a test can change project links."""

    def __init__(self) -> None:
        super().__init__()
        self.started = asyncio.Event()
        self.release = asyncio.Event()

    async def complete(  # type: ignore[override]
        self,
        system_prompt: str,
        user_content: str,
        credential_payload: dict[str, Any],
        model_name: str,
        parameters: dict[str, Any] | None = None,
        **kwargs: Any,
    ) -> str:
        self.started.set()
        await self.release.wait()
        return await super().complete(
            system_prompt,
            user_content,
            credential_payload,
            model_name,
            parameters,
            **kwargs,
        )


async def test_sources_detached_during_generation_block_the_draft(
    migrated_database_url: str,
) -> None:
    """生成中途移出唯一来源：返回可操作错误，草稿与评估都不新增。"""
    runtime = PausingExerciseRuntime()
    database, service, _ = await _service(migrated_database_url, runtime)
    try:
        project_id = await _project(database.session_factory)
        session = await service.create_session(USER, project_id)
        async with database.session_factory() as db:
            resource = await ResourceService(db).import_file(
                USER,
                filename="唯一来源.md",
                content="第一段原文。\n\n第二段原文。".encode(),
                project_id=project_id,
            )
        await service.set_resources(USER, session.id, [resource.id])

        task = asyncio.create_task(service.generate_exercise_draft(USER, session.id))
        await asyncio.wait_for(runtime.started.wait(), timeout=5)
        # The learner detaches the only source while the model is answering.
        async with database.session_factory() as db:
            await ResourceService(db).update(USER, resource.id, ResourcePatch(project_ids=()))
        runtime.release.set()

        with pytest.raises(ApiError) as error:
            await asyncio.wait_for(task, timeout=5)
        assert error.value.code == "exercise_sources_unavailable"
        assert error.value.status_code == 409
        assert error.value.details == {"resourceIds": [resource.id]}

        async with database.session_factory() as db:
            drafts = await db.scalar(select(func.count()).select_from(MentorExerciseDraftRow))
            assessments = await db.scalar(select(func.count()).select_from(AssessmentRow))
        assert drafts == 0
        assert assessments == 0
    finally:
        await database.dispose()
