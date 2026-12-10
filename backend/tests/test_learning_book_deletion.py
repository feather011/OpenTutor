"""Deletion boundaries for learning books and projects."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import select, text

from app.core.errors import ApiError, Conflict, InvalidInput, ResourceNotFound
from app.db.session import create_database
from app.domain.learning_book_deletion import LearningBookService
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceService
from app.models.assessment import AssessmentRow
from app.models.learning_book import (
    LearningBookChapterPreviewRow,
    LearningBookChapterRow,
    LearningBookGenerationRunRow,
    LearningBookRow,
)
from app.models.mentor import MentorExerciseDraftRow
from app.models.resource import ResourceRow


async def _project(database) -> str:
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project(
            "user-a", ProjectDraft(name="项目 A")
        )
    return project.id


async def _resource(database, project_id: str) -> str:
    async with database.session_factory() as session:
        resource = await ResourceService(session).import_file(
            "user-a",
            filename="a.md",
            content="第 1 段。".encode(),
            project_id=project_id,
        )
    return resource.id


async def _book_data(database, project_id: str) -> tuple[str, str]:
    now = datetime.now(UTC)
    book_id = str(uuid4())
    chapter_id = str(uuid4())
    run_id = str(uuid4())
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
        session.add(
            LearningBookChapterRow(
                id=chapter_id,
                book_id=book_id,
                position=0,
                title="第一章",
                content="正文",
                citations=[],
                status="ready",
                version=2,
                created_at=now,
                updated_at=now,
            )
        )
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
                request_fingerprint="fingerprint",
                client_request_id="request-1",
                base_outline_version=2,
                base_chapter_version=1,
                sources_snapshot={},
                result={},
                error_code=None,
                active_outline_book_id=None,
                active_chapter_id=None,
                created_at=now,
                updated_at=now,
            )
        )
        session.add(
            LearningBookChapterPreviewRow(
                id=str(uuid4()),
                user_id="user-a",
                book_id=book_id,
                chapter_id=chapter_id,
                run_id=run_id,
                base_chapter_version=1,
                content="预览",
                citations=[],
                sources_digest="digest",
                status="confirmed",
                confirmed_chapter_version=2,
                result_digest="result",
                active_chapter_id=None,
                created_at=now,
                updated_at=now,
            )
        )
        session.add(
            MentorExerciseDraftRow(
                id=str(uuid4()),
                user_id="user-a",
                project_id=project_id,
                session_id=None,
                book_chapter_id=chapter_id,
                resource_ids=[],
                payload={"questions": []},
                status="pending",
                assessment_id=None,
                validation=None,
                origin="book",
                client_request_id="draft-1",
                confirmation_started_at=None,
                confirmation_token=None,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    return book_id, chapter_id


async def _count(database, table: str) -> int:
    async with database.session_factory() as session:
        return int(await session.scalar(text(f"SELECT COUNT(*) FROM {table}")) or 0)


@pytest.mark.asyncio
async def test_create_book_validates_goal_sources_and_one_per_project(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    other_project = await _project(database)
    resource_id = await _resource(database, project_id)
    await _resource(database, other_project)
    try:
        async with database.session_factory() as session:
            book = await LearningBookService(session).create_book(
                "user-a", project_id, goal="  学会判别式  ", resource_ids=[resource_id]
            )
        assert book.goal == "学会判别式"
        assert book.status == "outline_draft"
        assert book.selected_resource_ids == [resource_id]
        async with database.session_factory() as session:
            with pytest.raises(Conflict) as duplicate:
                await LearningBookService(session).create_book("user-a", project_id, goal="第二本")
        assert duplicate.value.code == "learning_book_exists"

        async with database.session_factory() as session:
            books = await LearningBookService(session).list_books("user-a", project_id)
        assert [item.id for item in books] == [book.id]
        async with database.session_factory() as session:
            loaded = await LearningBookService(session).get_book("user-a", book.id, project_id)
        assert loaded.id == book.id
        async with database.session_factory() as session:
            with pytest.raises(ResourceNotFound):
                await LearningBookService(session).get_book("user-a", book.id, other_project)
        async with database.session_factory() as session:
            with pytest.raises(InvalidInput):
                await LearningBookService(session).create_book("user-b", other_project, goal="   ")
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_create_book_rejects_unreadable_or_foreign_sources(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    other_project = await _project(database)
    foreign = await _resource(database, other_project)
    try:
        async with database.session_factory() as session:
            with pytest.raises(ApiError) as raised:
                await LearningBookService(session).create_book(
                    "user-a", project_id, goal="目标", resource_ids=[foreign]
                )
        assert raised.value.code == "learning_book_sources_unreadable"
        assert await _count(database, "learning_books") == 0
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_project_delete_removes_book_data_and_keeps_resources(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    resource_id = await _resource(database, project_id)
    await _book_data(database, project_id)
    try:
        assert await _count(database, "learning_books") == 1
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_id)
        assert await _count(database, "learning_books") == 0
        assert await _count(database, "learning_book_chapters") == 0
        assert await _count(database, "learning_book_generation_runs") == 0
        assert await _count(database, "learning_book_chapter_previews") == 0
        assert await _count(database, "mentor_exercise_drafts") == 0
        assert await _count(database, "learning_projects") == 0
        assert await _count(database, "resources") == 1
        async with database.session_factory() as session:
            assert (
                await session.scalar(select(ResourceRow.id).where(ResourceRow.id == resource_id))
                == resource_id
            )
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_delete_book_keeps_assessment_and_other_project_data(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    await _resource(database, project_id)
    book_id, _chapter_id = await _book_data(database, project_id)
    now = datetime.now(UTC)
    async with database.session_factory() as session:
        session.add(
            AssessmentRow(
                id="assessment-1",
                user_id="user-a",
                project_id=project_id,
                title="独立评估",
                description="",
                kind="quiz",
                status="draft",
                score=None,
                max_score=None,
                created_at=now,
                updated_at=now,
                completed_at=None,
            )
        )
        await session.commit()
    try:
        async with database.session_factory() as session:
            await LearningBookService(session).delete_book("user-a", book_id, project_id)
        assert await _count(database, "learning_books") == 0
        assert await _count(database, "learning_book_chapters") == 0
        assert await _count(database, "learning_book_generation_runs") == 0
        assert await _count(database, "learning_book_chapter_previews") == 0
        assert await _count(database, "mentor_exercise_drafts") == 0
        assert await _count(database, "assessments") == 1
        assert await _count(database, "learning_projects") == 1
        assert await _count(database, "resources") == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_book_delete_requires_owner_and_project(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database)
    other_project = await _project(database)
    book_id, _chapter_id = await _book_data(database, project_id)
    try:
        async with database.session_factory() as session:
            with pytest.raises(ResourceNotFound):
                await LearningBookService(session).delete_book("user-b", book_id, project_id)
        async with database.session_factory() as session:
            with pytest.raises(ResourceNotFound):
                await LearningBookService(session).delete_book("user-a", book_id, other_project)
        assert await _count(database, "learning_books") == 1
    finally:
        await database.dispose()
