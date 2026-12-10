"""Chapter generation, preview state machine, editing and source revalidation."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import uuid4

import pytest
from sqlalchemy import select, update

from app.core.errors import ApiError, Conflict, ResourceNotFound
from app.db.session import create_database
from app.domain.learning_book_chapters import ChapterPreviewService
from app.domain.learning_book_outline import LearningBookOutlineService
from app.domain.mentor_credentials import CredentialPayload
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourcePatch, ResourceService
from app.models.learning_book import (
    LearningBookChapterPreviewRow,
    LearningBookChapterRow,
    LearningBookGenerationRunRow,
    LearningBookRow,
)

TEXT = "\n\n".join(
    [
        "第 1 段：判别式 Δ = b² − 4ac。",
        "第 2 段：Δ < 0 时没有实数根。",
        "第 3 段：当 a = 0 时不能使用判别式。",
    ]
)


class ScriptedRuntime:
    def __init__(self, output: str) -> None:
        self.output = output
        self.calls = 0

    def validate_credential(self, credential: dict[str, object]) -> None:
        del credential

    async def complete(self, *args: object, **kwargs: object) -> str:
        del args, kwargs
        self.calls += 1
        return self.output


class FailingRuntime(ScriptedRuntime):
    async def complete(self, *args: object, **kwargs: object) -> str:
        del args, kwargs
        self.calls += 1
        raise ApiError("模型调用超时", code="provider_timeout", status_code=504)


class UnlinkingRuntime(ScriptedRuntime):
    """Unlinks the selected resource while the model call is in flight."""

    def __init__(self, output: str, database, resource_id: str, project_id: str) -> None:
        super().__init__(output)
        self.database = database
        self.resource_id = resource_id
        self.project_id = project_id

    async def complete(self, *args: object, **kwargs: object) -> str:
        output = await super().complete(*args, **kwargs)
        async with self.database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", self.resource_id, ResourcePatch(project_ids=())
            )
        return output


class StalingRuntime(ScriptedRuntime):
    """Marks the active run stale while the model call is in flight."""

    def __init__(self, output: str, database, chapter_id: str) -> None:
        super().__init__(output)
        self.database = database
        self.chapter_id = chapter_id

    async def complete(self, *args: object, **kwargs: object) -> str:
        output = await super().complete(*args, **kwargs)
        async with self.database.session_factory() as session:
            await session.execute(
                update(LearningBookGenerationRunRow)
                .where(
                    LearningBookGenerationRunRow.chapter_id == self.chapter_id,
                    LearningBookGenerationRunRow.status == "running",
                )
                .values(status="stale", active_chapter_id=None)
            )
            await session.commit()
        return output


class FakeCredentials:
    async def load(self, user_id: str) -> CredentialPayload:
        del user_id
        return CredentialPayload(
            credential={"type": "fake", "api_key": "fake"},
            provider="fake",
            model="fake-model",
            parameters={},
        )


def _service(database, runtime: ScriptedRuntime) -> ChapterPreviewService:
    return ChapterPreviewService(database.session_factory, runtime, FakeCredentials())


def _chapter_output(resource_id: str, content: str = "生成正文") -> str:
    return json.dumps(
        {
            "status": "ok",
            "content": content,
            "citations": [{"resourceId": resource_id, "paragraphId": "p0"}],
        },
        ensure_ascii=False,
    )


async def _project(database, name: str = "项目 A") -> str:
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project("user-a", ProjectDraft(name=name))
    return project.id


async def _resource(database, project_id: str) -> str:
    async with database.session_factory() as session:
        resource = await ResourceService(session).import_file(
            "user-a",
            filename="a.md",
            content=TEXT.encode("utf-8"),
            project_id=project_id,
        )
    return resource.id


async def _book_with_chapters(
    database,
    project_id: str,
    resource_id: str,
    titles: list[str],
    *,
    status: str = "confirmed",
) -> tuple[str, list[str]]:
    now = datetime.now(UTC)
    book_id = str(uuid4())
    chapter_ids = [str(uuid4()) for _ in titles]
    async with database.session_factory() as session:
        session.add(
            LearningBookRow(
                id=book_id,
                user_id="user-a",
                project_id=project_id,
                goal="理解一元二次方程",
                status=status,
                outline_stale=False,
                selected_resource_ids=[resource_id],
                outline_version=2,
                generation_epoch=0,
                created_at=now,
                updated_at=now,
            )
        )
        for position, (chapter_id, title) in enumerate(zip(chapter_ids, titles, strict=True)):
            session.add(
                LearningBookChapterRow(
                    id=chapter_id,
                    book_id=book_id,
                    position=position,
                    title=title,
                    content="",
                    citations=[],
                    status="outline",
                    version=1,
                    created_at=now,
                    updated_at=now,
                )
            )
        await session.commit()
    return book_id, chapter_ids


async def _chapter(database, chapter_id: str) -> LearningBookChapterRow:
    async with database.session_factory() as session:
        row = await session.scalar(
            select(LearningBookChapterRow).where(LearningBookChapterRow.id == chapter_id)
        )
    assert row is not None
    return cast(LearningBookChapterRow, row)


async def _preview(database, preview_id: str) -> LearningBookChapterPreviewRow:
    async with database.session_factory() as session:
        row = await session.scalar(
            select(LearningBookChapterPreviewRow).where(
                LearningBookChapterPreviewRow.id == preview_id
            )
        )
    assert row is not None
    return cast(LearningBookChapterPreviewRow, row)


async def _setup(database, runtime: ScriptedRuntime):
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id, chapter_ids = await _book_with_chapters(database, project_id, resource_id, ["判别式"])
    return project_id, resource_id, book_id, chapter_ids[0]


@pytest.mark.asyncio
async def test_generate_chapter_saves_pending_preview_without_touching_body(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id, chapter_ids = await _book_with_chapters(database, project_id, resource_id, ["判别式"])
    chapter_id = chapter_ids[0]
    runtime = ScriptedRuntime(_chapter_output(resource_id))
    try:
        outcome = await _service(database, runtime).generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert runtime.calls == 1
        assert outcome.run.status == "succeeded"
        assert outcome.preview is not None
        preview = await _preview(database, outcome.preview.id)
        assert preview.status == "pending"
        assert preview.base_chapter_version == 1
        assert preview.content == "生成正文"
        assert preview.active_chapter_id == chapter_id
        assert preview.citations[0]["resourceId"] == resource_id
        assert preview.citations[0]["textSha256"]
        assert "quote" not in preview.citations[0]
        chapter = await _chapter(database, chapter_id)
        assert chapter.content == ""
        assert chapter.status == "outline"
        assert chapter.version == 1
        assert outcome.run.active_chapter_id is None
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_confirm_applies_once_and_replays_recorded_version(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime(_chapter_output("unused"))
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    runtime.output = _chapter_output(resource_id)
    try:
        service = _service(database, runtime)
        generated = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert generated.preview is not None
        confirmed = await service.confirm_preview(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            generated.preview.id,
            expected_chapter_version=1,
        )
        assert confirmed.chapter_version == 2
        assert confirmed.replayed is False
        chapter = await _chapter(database, chapter_id)
        assert chapter.content == "生成正文"
        assert chapter.status == "ready"
        assert chapter.version == 2
        preview = await _preview(database, generated.preview.id)
        assert preview.status == "confirmed"
        assert preview.confirmed_chapter_version == 2
        assert preview.active_chapter_id is None
        first_digest = confirmed.result_digest

        await service.update_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            title=None,
            content="用户后来编辑",
            expected_chapter_version=2,
        )
        replay = await service.confirm_preview(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            generated.preview.id,
            expected_chapter_version=3,
        )
        assert replay.replayed is True
        assert replay.chapter_version == 2
        assert replay.result_digest == first_digest
        assert (await _chapter(database, chapter_id)).content == "用户后来编辑"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_confirm_conflicts_when_chapter_was_edited_after_preview(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("placeholder")
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    runtime.output = _chapter_output(resource_id)
    try:
        service = _service(database, runtime)
        generated = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert generated.preview is not None
        await service.update_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            title=None,
            content="用户编辑",
            expected_chapter_version=1,
        )
        with pytest.raises(Conflict) as raised:
            await service.confirm_preview(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                generated.preview.id,
                expected_chapter_version=2,
            )
        assert raised.value.code == "learning_book_preview_version_conflict"
        chapter = await _chapter(database, chapter_id)
        assert chapter.content == "用户编辑"
        assert chapter.version == 2
        preview = await _preview(database, generated.preview.id)
        assert preview.status == "pending"
        assert preview.base_chapter_version == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_pending_preview_blocks_second_generation_and_replays_first(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("placeholder")
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    runtime.output = _chapter_output(resource_id)
    try:
        service = _service(database, runtime)
        first = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        with pytest.raises(Conflict) as raised:
            await service.generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-2",
                expected_chapter_version=1,
            )
        assert raised.value.code == "learning_book_preview_pending"
        assert runtime.calls == 1
        replay = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert replay.replayed is True
        assert replay.preview is not None and first.preview is not None
        assert replay.preview.id == first.preview.id
        assert runtime.calls == 1
        with pytest.raises(Conflict) as reused:
            await service.generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-1",
                expected_chapter_version=2,
            )
        assert reused.value.code == "learning_book_request_conflict"
        assert runtime.calls == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_invalid_output_fails_run_without_preview_and_replays_failure(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("not json")
    project_id, _resource_id, book_id, chapter_id = await _setup(database, runtime)
    try:
        service = _service(database, runtime)
        with pytest.raises(ApiError) as raised:
            await service.generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-1",
                expected_chapter_version=1,
            )
        assert raised.value.code == "learning_book_chapter_invalid"
        assert runtime.calls == 1
        async with database.session_factory() as session:
            runs = list(
                (
                    await session.scalars(
                        select(LearningBookGenerationRunRow).where(
                            LearningBookGenerationRunRow.chapter_id == chapter_id
                        )
                    )
                ).all()
            )
            previews = list(
                (
                    await session.scalars(
                        select(LearningBookChapterPreviewRow).where(
                            LearningBookChapterPreviewRow.chapter_id == chapter_id
                        )
                    )
                ).all()
            )
        assert len(runs) == 1 and runs[0].status == "failed"
        assert runs[0].active_chapter_id is None
        assert previews == []
        replay = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert replay.replayed is True
        assert replay.run.status == "failed"
        assert replay.preview is None
        assert runtime.calls == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_chapter_with_pending_preview_cannot_be_deleted(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("placeholder")
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    runtime.output = _chapter_output(resource_id)
    try:
        service = _service(database, runtime)
        generated = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert generated.preview is not None
        outline = LearningBookOutlineService(database.session_factory, runtime, FakeCredentials())
        with pytest.raises(Conflict) as raised:
            await outline.delete_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                expected_outline_version=2,
            )
        assert raised.value.code == "learning_book_preview_pending"
        assert (await _chapter(database, chapter_id)).id == chapter_id
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_read_views_filter_citations_and_expose_recovery_state(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("placeholder")
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    runtime.output = _chapter_output(resource_id)
    try:
        service = _service(database, runtime)
        generated = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert generated.preview is not None
        await service.confirm_preview(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            generated.preview.id,
            expected_chapter_version=1,
        )
        view = await service.read_chapter("user-a", book_id, project_id, chapter_id)
        assert view.chapter.content == "生成正文"
        assert view.citations[0]["status"] == "available"
        assert view.citations[0]["quote"].startswith("第 1 段")
        book_view = await service.read_book("user-a", book_id, project_id)
        assert [(chapter.id, chapter.status) for chapter in book_view.chapters] == [
            (chapter_id, "ready")
        ]
        assert book_view.chapters[0].has_content is True
        assert book_view.pending_previews == []

        second = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-2",
            expected_chapter_version=2,
        )
        assert second.preview is not None
        await service.update_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            title=None,
            content="用户编辑后",
            expected_chapter_version=2,
        )
        view = await service.read_chapter("user-a", book_id, project_id, chapter_id)
        assert view.pending_preview is not None
        assert view.pending_preview.stale_based is True
        book_view = await service.read_book("user-a", book_id, project_id)
        assert len(book_view.pending_previews) == 1
        assert book_view.pending_previews[0].stale_based is True

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=())
            )
        view = await service.read_chapter("user-a", book_id, project_id, chapter_id)
        assert view.citations[0]["status"] == "unavailable"
        assert view.citations[0]["quote"] == ""
        assert view.chapter.content == "用户编辑后"
        assert view.pending_preview is not None
        assert view.pending_preview.citations[0]["status"] == "unavailable"

        with pytest.raises(ResourceNotFound):
            await service.read_chapter("user-b", book_id, project_id, chapter_id)
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_prune_keeps_window_preview_and_active_runs(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("unused")
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id, chapter_ids = await _book_with_chapters(database, project_id, resource_id, ["判别式"])
    chapter_id = chapter_ids[0]
    runtime.output = _chapter_output(resource_id)
    old = datetime.now(UTC) - timedelta(days=40)
    recent = datetime.now(UTC) - timedelta(days=1)
    try:
        async with database.session_factory() as session:
            for index in range(25):
                session.add(
                    LearningBookGenerationRunRow(
                        id=f"old-run-{index}",
                        user_id="user-a",
                        book_id=book_id,
                        chapter_id=chapter_id,
                        kind="chapter",
                        status="failed",
                        claim_token="token",
                        lease_expires_at=old,
                        request_fingerprint="fingerprint",
                        client_request_id=f"old-request-{index}",
                        base_outline_version=2,
                        base_chapter_version=1,
                        sources_snapshot={},
                        result=None,
                        error_code="generation_failed",
                        active_outline_book_id=None,
                        active_chapter_id=None,
                        created_at=old,
                        updated_at=old,
                    )
                )
            session.add(
                LearningBookGenerationRunRow(
                    id="preview-run",
                    user_id="user-a",
                    book_id=book_id,
                    chapter_id=chapter_id,
                    kind="chapter",
                    status="succeeded",
                    claim_token="token",
                    lease_expires_at=old,
                    request_fingerprint="fingerprint",
                    client_request_id="preview-request",
                    base_outline_version=2,
                    base_chapter_version=1,
                    sources_snapshot={},
                    result={"previewId": "preview-1"},
                    error_code=None,
                    active_outline_book_id=None,
                    active_chapter_id=None,
                    created_at=old,
                    updated_at=old,
                )
            )
            session.add(
                LearningBookGenerationRunRow(
                    id="recent-run",
                    user_id="user-a",
                    book_id=book_id,
                    chapter_id=chapter_id,
                    kind="chapter",
                    status="failed",
                    claim_token="token",
                    lease_expires_at=recent,
                    request_fingerprint="fingerprint",
                    client_request_id="recent-request",
                    base_outline_version=2,
                    base_chapter_version=1,
                    sources_snapshot={},
                    result=None,
                    error_code="generation_failed",
                    active_outline_book_id=None,
                    active_chapter_id=None,
                    created_at=recent,
                    updated_at=recent,
                )
            )
            session.add(
                LearningBookGenerationRunRow(
                    id="active-run",
                    user_id="user-a",
                    book_id=book_id,
                    chapter_id=chapter_id,
                    kind="chapter",
                    status="running",
                    claim_token="token",
                    lease_expires_at=old,
                    request_fingerprint="fingerprint",
                    client_request_id="active-request",
                    base_outline_version=2,
                    base_chapter_version=1,
                    sources_snapshot={},
                    result=None,
                    error_code=None,
                    active_outline_book_id=None,
                    active_chapter_id=chapter_id,
                    created_at=old,
                    updated_at=old,
                )
            )
            session.add(
                LearningBookChapterPreviewRow(
                    id="preview-1",
                    user_id="user-a",
                    book_id=book_id,
                    chapter_id=chapter_id,
                    run_id="preview-run",
                    base_chapter_version=1,
                    content="旧预览",
                    citations=[],
                    sources_digest="digest",
                    status="confirmed",
                    confirmed_chapter_version=2,
                    result_digest="result",
                    active_chapter_id=None,
                    created_at=old,
                    updated_at=old,
                )
            )
            await session.commit()

        service = _service(database, runtime)
        deleted = await service.prune_terminal_runs(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            keep=0,
            window_days=30,
        )
        assert deleted == 25
        async with database.session_factory() as session:
            remaining = set(
                (
                    await session.scalars(
                        select(LearningBookGenerationRunRow.id).where(
                            LearningBookGenerationRunRow.chapter_id == chapter_id
                        )
                    )
                ).all()
            )
        assert remaining == {"preview-run", "recent-run", "active-run"}

        outcome = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="old-request-0",
            expected_chapter_version=1,
        )
        assert outcome.run.status == "succeeded"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_unknown_citation_and_oversized_body_are_rejected(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("placeholder")
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    try:
        service = _service(database, runtime)
        runtime.output = json.dumps(
            {
                "status": "ok",
                "content": "正文",
                "citations": [{"resourceId": resource_id, "paragraphId": "p99"}],
            }
        )
        with pytest.raises(ApiError) as unknown:
            await service.generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-1",
                expected_chapter_version=1,
            )
        assert unknown.value.code == "learning_book_chapter_invalid"

        runtime.output = json.dumps({"status": "ok", "content": "长" * 6_001, "citations": []})
        with pytest.raises(ApiError) as oversized:
            await service.generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-2",
                expected_chapter_version=1,
            )
        assert oversized.value.code == "learning_book_chapter_invalid"
        assert runtime.calls == 2
        async with database.session_factory() as session:
            previews = list(
                (
                    await session.scalars(
                        select(LearningBookChapterPreviewRow).where(
                            LearningBookChapterPreviewRow.chapter_id == chapter_id
                        )
                    )
                ).all()
            )
        assert previews == []
        assert (await _chapter(database, chapter_id)).content == ""
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_timeout_records_failed_run_and_stable_reason(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = FailingRuntime("unused")
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id, chapter_ids = await _book_with_chapters(database, project_id, resource_id, ["判别式"])
    chapter_id = chapter_ids[0]
    try:
        with pytest.raises(ApiError) as raised:
            await _service(database, runtime).generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-timeout",
                expected_chapter_version=1,
            )
        assert raised.value.code == "provider_timeout"
        assert runtime.calls == 1
        async with database.session_factory() as session:
            run = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.client_request_id == "req-timeout"
                )
            )
            previews = list(
                (
                    await session.scalars(
                        select(LearningBookChapterPreviewRow).where(
                            LearningBookChapterPreviewRow.chapter_id == chapter_id
                        )
                    )
                ).all()
            )
        assert run is not None
        assert run.status == "failed"
        assert run.error_code == "provider_timeout"
        assert run.active_chapter_id is None
        assert previews == []
        assert (await _chapter(database, chapter_id)).content == ""
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_active_and_expired_chapter_runs(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("placeholder")
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    runtime.output = _chapter_output(resource_id)
    now = datetime.now(UTC)
    try:
        async with database.session_factory() as session:
            session.add(
                LearningBookGenerationRunRow(
                    id="old-run",
                    user_id="user-a",
                    book_id=book_id,
                    chapter_id=chapter_id,
                    kind="chapter",
                    status="running",
                    claim_token="old-token",
                    lease_expires_at=now + timedelta(minutes=5),
                    request_fingerprint="old-fingerprint",
                    client_request_id="old-request",
                    base_outline_version=2,
                    base_chapter_version=1,
                    sources_snapshot={},
                    result=None,
                    error_code=None,
                    active_outline_book_id=None,
                    active_chapter_id=chapter_id,
                    created_at=now,
                    updated_at=now,
                )
            )
            await session.commit()
        with pytest.raises(Conflict) as raised:
            await _service(database, runtime).generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-1",
                expected_chapter_version=1,
            )
        assert raised.value.code == "learning_book_run_running"
        assert runtime.calls == 0

        async with database.session_factory() as session:
            await session.execute(
                update(LearningBookGenerationRunRow)
                .where(LearningBookGenerationRunRow.id == "old-run")
                .values(lease_expires_at=now - timedelta(minutes=1))
            )
            await session.commit()
        outcome = await _service(database, runtime).generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert outcome.run.status == "succeeded"
        assert runtime.calls == 1
        async with database.session_factory() as session:
            old = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.id == "old-run"
                )
            )
        assert old is not None and old.status == "stale" and old.active_chapter_id is None
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_discard_is_idempotent_and_confirmed_preview_cannot_be_discarded(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("placeholder")
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    runtime.output = _chapter_output(resource_id)
    try:
        service = _service(database, runtime)
        generated = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert generated.preview is not None
        discarded = await service.discard_preview(
            "user-a", book_id, project_id, chapter_id, generated.preview.id
        )
        assert discarded.status == "discarded"
        again = await service.discard_preview(
            "user-a", book_id, project_id, chapter_id, generated.preview.id
        )
        assert again.status == "discarded"
        with pytest.raises(Conflict) as raised:
            await service.confirm_preview(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                generated.preview.id,
                expected_chapter_version=1,
            )
        assert raised.value.code == "learning_book_preview_not_pending"

        regen = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-2",
            expected_chapter_version=1,
        )
        assert regen.preview is not None
        await service.confirm_preview(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            regen.preview.id,
            expected_chapter_version=1,
        )
        with pytest.raises(Conflict) as confirmed:
            await service.discard_preview(
                "user-a", book_id, project_id, chapter_id, regen.preview.id
            )
        assert confirmed.value.code == "learning_book_preview_not_pending"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_confirm_rechecks_current_source_availability(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("placeholder")
    project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    runtime.output = _chapter_output(resource_id)
    try:
        service = _service(database, runtime)
        generated = await service.generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert generated.preview is not None
        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=())
            )
        with pytest.raises(Conflict) as raised:
            await service.confirm_preview(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                generated.preview.id,
                expected_chapter_version=1,
            )
        assert raised.value.code == "learning_book_sources_unavailable"
        chapter = await _chapter(database, chapter_id)
        assert chapter.content == ""
        assert chapter.version == 1
        preview = await _preview(database, generated.preview.id)
        assert preview.status == "pending"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_source_removal_during_generation_rejects_preview(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id, chapter_ids = await _book_with_chapters(database, project_id, resource_id, ["判别式"])
    chapter_id = chapter_ids[0]
    runtime = UnlinkingRuntime(_chapter_output(resource_id), database, resource_id, project_id)
    try:
        with pytest.raises(Conflict) as raised:
            await _service(database, runtime).generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-1",
                expected_chapter_version=1,
            )
        assert raised.value.code == "learning_book_sources_unavailable"
        async with database.session_factory() as session:
            previews = list(
                (
                    await session.scalars(
                        select(LearningBookChapterPreviewRow).where(
                            LearningBookChapterPreviewRow.chapter_id == chapter_id
                        )
                    )
                ).all()
            )
            run = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.client_request_id == "req-1"
                )
            )
        assert previews == []
        assert run is not None
        assert run.status == "superseded"
        assert run.error_code == "sources_changed"
        assert (await _chapter(database, chapter_id)).content == ""
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_late_worker_does_not_write_after_run_is_fenced(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id, chapter_ids = await _book_with_chapters(database, project_id, resource_id, ["判别式"])
    chapter_id = chapter_ids[0]
    runtime = StalingRuntime(_chapter_output(resource_id), database, chapter_id)
    try:
        outcome = await _service(database, runtime).generate_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="req-1",
            expected_chapter_version=1,
        )
        assert runtime.calls == 1
        assert outcome.run.status == "stale"
        assert outcome.preview is None
        async with database.session_factory() as session:
            previews = list(
                (
                    await session.scalars(
                        select(LearningBookChapterPreviewRow).where(
                            LearningBookChapterPreviewRow.chapter_id == chapter_id
                        )
                    )
                ).all()
            )
        assert previews == []
        chapter = await _chapter(database, chapter_id)
        assert chapter.content == ""
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_chapter_edit_uses_version_and_requires_confirmed_outline(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id, chapter_ids = await _book_with_chapters(database, project_id, resource_id, ["判别式"])
    chapter_id = chapter_ids[0]
    runtime = ScriptedRuntime("unused")
    try:
        service = _service(database, runtime)
        with pytest.raises(Conflict) as stale:
            await service.update_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                title="新标题",
                content=None,
                expected_chapter_version=9,
            )
        assert stale.value.code == "learning_book_chapter_conflict"
        updated = await service.update_chapter(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            title="新标题",
            content="用户正文",
            expected_chapter_version=1,
        )
        assert updated.title == "新标题"
        assert updated.content == "用户正文"
        assert updated.status == "ready"
        assert updated.version == 2

        async with database.session_factory() as session:
            book = await session.scalar(
                select(LearningBookRow).where(LearningBookRow.id == book_id)
            )
            assert book is not None
            book.status = "outline_draft"
            await session.commit()
        with pytest.raises(Conflict) as not_confirmed:
            await service.update_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                title=None,
                content="不应写入",
                expected_chapter_version=2,
            )
        assert not_confirmed.value.code == "learning_book_outline_not_confirmed"
        assert (await _chapter(database, chapter_id)).content == "用户正文"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_generation_requires_confirmed_outline_and_current_version(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("unused")
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id, chapter_ids = await _book_with_chapters(
        database, project_id, resource_id, ["判别式"], status="outline_draft"
    )
    chapter_id = chapter_ids[0]
    try:
        with pytest.raises(Conflict) as not_confirmed:
            await _service(database, runtime).generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-1",
                expected_chapter_version=1,
            )
        assert not_confirmed.value.code == "learning_book_outline_not_confirmed"
        assert runtime.calls == 0

        async with database.session_factory() as session:
            book = await session.scalar(
                select(LearningBookRow).where(LearningBookRow.id == book_id)
            )
            assert book is not None
            book.status = "confirmed"
            await session.commit()
        with pytest.raises(Conflict) as stale:
            await _service(database, runtime).generate_chapter(
                "user-a",
                book_id,
                project_id,
                chapter_id,
                client_request_id="req-1",
                expected_chapter_version=4,
            )
        assert stale.value.code == "learning_book_chapter_conflict"
        assert runtime.calls == 0
    finally:
        await database.dispose()
