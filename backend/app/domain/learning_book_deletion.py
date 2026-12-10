"""Explicit deletion boundaries for learning books.

SQLite does not enforce foreign-key cascades by default, so every dependent row
is removed explicitly. Deleting a book keeps independent assessments, attempts,
question-bank entries and activities.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError, Conflict, InvalidInput, ResourceNotFound
from app.domain.resource_text import ResourceTextService, ResourceUnreadable
from app.models.learning_book import (
    LearningBookChapterPreviewRow,
    LearningBookChapterRow,
    LearningBookGenerationRunRow,
    LearningBookRow,
)
from app.models.learning_project import LearningProjectRow
from app.models.mentor import MentorExerciseDraftRow

__all__ = [
    "LearningBookService",
    "delete_learning_books_for_project",
]


async def _delete_book_children(
    session: AsyncSession, book_ids: list[str], chapter_ids: list[str]
) -> None:
    if not book_ids:
        return
    if chapter_ids:
        await session.execute(
            delete(MentorExerciseDraftRow).where(
                MentorExerciseDraftRow.book_chapter_id.in_(chapter_ids)
            )
        )
    await session.execute(
        delete(LearningBookChapterPreviewRow).where(
            LearningBookChapterPreviewRow.book_id.in_(book_ids)
        )
    )
    await session.execute(
        delete(LearningBookGenerationRunRow).where(
            LearningBookGenerationRunRow.book_id.in_(book_ids)
        )
    )
    await session.execute(
        delete(LearningBookChapterRow).where(LearningBookChapterRow.book_id.in_(book_ids))
    )
    await session.execute(delete(LearningBookRow).where(LearningBookRow.id.in_(book_ids)))


async def delete_learning_books_for_project(session: AsyncSession, project_id: str) -> None:
    book_ids = list(
        (
            await session.scalars(
                select(LearningBookRow.id).where(LearningBookRow.project_id == project_id)
            )
        ).all()
    )
    if not book_ids:
        return
    chapter_ids = list(
        (
            await session.scalars(
                select(LearningBookChapterRow.id).where(
                    LearningBookChapterRow.book_id.in_(book_ids)
                )
            )
        ).all()
    )
    await _delete_book_children(session, book_ids, chapter_ids)


class LearningBookService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create_book(
        self,
        user_id: str,
        project_id: str,
        *,
        goal: str,
        resource_ids: list[str] | tuple[str, ...] = (),
    ) -> LearningBookRow:
        """Create the one book of a project after validating readable sources."""
        text = goal.strip()
        if not text:
            raise InvalidInput("学习目标不能为空")
        if len(text) > 500:
            raise InvalidInput("学习目标过长")
        unique_ids = list(dict.fromkeys(str(item) for item in resource_ids))
        await self._lock_project(user_id, project_id)
        existing = await self._session.scalar(
            select(LearningBookRow.id).where(LearningBookRow.project_id == project_id)
        )
        if existing is not None:
            raise Conflict("该项目已有学习书。", code="learning_book_exists")
        service = ResourceTextService(self._session)
        unreadable: list[dict[str, str]] = []
        for resource_id in unique_ids:
            try:
                await service.load(user_id, resource_id, project_id)
            except ResourceUnreadable as error:
                unreadable.append(
                    {"resourceId": resource_id, "reason": error.reason, "message": error.message}
                )
            except ResourceNotFound:
                unreadable.append(
                    {"resourceId": resource_id, "reason": "not_found", "message": "资料不存在"}
                )
        if unreadable:
            raise ApiError(
                "所选资料中有无法阅读或不属于该项目的资料。",
                code="learning_book_sources_unreadable",
                status_code=422,
                details={"unreadable": unreadable},
            )
        now = datetime.now(UTC)
        book = LearningBookRow(
            id=str(uuid4()),
            user_id=user_id,
            project_id=project_id,
            goal=text,
            status="outline_draft",
            outline_stale=False,
            selected_resource_ids=unique_ids,
            outline_version=1,
            generation_epoch=0,
            created_at=now,
            updated_at=now,
        )
        self._session.add(book)
        try:
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            raise Conflict("该项目已有学习书。", code="learning_book_exists") from None
        return book

    async def list_books(self, user_id: str, project_id: str) -> list[LearningBookRow]:
        await self._validate_project(user_id, project_id)
        rows = await self._session.scalars(
            select(LearningBookRow)
            .where(
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == project_id,
            )
            .order_by(LearningBookRow.created_at)
        )
        return list(rows.all())

    async def get_book(self, user_id: str, book_id: str, project_id: str) -> LearningBookRow:
        await self._validate_project(user_id, project_id)
        book = await self._session.scalar(
            select(LearningBookRow).where(
                LearningBookRow.id == book_id,
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == project_id,
            )
        )
        if book is None:
            raise ResourceNotFound("学习书不存在")
        return book

    async def delete_book(self, user_id: str, book_id: str, project_id: str) -> None:
        """Delete one book and its children; independent records are untouched."""
        await self._lock_project(user_id, project_id)
        book = await self._lock_book(user_id, book_id, project_id)
        if book is None:
            raise ResourceNotFound("学习书不存在")
        chapters = list(
            (
                await self._session.scalars(
                    select(LearningBookChapterRow.id).where(
                        LearningBookChapterRow.book_id == book_id
                    )
                )
            ).all()
        )
        await _delete_book_children(self._session, [book_id], chapters)
        await self._session.commit()

    async def _validate_project(self, user_id: str, project_id: str) -> None:
        project = await self._session.scalar(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
        )
        if project is None:
            raise ResourceNotFound("学习项目不存在")

    async def _lock_project(self, user_id: str, project_id: str) -> None:
        project = await self._session.scalar(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
        )
        if project is None:
            raise ResourceNotFound("学习项目不存在")

    async def _lock_book(
        self, user_id: str, book_id: str, project_id: str
    ) -> LearningBookRow | None:
        return await self._session.scalar(
            select(LearningBookRow)
            .where(
                LearningBookRow.id == book_id,
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == project_id,
            )
            .with_for_update()
        )
