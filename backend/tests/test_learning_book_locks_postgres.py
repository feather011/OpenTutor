"""PostgreSQL-only lock ordering for learning-book deletion.

Directed two-connection checks: book operations lock the project row, so
resource deletion (resource row then project) and project deletion (project
first) must wait in the documented order and leave no book orphan.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from uuid import uuid4

import asyncpg
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import func, select, text

from app.core.errors import Conflict, ResourceNotFound
from app.db.session import create_database
from app.domain import projects as projects_module
from app.domain.learning_book_chapters import ChapterPreviewService
from app.domain.learning_book_deletion import LearningBookService
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceService
from app.domain.tasks import delete_tasks_for_project as _delete_tasks_for_project
from app.models.learning_book import (
    LearningBookChapterPreviewRow,
    LearningBookChapterRow,
    LearningBookGenerationRunRow,
    LearningBookRow,
)
from app.models.learning_project import LearningProjectRow
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow


@pytest.fixture
def postgres_database_url(
    make_alembic_config: Callable[[str], Config],
) -> Iterator[str]:
    admin_url = os.environ.get("OT_TEST_POSTGRES_URL")
    if not admin_url:
        pytest.skip("set OT_TEST_POSTGRES_URL to run PostgreSQL directed tests")
    if not admin_url.startswith(("postgresql://", "postgres://")):
        pytest.skip("OT_TEST_POSTGRES_URL must be a PostgreSQL admin URL")

    name = f"opentutor_test_{uuid4().hex}"

    async def sql(statement: str) -> None:
        connection = await asyncpg.connect(admin_url)
        try:
            await connection.execute(statement)
        finally:
            await connection.close()

    asyncio.run(sql(f'CREATE DATABASE "{name}"'))
    target_url = f"{admin_url.rsplit('/', 1)[0]}/{name}"
    alembic_url = target_url.replace("postgresql://", "postgresql+asyncpg://", 1)
    try:
        command.upgrade(make_alembic_config(alembic_url), "head")
        yield alembic_url
    finally:
        asyncio.run(sql(f'DROP DATABASE "{name}" WITH (FORCE)'))


async def _wait_blocked(session_factory, pid: int) -> None:
    async with session_factory() as monitor:
        for _ in range(200):
            blocked = await monitor.scalar(
                text("SELECT cardinality(pg_blocking_pids(:pid)) > 0"), {"pid": pid}
            )
            if blocked:
                return
            await asyncio.sleep(0.02)
    raise AssertionError(f"connection {pid} did not wait on a lock")


async def _pid(session) -> int:
    return int(await session.scalar(text("SELECT pg_backend_pid()")))


async def _project(database, name: str = "项目 A") -> str:
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project("user-a", ProjectDraft(name=name))
    return project.id


async def _linked_resource(database, project_id: str) -> str:
    async with database.session_factory() as session:
        resource = await ResourceService(session).import_file(
            "user-a",
            filename="a.md",
            content="第 1 段。".encode(),
            project_id=project_id,
        )
    return resource.id


async def _book(database, project_id: str, title: str = "第一章") -> str:
    now = datetime.now(UTC)
    book_id = str(uuid4())
    async with database.session_factory() as session:
        session.add(
            LearningBookRow(
                id=book_id,
                user_id="user-a",
                project_id=project_id,
                goal="目标",
                status="confirmed",
                outline_stale=False,
                selected_resource_ids=[],
                outline_version=2,
                generation_epoch=0,
                created_at=now,
                updated_at=now,
            )
        )
        await session.flush()
        session.add(
            LearningBookChapterRow(
                id=str(uuid4()),
                book_id=book_id,
                position=0,
                title=title,
                content="正文",
                citations=[],
                status="ready",
                version=2,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    return book_id


async def _count(database, model) -> int:
    async with database.session_factory() as session:
        return int((await session.scalar(select(func.count()).select_from(model))) or 0)


@pytest.mark.asyncio
async def test_book_delete_holds_project_and_resource_delete_waits(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    project_id = await _project(database)
    resource_id = await _linked_resource(database, project_id)
    book_id = await _book(database, project_id)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()

    original = LearningBookService._lock_book

    async def paused(self, user_id, target_book, target_project):
        row = await original(self, user_id, target_book, target_project)
        await pids.put(await _pid(self._session))
        held.set()
        await release.wait()
        return row

    resource_original = ResourceService._lock_resource_row

    async def resource_paused(self, user_id, target_id):
        row = await resource_original(self, user_id, target_id)
        await pids.put(await _pid(self._session))
        return row

    monkeypatch.setattr(LearningBookService, "_lock_book", paused)
    monkeypatch.setattr(ResourceService, "_lock_resource_row", resource_paused)
    try:

        async def delete_book() -> None:
            async with database.session_factory() as session:
                await LearningBookService(session).delete_book("user-a", book_id, project_id)

        book_task = asyncio.create_task(delete_book())
        await asyncio.wait_for(held.wait(), 10)
        book_pid = await pids.get()

        async def delete_resource() -> None:
            async with database.session_factory() as session:
                await ResourceService(session).delete("user-a", resource_id)

        resource_task = asyncio.create_task(delete_resource())
        resource_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, resource_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": resource_pid}
            )
        assert book_pid in blocking

        release.set()
        await asyncio.wait_for(book_task, 10)
        await asyncio.wait_for(resource_task, 10)
        assert await _count(database, LearningBookRow) == 0
        assert await _count(database, LearningBookChapterRow) == 0
        assert await _count(database, ResourceRow) == 0
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_resource_delete_holds_project_and_book_delete_waits(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    project_id = await _project(database)
    resource_id = await _linked_resource(database, project_id)
    book_id = await _book(database, project_id)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()

    original = ResourceService._lock_link_set

    async def paused(self, user_id, target_id, current, *, desired=()):
        await original(self, user_id, target_id, current, desired=desired)
        await pids.put(await _pid(self._session))
        held.set()
        await release.wait()

    project_original = LearningBookService._lock_project

    async def project_paused(self, user_id, target_project):
        await pids.put(await _pid(self._session))
        await project_original(self, user_id, target_project)

    monkeypatch.setattr(ResourceService, "_lock_link_set", paused)
    monkeypatch.setattr(LearningBookService, "_lock_project", project_paused)
    try:

        async def delete_resource() -> None:
            async with database.session_factory() as session:
                await ResourceService(session).delete("user-a", resource_id)

        resource_task = asyncio.create_task(delete_resource())
        await asyncio.wait_for(held.wait(), 10)
        resource_pid = await pids.get()

        async def delete_book() -> None:
            async with database.session_factory() as session:
                await LearningBookService(session).delete_book("user-a", book_id, project_id)

        book_task = asyncio.create_task(delete_book())
        book_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, book_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": book_pid}
            )
        assert resource_pid in blocking

        release.set()
        await asyncio.wait_for(resource_task, 10)
        await asyncio.wait_for(book_task, 10)
        assert await _count(database, LearningBookRow) == 0
        assert await _count(database, ResourceRow) == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_project_delete_wins_and_book_delete_returns_not_found(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    project_id = await _project(database)
    book_id = await _book(database, project_id)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()

    original = _delete_tasks_for_project

    async def paused(session, target_project):
        await pids.put(await _pid(session))
        held.set()
        await release.wait()
        return await original(session, target_project)

    book_project_original = LearningBookService._lock_project

    async def book_project_paused(self, user_id, target_project):
        await pids.put(await _pid(self._session))
        await book_project_original(self, user_id, target_project)

    monkeypatch.setattr(projects_module, "delete_tasks_for_project", paused)
    monkeypatch.setattr(LearningBookService, "_lock_project", book_project_paused)
    try:

        async def delete_project() -> None:
            async with database.session_factory() as session:
                await ProjectService(session).delete_project("user-a", project_id)

        project_task = asyncio.create_task(delete_project())
        await asyncio.wait_for(held.wait(), 10)
        project_pid = await pids.get()

        async def delete_book() -> object:
            async with database.session_factory() as session:
                try:
                    await LearningBookService(session).delete_book("user-a", book_id, project_id)
                    return "deleted"
                except ResourceNotFound:
                    return "not-found"

        book_task = asyncio.create_task(delete_book())
        book_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, book_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": book_pid}
            )
        assert project_pid in blocking

        release.set()
        await asyncio.wait_for(project_task, 10)
        assert await asyncio.wait_for(book_task, 10) == "not-found"
        assert await _count(database, LearningBookRow) == 0
        assert await _count(database, LearningBookChapterRow) == 0
        assert await _count(database, LearningProjectRow) == 0
    finally:
        release.set()
        await database.dispose()


async def _pending_preview(database, project_id: str) -> tuple[str, str, str]:
    book_id = await _book(database, project_id)
    now = datetime.now(UTC)
    async with database.session_factory() as session:
        chapter = await session.scalar(
            select(LearningBookChapterRow).where(LearningBookChapterRow.book_id == book_id)
        )
        assert chapter is not None
        chapter_id = chapter.id
        run_id = str(uuid4())
        preview_id = str(uuid4())
        session.add(
            LearningBookGenerationRunRow(
                id=run_id,
                user_id="user-a",
                book_id=book_id,
                chapter_id=chapter_id,
                kind="chapter",
                status="succeeded",
                claim_token="token",
                lease_expires_at=now,
                request_fingerprint="fp",
                client_request_id=f"preview-race-{uuid4().hex}",
                base_outline_version=2,
                base_chapter_version=2,
                sources_snapshot={},
                result={},
                error_code=None,
                active_outline_book_id=None,
                active_chapter_id=None,
                created_at=now,
                updated_at=now,
            )
        )
        await session.flush()
        session.add(
            LearningBookChapterPreviewRow(
                id=preview_id,
                user_id="user-a",
                book_id=book_id,
                chapter_id=chapter_id,
                run_id=run_id,
                base_chapter_version=2,
                content="并发预览正文",
                citations=[],
                sources_digest="digest",
                status="pending",
                confirmed_chapter_version=None,
                result_digest=None,
                active_chapter_id=chapter_id,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    return book_id, chapter_id, preview_id


class _Runtime:
    def validate_credential(self, credential: dict[str, object]) -> None:
        del credential

    async def complete(self, *args: object, **kwargs: object) -> str:
        del args, kwargs
        raise AssertionError("confirmation must not call the model")


class _Credentials:
    async def load(self, user_id: str):
        del user_id
        return None


@pytest.mark.asyncio
async def test_concurrent_preview_confirmation_updates_once(
    postgres_database_url: str,
) -> None:
    database = create_database(postgres_database_url)
    project_id = await _project(database)
    book_id = await _book(database, project_id)
    now = datetime.now(UTC)
    chapter_id = str(uuid4())
    preview_id = str(uuid4())
    async with database.session_factory() as session:
        book = await session.scalar(select(LearningBookRow).where(LearningBookRow.id == book_id))
        assert book is not None
        chapter = await session.scalar(
            select(LearningBookChapterRow).where(LearningBookChapterRow.book_id == book_id)
        )
        assert chapter is not None
        chapter_id = chapter.id
        run_id = str(uuid4())
        session.add(
            LearningBookGenerationRunRow(
                id=run_id,
                user_id="user-a",
                book_id=book_id,
                chapter_id=chapter_id,
                kind="chapter",
                status="succeeded",
                claim_token="token",
                lease_expires_at=now,
                request_fingerprint="fp",
                client_request_id="concurrent-request",
                base_outline_version=2,
                base_chapter_version=2,
                sources_snapshot={},
                result={},
                error_code=None,
                active_outline_book_id=None,
                active_chapter_id=None,
                created_at=now,
                updated_at=now,
            )
        )
        await session.flush()
        session.add(
            LearningBookChapterPreviewRow(
                id=preview_id,
                user_id="user-a",
                book_id=book_id,
                chapter_id=chapter_id,
                run_id=run_id,
                base_chapter_version=2,
                content="并发确认正文",
                citations=[],
                sources_digest="digest",
                status="pending",
                confirmed_chapter_version=None,
                result_digest=None,
                active_chapter_id=chapter_id,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    service = ChapterPreviewService(
        database.session_factory,
        _Runtime(),
        _Credentials(),
    )
    try:
        results = await asyncio.wait_for(
            asyncio.gather(
                service.confirm_preview(
                    "user-a",
                    book_id,
                    project_id,
                    chapter_id,
                    preview_id,
                    expected_chapter_version=2,
                ),
                service.confirm_preview(
                    "user-a",
                    book_id,
                    project_id,
                    chapter_id,
                    preview_id,
                    expected_chapter_version=2,
                ),
            ),
            15,
        )
        assert [result.chapter_version for result in results] == [3, 3]
        assert sorted(result.replayed for result in results) == [False, True]
        async with database.session_factory() as session:
            chapter_after = await session.scalar(
                select(LearningBookChapterRow).where(LearningBookChapterRow.id == chapter_id)
            )
            preview_after = await session.scalar(
                select(LearningBookChapterPreviewRow).where(
                    LearningBookChapterPreviewRow.id == preview_id
                )
            )
        assert chapter_after is not None and chapter_after.version == 3
        assert preview_after is not None
        assert preview_after.status == "confirmed"
        assert preview_after.confirmed_chapter_version == 3
        assert preview_after.active_chapter_id is None
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_concurrent_preview_discard_is_idempotent(
    postgres_database_url: str,
) -> None:
    database = create_database(postgres_database_url)
    project_id = await _project(database)
    book_id, chapter_id, preview_id = await _pending_preview(database, project_id)
    service = ChapterPreviewService(database.session_factory, _Runtime(), _Credentials())
    try:
        results = await asyncio.wait_for(
            asyncio.gather(
                service.discard_preview("user-a", book_id, project_id, chapter_id, preview_id),
                service.discard_preview("user-a", book_id, project_id, chapter_id, preview_id),
            ),
            15,
        )
        assert [result.status for result in results] == ["discarded", "discarded"]
        async with database.session_factory() as session:
            chapter = await session.scalar(
                select(LearningBookChapterRow).where(LearningBookChapterRow.id == chapter_id)
            )
            preview = await session.scalar(
                select(LearningBookChapterPreviewRow).where(
                    LearningBookChapterPreviewRow.id == preview_id
                )
            )
        assert chapter is not None and chapter.version == 2
        assert preview is not None
        assert preview.status == "discarded"
        assert preview.active_chapter_id is None
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_confirm_and_discard_race_applies_at_most_once(
    postgres_database_url: str,
) -> None:
    database = create_database(postgres_database_url)
    project_id = await _project(database)
    book_id, chapter_id, preview_id = await _pending_preview(database, project_id)
    service = ChapterPreviewService(database.session_factory, _Runtime(), _Credentials())
    try:
        results = await asyncio.wait_for(
            asyncio.gather(
                service.confirm_preview(
                    "user-a",
                    book_id,
                    project_id,
                    chapter_id,
                    preview_id,
                    expected_chapter_version=2,
                ),
                service.discard_preview("user-a", book_id, project_id, chapter_id, preview_id),
                return_exceptions=True,
            ),
            15,
        )
        successes = [result for result in results if not isinstance(result, BaseException)]
        failures = [result for result in results if isinstance(result, Conflict)]
        assert len(successes) == 1
        assert len(failures) == 1
        async with database.session_factory() as session:
            chapter = await session.scalar(
                select(LearningBookChapterRow).where(LearningBookChapterRow.id == chapter_id)
            )
            preview = await session.scalar(
                select(LearningBookChapterPreviewRow).where(
                    LearningBookChapterPreviewRow.id == preview_id
                )
            )
        assert chapter is not None
        assert preview is not None
        if preview.status == "confirmed":
            assert chapter.version == 3
            assert chapter.content == "并发预览正文"
        else:
            assert preview.status == "discarded"
            assert chapter.version == 2
            assert chapter.content == "正文"
    finally:
        await database.dispose()
