"""Outline generation, structural edits, confirmation and run fencing."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select, text

from app.core.errors import ApiError, Conflict
from app.db.session import create_database
from app.domain.learning_book_outline import LearningBookOutlineService
from app.domain.mentor_credentials import CredentialPayload
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceService
from app.models.learning_book import (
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


class FakeCredentials:
    async def load(self, user_id: str) -> CredentialPayload:
        del user_id
        return CredentialPayload(
            credential={"type": "fake", "api_key": "fake"},
            provider="fake",
            model="fake-model",
            parameters={},
        )


def _service(database, runtime: ScriptedRuntime) -> LearningBookOutlineService:
    return LearningBookOutlineService(database.session_factory, runtime, FakeCredentials())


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


async def _book(
    database,
    project_id: str,
    resource_ids: list[str],
    *,
    status: str = "outline_draft",
    outline_version: int = 1,
    outline_stale: bool = False,
) -> str:
    now = datetime.now(UTC)
    book_id = str(uuid4())
    async with database.session_factory() as session:
        session.add(
            LearningBookRow(
                id=book_id,
                user_id="user-a",
                project_id=project_id,
                goal="理解一元二次方程",
                status=status,
                outline_stale=outline_stale,
                selected_resource_ids=resource_ids,
                outline_version=outline_version,
                generation_epoch=0,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    return book_id


async def _chapters(database, book_id: str) -> list[LearningBookChapterRow]:
    async with database.session_factory() as session:
        rows = await session.scalars(
            select(LearningBookChapterRow)
            .where(LearningBookChapterRow.book_id == book_id)
            .order_by(LearningBookChapterRow.position)
        )
        return list(rows.all())


def _outline(*titles: str) -> str:
    import json

    return json.dumps(
        {
            "status": "ok",
            "chapters": [{"title": title, "summary": f"{title} 的概要"} for title in titles],
        },
        ensure_ascii=False,
    )


@pytest.mark.asyncio
async def test_generate_outline_creates_chapters_and_replays_request(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime(_outline("判别式", "根的情况"))
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id = await _book(database, project_id, [resource_id], outline_stale=True)
    try:
        service = _service(database, runtime)
        book = await service.generate_outline(
            "user-a",
            book_id,
            project_id,
            client_request_id="req-1",
            expected_outline_version=1,
        )
        assert runtime.calls == 1
        assert book.outline_version == 2
        assert book.outline_stale is False
        chapters = await _chapters(database, book_id)
        assert [(chapter.position, chapter.title) for chapter in chapters] == [
            (0, "判别式"),
            (1, "根的情况"),
        ]
        assert all(chapter.status == "outline" and chapter.content == "" for chapter in chapters)

        async with database.session_factory() as session:
            runs = list(
                (
                    await session.scalars(
                        select(LearningBookGenerationRunRow).where(
                            LearningBookGenerationRunRow.book_id == book_id
                        )
                    )
                ).all()
            )
        assert len(runs) == 1
        assert runs[0].status == "succeeded"
        assert runs[0].active_outline_book_id is None
        assert runs[0].result == {"chapterCount": 2}

        replay = await service.generate_outline(
            "user-a",
            book_id,
            project_id,
            client_request_id="req-1",
            expected_outline_version=1,
        )
        assert runtime.calls == 1
        assert replay.outline_version == 2
        assert len(await _chapters(database, book_id)) == 2
        with pytest.raises(Conflict) as reused:
            await service.generate_outline(
                "user-a",
                book_id,
                project_id,
                client_request_id="req-1",
                expected_outline_version=2,
            )
        assert reused.value.code == "learning_book_request_conflict"
        assert runtime.calls == 1

        async with database.session_factory() as session:
            for table in ("tasks", "assessments", "knowledge_nodes", "plan_entries"):
                count = await session.scalar(text(f"SELECT COUNT(*) FROM {table}"))
                assert count == 0, table
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_generate_outline_rejects_stale_version_without_model_call(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime(_outline("不应生成"))
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id = await _book(database, project_id, [resource_id])
    try:
        with pytest.raises(Conflict) as raised:
            await _service(database, runtime).generate_outline(
                "user-a",
                book_id,
                project_id,
                client_request_id="req-1",
                expected_outline_version=7,
            )
        assert raised.value.code == "learning_book_outline_conflict"
        assert runtime.calls == 0
        assert await _chapters(database, book_id) == []
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_generate_outline_marks_run_failed_on_invalid_output(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime("not json")
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id = await _book(database, project_id, [resource_id])
    try:
        service = _service(database, runtime)
        with pytest.raises(ApiError) as raised:
            await service.generate_outline(
                "user-a",
                book_id,
                project_id,
                client_request_id="req-1",
                expected_outline_version=1,
            )
        assert raised.value.code == "learning_book_outline_invalid"
        assert await _chapters(database, book_id) == []
        async with database.session_factory() as session:
            run = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.book_id == book_id
                )
            )
        assert run is not None
        assert run.status == "failed"
        assert run.active_outline_book_id is None
        async with database.session_factory() as session:
            book = await session.scalar(
                select(LearningBookRow).where(LearningBookRow.id == book_id)
            )
        assert book is not None
        assert book.outline_version == 1
        with pytest.raises(Conflict) as replay:
            await service.generate_outline(
                "user-a",
                book_id,
                project_id,
                client_request_id="req-1",
                expected_outline_version=1,
            )
        assert replay.value.code == "learning_book_request_finished"
        assert runtime.calls == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_active_outline_run_blocks_a_second_generation(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime(_outline("不应生成"))
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id = await _book(database, project_id, [resource_id])
    now = datetime.now(UTC)
    try:
        async with database.session_factory() as session:
            session.add(
                LearningBookGenerationRunRow(
                    id=str(uuid4()),
                    user_id="user-a",
                    book_id=book_id,
                    chapter_id=None,
                    kind="outline",
                    status="running",
                    claim_token="token-1",
                    lease_expires_at=now + timedelta(minutes=5),
                    request_fingerprint="fingerprint",
                    client_request_id="other-request",
                    base_outline_version=1,
                    base_chapter_version=None,
                    sources_snapshot={},
                    result=None,
                    error_code=None,
                    active_outline_book_id=book_id,
                    active_chapter_id=None,
                    created_at=now,
                    updated_at=now,
                )
            )
            await session.commit()
        with pytest.raises(Conflict) as raised:
            await _service(database, runtime).generate_outline(
                "user-a",
                book_id,
                project_id,
                client_request_id="req-1",
                expected_outline_version=1,
            )
        assert raised.value.code == "learning_book_run_running"
        assert runtime.calls == 0
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_expired_outline_run_is_marked_stale_and_replaced(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime(_outline("新大纲"))
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id = await _book(database, project_id, [resource_id])
    now = datetime.now(UTC)
    try:
        async with database.session_factory() as session:
            session.add(
                LearningBookGenerationRunRow(
                    id="old-run",
                    user_id="user-a",
                    book_id=book_id,
                    chapter_id=None,
                    kind="outline",
                    status="running",
                    claim_token="old-token",
                    lease_expires_at=now - timedelta(minutes=1),
                    request_fingerprint="fingerprint",
                    client_request_id="old-request",
                    base_outline_version=1,
                    base_chapter_version=None,
                    sources_snapshot={},
                    result=None,
                    error_code=None,
                    active_outline_book_id=book_id,
                    active_chapter_id=None,
                    created_at=now,
                    updated_at=now,
                )
            )
            await session.commit()
        book = await _service(database, runtime).generate_outline(
            "user-a",
            book_id,
            project_id,
            client_request_id="req-1",
            expected_outline_version=1,
        )
        assert runtime.calls == 1
        assert [chapter.title for chapter in await _chapters(database, book_id)] == ["新大纲"]
        async with database.session_factory() as session:
            old = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.id == "old-run"
                )
            )
            new = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.client_request_id == "req-1"
                )
            )
        assert old is not None and old.status == "stale" and old.active_outline_book_id is None
        assert new is not None and new.status == "succeeded"
        assert book.generation_epoch == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_confirm_uses_version_and_requires_non_stale_outline(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime(_outline("第一章"))
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id = await _book(database, project_id, [resource_id], outline_stale=True)
    try:
        service = _service(database, runtime)
        book = await service.generate_outline(
            "user-a",
            book_id,
            project_id,
            client_request_id="req-1",
            expected_outline_version=1,
        )
        with pytest.raises(Conflict) as raised:
            await service.confirm_outline("user-a", book_id, project_id, expected_outline_version=1)
        assert raised.value.code == "learning_book_outline_conflict"
        confirmed = await service.confirm_outline(
            "user-a", book_id, project_id, expected_outline_version=2
        )
        assert confirmed.status == "confirmed"
        again = await service.confirm_outline(
            "user-a", book_id, project_id, expected_outline_version=2
        )
        assert again.status == "confirmed"
        with pytest.raises(Conflict) as locked:
            await service.generate_outline(
                "user-a",
                book_id,
                project_id,
                client_request_id="req-2",
                expected_outline_version=2,
            )
        assert locked.value.code == "learning_book_outline_locked"
        assert runtime.calls == 1
        assert book.outline_stale is False
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_structural_edits_work_after_confirmation_and_protect_content(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = ScriptedRuntime(_outline("A", "B"))
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    book_id = await _book(database, project_id, [resource_id])
    try:
        service = _service(database, runtime)
        await service.generate_outline(
            "user-a",
            book_id,
            project_id,
            client_request_id="req-1",
            expected_outline_version=1,
        )
        await service.confirm_outline("user-a", book_id, project_id, expected_outline_version=2)
        first, second = await _chapters(database, book_id)
        added = await service.add_chapter(
            "user-a",
            book_id,
            project_id,
            title="新章",
            position=1,
            expected_outline_version=2,
        )
        assert added.position == 1
        renamed = await service.rename_chapter(
            "user-a",
            book_id,
            project_id,
            first.id,
            title="改名后的 A",
            expected_outline_version=3,
        )
        assert renamed.title == "改名后的 A"
        reordered = await service.reorder_chapters(
            "user-a",
            book_id,
            project_id,
            chapter_ids=[second.id, added.id, first.id],
            expected_outline_version=4,
        )
        assert [chapter.id for chapter in reordered] == [second.id, added.id, first.id]
        assert [chapter.position for chapter in reordered] == [0, 1, 2]
        with pytest.raises(Conflict) as stale:
            await service.add_chapter(
                "user-a",
                book_id,
                project_id,
                title="版本过期",
                position=0,
                expected_outline_version=4,
            )
        assert stale.value.code == "learning_book_outline_conflict"

        async with database.session_factory() as session:
            row = await session.scalar(
                select(LearningBookChapterRow).where(LearningBookChapterRow.id == second.id)
            )
            assert row is not None
            row.content = "已有正文"
            row.status = "ready"
            await session.commit()
        with pytest.raises(Conflict) as protected:
            await service.delete_chapter(
                "user-a",
                book_id,
                project_id,
                second.id,
                expected_outline_version=5,
            )
        assert protected.value.code == "learning_book_chapter_has_content"
        await service.delete_chapter(
            "user-a",
            book_id,
            project_id,
            first.id,
            expected_outline_version=5,
        )
        remaining = await _chapters(database, book_id)
        assert [chapter.id for chapter in remaining] == [second.id, added.id]
        assert [chapter.position for chapter in remaining] == [0, 1]
    finally:
        await database.dispose()
