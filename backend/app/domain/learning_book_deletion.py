"""Explicit deletion boundaries for learning books.

SQLite does not enforce foreign-key cascades by default, so every dependent row
is removed explicitly. Deleting a book keeps independent assessments, attempts,
question-bank entries and activities.
"""

from __future__ import annotations

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ResourceNotFound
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
