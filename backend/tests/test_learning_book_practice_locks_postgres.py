"""PostgreSQL lock ordering for book-practice confirmation.

Directed two-connection checks for project → book → chapter → draft/assessment:
confirmation vs resource removal, chapter edit and project deletion, in both
orders. Assertions use ``pg_blocking_pids`` and check that no assessment is
created from invalid sources and no book/draft orphan remains.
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
from app.domain.learning_book_practice import LearningBookPracticeService
from app.domain.learning_book_sources import (
    build_source_snapshot,
    canonicalize_citations,
)
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourcePatch, ResourceService
from app.domain.tasks import delete_tasks_for_project
from app.models.activity import ActivityRow
from app.models.assessment import AssessmentRow
from app.models.learning_book import LearningBookChapterRow, LearningBookRow
from app.models.mentor import MentorExerciseDraftRow

TEXT = "第 1 段：判别式 Δ = b² − 4ac。\n\n第 2 段：Δ < 0 时没有实数根。"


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


async def _pid(session) -> int:
    return int(await session.scalar(text("SELECT pg_backend_pid()")))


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


async def _setup(database) -> dict[str, str]:
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project(
            "user-a", ProjectDraft(name="项目 A")
        )
        project_id = project.id
        resource = await ResourceService(session).import_file(
            "user-a",
            filename="a.md",
            content=TEXT.encode(),
            project_id=project_id,
        )
        resource_id = resource.id
    async with database.session_factory() as session:
        snapshot = await build_source_snapshot(session, "user-a", project_id, [resource_id])
        citations = canonicalize_citations(
            [
                {"resourceId": resource_id, "paragraphId": "p0"},
                {"resourceId": resource_id, "paragraphId": "p1"},
            ],
            snapshot,
        )
    now = datetime.now(UTC)
    book_id = str(uuid4())
    chapter_id = str(uuid4())
    draft_id = str(uuid4())
    questions = [
        {
            "prompt": f"第 {index + 1} 题",
            "options": ["正确", "错误"],
            "correctIndex": 0,
            "explanation": "解析",
            "citations": [citations[index]],
        }
        for index in range(2)
    ]
    async with database.session_factory() as session:
        session.add(
            LearningBookRow(
                id=book_id,
                user_id="user-a",
                project_id=project_id,
                goal="目标",
                status="confirmed",
                outline_stale=False,
                selected_resource_ids=[resource_id],
                outline_version=2,
                generation_epoch=0,
                created_at=now,
                updated_at=now,
            )
        )
        await session.flush()
        session.add(
            LearningBookChapterRow(
                id=chapter_id,
                book_id=book_id,
                position=0,
                title="判别式",
                content="正文",
                citations=citations,
                status="ready",
                version=2,
                created_at=now,
                updated_at=now,
            )
        )
        await session.flush()
        session.add(
            MentorExerciseDraftRow(
                id=draft_id,
                user_id="user-a",
                project_id=project_id,
                session_id=None,
                book_chapter_id=chapter_id,
                resource_ids=[resource_id],
                payload={
                    "title": "章节练习",
                    "questions": questions,
                    "baseChapterVersion": 2,
                },
                status="pending",
                assessment_id=None,
                validation=None,
                origin="book",
                client_request_id=f"practice-{uuid4().hex}",
                confirmation_started_at=None,
                confirmation_token=None,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    return {
        "project_id": project_id,
        "resource_id": resource_id,
        "book_id": book_id,
        "chapter_id": chapter_id,
        "draft_id": draft_id,
    }


def _practice(database) -> LearningBookPracticeService:
    return LearningBookPracticeService(
        database.session_factory,
        _Runtime(),
        _Credentials(),
    )


async def _assessment_count(database) -> int:
    async with database.session_factory() as session:
        return int((await session.scalar(select(func.count()).select_from(AssessmentRow))) or 0)


async def _draft_status(database, draft_id: str) -> str:
    async with database.session_factory() as session:
        row = await session.scalar(
            select(MentorExerciseDraftRow).where(MentorExerciseDraftRow.id == draft_id)
        )
        assert row is not None
        return str(row.status)


@pytest.mark.asyncio
async def test_confirm_holds_locks_and_resource_removal_waits(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    ids = await _setup(database)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()
    original = LearningBookPracticeService._lock_chapter

    async def paused(session, book_id, chapter_id):
        chapter = await original(session, book_id, chapter_id)
        await pids.put(await _pid(session))
        held.set()
        await release.wait()
        return chapter

    link_original = ResourceService._lock_link_set

    async def link_paused(self, user_id, resource_id, current, *, desired=()):
        await pids.put(await _pid(self._session))
        await link_original(self, user_id, resource_id, current, desired=desired)

    monkeypatch.setattr(LearningBookPracticeService, "_lock_chapter", staticmethod(paused))
    monkeypatch.setattr(ResourceService, "_lock_link_set", link_paused)
    try:

        async def confirm() -> None:
            await _practice(database).confirm("user-a", ids["draft_id"])

        confirm_task = asyncio.create_task(confirm())
        await asyncio.wait_for(held.wait(), 10)
        confirm_pid = await pids.get()

        async def unlink() -> None:
            async with database.session_factory() as session:
                await ResourceService(session).update(
                    "user-a", ids["resource_id"], ResourcePatch(project_ids=())
                )

        unlink_task = asyncio.create_task(unlink())
        unlink_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, unlink_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": unlink_pid}
            )
        assert confirm_pid in blocking
        release.set()
        await asyncio.wait_for(confirm_task, 10)
        await asyncio.wait_for(unlink_task, 10)
        assert await _assessment_count(database) == 1
        assert await _draft_status(database, ids["draft_id"]) == "confirmed"
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_resource_removal_holds_project_and_confirm_rejects(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    ids = await _setup(database)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()
    original = ResourceService._lock_link_set

    async def paused(self, user_id, resource_id, current, *, desired=()):
        await original(self, user_id, resource_id, current, desired=desired)
        await pids.put(await _pid(self._session))
        held.set()
        await release.wait()

    project_original = LearningBookPracticeService._lock_project

    async def project_paused(session, user_id, project_id):
        await pids.put(await _pid(session))
        await project_original(session, user_id, project_id)

    monkeypatch.setattr(ResourceService, "_lock_link_set", paused)
    monkeypatch.setattr(LearningBookPracticeService, "_lock_project", staticmethod(project_paused))
    try:

        async def unlink() -> None:
            async with database.session_factory() as session:
                await ResourceService(session).update(
                    "user-a", ids["resource_id"], ResourcePatch(project_ids=())
                )

        unlink_task = asyncio.create_task(unlink())
        await asyncio.wait_for(held.wait(), 10)
        unlink_pid = await pids.get()
        confirm_task = asyncio.create_task(_practice(database).confirm("user-a", ids["draft_id"]))
        confirm_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, confirm_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": confirm_pid}
            )
        assert unlink_pid in blocking
        release.set()
        await asyncio.wait_for(unlink_task, 10)
        with pytest.raises(Conflict) as raised:
            await asyncio.wait_for(confirm_task, 10)
        assert raised.value.code == "learning_book_practice_sources_unavailable"
        assert await _assessment_count(database) == 0
        assert await _draft_status(database, ids["draft_id"]) == "pending"
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_confirm_holds_locks_and_chapter_edit_waits(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    ids = await _setup(database)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()
    original = LearningBookPracticeService._lock_chapter

    async def paused(session, book_id, chapter_id):
        chapter = await original(session, book_id, chapter_id)
        await pids.put(await _pid(session))
        held.set()
        await release.wait()
        return chapter

    edit_project = ChapterPreviewService._lock_project

    async def edit_project_paused(session, user_id, project_id):
        await pids.put(await _pid(session))
        await edit_project(session, user_id, project_id)

    monkeypatch.setattr(LearningBookPracticeService, "_lock_chapter", staticmethod(paused))
    monkeypatch.setattr(ChapterPreviewService, "_lock_project", staticmethod(edit_project_paused))
    try:
        confirm_task = asyncio.create_task(_practice(database).confirm("user-a", ids["draft_id"]))
        await asyncio.wait_for(held.wait(), 10)
        confirm_pid = await pids.get()

        async def edit() -> None:
            async with database.session_factory():
                await ChapterPreviewService(
                    database.session_factory,
                    _Runtime(),
                    _Credentials(),
                ).update_chapter(
                    "user-a",
                    ids["book_id"],
                    ids["project_id"],
                    ids["chapter_id"],
                    title=None,
                    content="编辑后的正文",
                    expected_chapter_version=2,
                )

        edit_task = asyncio.create_task(edit())
        edit_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, edit_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": edit_pid}
            )
        assert confirm_pid in blocking
        release.set()
        await asyncio.wait_for(confirm_task, 10)
        await asyncio.wait_for(edit_task, 10)
        assert await _assessment_count(database) == 1
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_chapter_edit_holds_locks_and_confirm_rejects(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    ids = await _setup(database)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()
    original = ChapterPreviewService._lock_chapter

    async def paused(session, book_id, chapter_id):
        chapter = await original(session, book_id, chapter_id)
        await pids.put(await _pid(session))
        held.set()
        await release.wait()
        return chapter

    project_original = LearningBookPracticeService._lock_project

    async def project_paused(session, user_id, project_id):
        await pids.put(await _pid(session))
        await project_original(session, user_id, project_id)

    monkeypatch.setattr(ChapterPreviewService, "_lock_chapter", staticmethod(paused))
    monkeypatch.setattr(LearningBookPracticeService, "_lock_project", staticmethod(project_paused))
    try:

        async def edit() -> None:
            async with database.session_factory():
                await ChapterPreviewService(
                    database.session_factory,
                    _Runtime(),
                    _Credentials(),
                ).update_chapter(
                    "user-a",
                    ids["book_id"],
                    ids["project_id"],
                    ids["chapter_id"],
                    title=None,
                    content="编辑后的正文",
                    expected_chapter_version=2,
                )

        edit_task = asyncio.create_task(edit())
        await asyncio.wait_for(held.wait(), 10)
        edit_pid = await pids.get()
        confirm_task = asyncio.create_task(_practice(database).confirm("user-a", ids["draft_id"]))
        confirm_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, confirm_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": confirm_pid}
            )
        assert edit_pid in blocking
        release.set()
        await asyncio.wait_for(edit_task, 10)
        with pytest.raises(Conflict) as raised:
            await asyncio.wait_for(confirm_task, 10)
        assert raised.value.code == "learning_book_practice_chapter_changed"
        assert await _assessment_count(database) == 0
        assert await _draft_status(database, ids["draft_id"]) == "pending"
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_confirm_holds_locks_and_project_delete_waits(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    ids = await _setup(database)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()
    original = LearningBookPracticeService._lock_chapter

    async def paused(session, book_id, chapter_id):
        chapter = await original(session, book_id, chapter_id)
        await pids.put(await _pid(session))
        held.set()
        await release.wait()
        return chapter

    find_original = ProjectService._find_row

    async def find_paused(self, user_id, project_id):
        await pids.put(await _pid(self._session))
        return await find_original(self, user_id, project_id)

    monkeypatch.setattr(LearningBookPracticeService, "_lock_chapter", staticmethod(paused))
    monkeypatch.setattr(ProjectService, "_find_row", find_paused)
    try:
        confirm_task = asyncio.create_task(_practice(database).confirm("user-a", ids["draft_id"]))
        await asyncio.wait_for(held.wait(), 10)
        confirm_pid = await pids.get()

        async def delete_project() -> None:
            async with database.session_factory() as session:
                await ProjectService(session).delete_project("user-a", ids["project_id"])

        delete_task = asyncio.create_task(delete_project())
        delete_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, delete_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": delete_pid}
            )
        assert confirm_pid in blocking
        release.set()
        await asyncio.wait_for(confirm_task, 10)
        await asyncio.wait_for(delete_task, 10)
        assert await _assessment_count(database) == 0
        async with database.session_factory() as session:
            books = int(
                (await session.scalar(select(func.count()).select_from(LearningBookRow))) or 0
            )
        assert books == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_project_delete_holds_project_and_confirm_is_not_found(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    ids = await _setup(database)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()
    original = delete_tasks_for_project

    async def paused(session, project_id):
        await pids.put(await _pid(session))
        held.set()
        await release.wait()
        return await original(session, project_id)

    project_original = LearningBookPracticeService._lock_project

    async def project_paused(session, user_id, project_id):
        await pids.put(await _pid(session))
        await project_original(session, user_id, project_id)

    monkeypatch.setattr(projects_module, "delete_tasks_for_project", paused)
    monkeypatch.setattr(LearningBookPracticeService, "_lock_project", staticmethod(project_paused))
    try:

        async def delete_project() -> None:
            async with database.session_factory() as session:
                await ProjectService(session).delete_project("user-a", ids["project_id"])

        delete_task = asyncio.create_task(delete_project())
        await asyncio.wait_for(held.wait(), 10)
        delete_pid = await pids.get()
        confirm_task = asyncio.create_task(_practice(database).confirm("user-a", ids["draft_id"]))
        confirm_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, confirm_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": confirm_pid}
            )
        assert delete_pid in blocking
        release.set()
        await asyncio.wait_for(delete_task, 10)
        with pytest.raises(ResourceNotFound):
            await asyncio.wait_for(confirm_task, 10)
        assert await _assessment_count(database) == 0
        async with database.session_factory() as session:
            books = int(
                (await session.scalar(select(func.count()).select_from(LearningBookRow))) or 0
            )
        assert books == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_concurrent_confirmation_returns_same_assessment(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    ids = await _setup(database)
    held, release = asyncio.Event(), asyncio.Event()
    pids: asyncio.Queue[int] = asyncio.Queue()
    original = LearningBookPracticeService._lock_project

    async def paused(session, user_id, project_id):
        await pids.put(await _pid(session))
        await original(session, user_id, project_id)
        if not held.is_set():
            held.set()
            await release.wait()

    monkeypatch.setattr(LearningBookPracticeService, "_lock_project", staticmethod(paused))
    try:
        first = asyncio.create_task(_practice(database).confirm("user-a", ids["draft_id"]))
        await asyncio.wait_for(held.wait(), 10)
        first_pid = await pids.get()
        second = asyncio.create_task(_practice(database).confirm("user-a", ids["draft_id"]))
        second_pid = await asyncio.wait_for(pids.get(), 10)
        await _wait_blocked(database.session_factory, second_pid)
        async with database.session_factory() as monitor:
            blocking = await monitor.scalar(
                text("SELECT pg_blocking_pids(:pid)"), {"pid": second_pid}
            )
        assert first_pid in blocking
        release.set()
        a, b = await asyncio.wait_for(asyncio.gather(first, second), 10)
        assert a.assessment_id == b.assessment_id
        assert a.assessment_id is not None
        assert await _assessment_count(database) == 1
        async with database.session_factory() as session:
            activities = int(
                (
                    await session.scalar(
                        select(func.count())
                        .select_from(ActivityRow)
                        .where(ActivityRow.kind == "assessment")
                    )
                )
                or 0
            )
            stored = await session.scalar(
                select(MentorExerciseDraftRow).where(MentorExerciseDraftRow.id == ids["draft_id"])
            )
        assert activities == 1
        assert stored is not None and stored.status == "confirmed"
    finally:
        release.set()
        await database.dispose()
