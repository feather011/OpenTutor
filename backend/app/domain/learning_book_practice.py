"""Book practice: generate, read and confirm exercises from chapter citations.

Practice is isolated from mentor/reading drafts by ``origin='book'`` and
``book_chapter_id``. Sources are the chapter's currently verified citations,
not the chapter body. Confirmation re-checks the same hashes inside the
assessment transaction.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import Conflict, ResourceNotFound
from app.core.time import next_updated_at, utc_now
from app.domain.assessments import AssessmentDraft, AssessmentService, QuestionDraft
from app.domain.learning_book_sources import filter_book_citations
from app.domain.mentor_exercises import (
    EXERCISE_SYSTEM_PROMPT,
    AllowedSource,
    build_exercise_source_message,
    exercise_title,
    validate_exercise_output,
)
from app.models.assessment import AssessmentRow
from app.models.learning_book import LearningBookChapterRow, LearningBookRow
from app.models.learning_project import LearningProjectRow
from app.models.mentor import MentorExerciseDraftRow

__all__ = ["BookPracticeDraft", "LearningBookPracticeService"]


@dataclass(frozen=True)
class BookPracticeDraft:
    id: str
    book_id: str
    chapter_id: str
    project_id: str
    title: str
    resource_ids: list[str]
    questions: list[dict[str, Any]]
    status: str
    assessment_id: str | None
    created_at: Any


class LearningBookPracticeService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        runtime: Any,
        credentials: Any,
    ) -> None:
        self._session_factory = session_factory
        self._runtime = runtime
        self._credentials = credentials

    async def generate(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        *,
        client_request_id: str,
    ) -> BookPracticeDraft:
        async with self._session_factory() as session:
            book, chapter = await self._context(session, user_id, book_id, project_id, chapter_id)
            base_chapter_version = chapter.version
            if book.status != "confirmed":
                raise Conflict(
                    "请先确认大纲，再生成章节练习。", code="learning_book_outline_not_confirmed"
                )
            existing = await self._find_by_request(session, user_id, client_request_id)
            if existing is not None:
                if existing.book_chapter_id != chapter_id:
                    raise Conflict(
                        "请求编号已用于其他练习请求。",
                        code="learning_book_practice_request_conflict",
                    )
                filtered = await self._filter_questions(session, user_id, project_id, existing)
                return self._dto(existing, book_id, project_id, filtered)
            if not chapter.citations:
                raise Conflict(
                    "本章还没有可核验的原文引用，不能生成练习。",
                    code="learning_book_practice_sources_required",
                )
            views = await filter_book_citations(
                session, user_id, project_id, list(chapter.citations)
            )
            if any(not view["available"] for view in views):
                raise Conflict(
                    "本章引用的资料已失效或发生变化，请重新生成章节。",
                    code="learning_book_practice_sources_unavailable",
                )
            sources = [
                AllowedSource(
                    resource_id=view["resourceId"],
                    resource_title=view["sourceName"],
                    paragraph_id=view["paragraphId"],
                    quote=view["quote"],
                    source_name=view["sourceName"],
                )
                for view in views
            ]
            hashes = {
                (view["resourceId"], view["paragraphId"]): view["textSha256"] for view in views
            }
            credential = await self._credentials.load(user_id)
            self._runtime.validate_credential(credential.credential)

        raw = await self._runtime.complete(
            EXERCISE_SYSTEM_PROMPT,
            build_exercise_source_message(sources),
            credential.credential,
            credential.model,
            credential.parameters,
        )
        questions = validate_exercise_output(raw, sources)
        for question in questions:
            for citation in question.get("citations", []):
                key = (citation.get("resourceId"), citation.get("paragraphId"))
                if key not in hashes:
                    raise Conflict(
                        "练习引用了本章之外的段落，未保存草稿。",
                        code="learning_book_practice_sources_unavailable",
                    )
                citation["textSha256"] = hashes[key]
                citation["available"] = True

        now = utc_now()
        async with self._session_factory() as session:
            book, _chapter = await self._context(session, user_id, book_id, project_id, chapter_id)
            # Re-check after the model call: a source may have changed while it ran.
            current = await filter_book_citations(
                session,
                user_id,
                project_id,
                [
                    {
                        "resourceId": citation["resourceId"],
                        "paragraphId": citation["paragraphId"],
                        "textSha256": citation["textSha256"],
                    }
                    for question in questions
                    for citation in question.get("citations", [])
                ],
            )
            if any(not view["available"] for view in current):
                raise Conflict(
                    "生成期间资料已变化，未保存练习草稿。",
                    code="learning_book_practice_sources_unavailable",
                )
            draft = MentorExerciseDraftRow(
                id=str(uuid.uuid4()),
                user_id=user_id,
                project_id=project_id,
                session_id=None,
                book_chapter_id=chapter_id,
                resource_ids=list(
                    dict.fromkeys(
                        citation["resourceId"]
                        for question in questions
                        for citation in question.get("citations", [])
                    )
                ),
                payload={
                    "title": exercise_title(sources),
                    "questions": questions,
                    "baseChapterVersion": base_chapter_version,
                },
                status="pending",
                assessment_id=None,
                validation=None,
                origin="book",
                client_request_id=client_request_id,
                confirmation_started_at=None,
                confirmation_token=None,
                created_at=now,
                updated_at=now,
            )
            session.add(draft)
            await session.commit()
            filtered = await self._filter_questions(session, user_id, project_id, draft)
            return self._dto(draft, book_id, project_id, filtered)

    async def get(self, user_id: str, draft_id: str) -> BookPracticeDraft:
        async with self._session_factory() as session:
            draft = await session.scalar(
                select(MentorExerciseDraftRow).where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.origin == "book",
                )
            )
            if draft is None or not draft.book_chapter_id:
                raise ResourceNotFound("练习草稿不存在")
            chapter = await session.scalar(
                select(LearningBookChapterRow).where(
                    LearningBookChapterRow.id == draft.book_chapter_id
                )
            )
            if chapter is None:
                raise ResourceNotFound("练习草稿不存在")
            book = await session.scalar(
                select(LearningBookRow).where(
                    LearningBookRow.id == chapter.book_id,
                    LearningBookRow.user_id == user_id,
                    LearningBookRow.project_id == draft.project_id,
                )
            )
            if book is None:
                raise ResourceNotFound("练习草稿不存在")
            filtered = await self._filter_questions(session, user_id, draft.project_id, draft)
            return self._dto(draft, book.id, draft.project_id, filtered)

    async def confirm(self, user_id: str, draft_id: str) -> BookPracticeDraft:
        """Confirm atomically under project → book → chapter → draft locks."""
        async with self._session_factory() as session:
            seed = await session.scalar(
                select(MentorExerciseDraftRow).where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.origin == "book",
                )
            )
            if seed is None or not seed.book_chapter_id:
                raise ResourceNotFound("练习草稿不存在")
            chapter_seed = await session.scalar(
                select(LearningBookChapterRow).where(
                    LearningBookChapterRow.id == seed.book_chapter_id
                )
            )
            if chapter_seed is None:
                raise ResourceNotFound("练习草稿不存在")
            book_id = chapter_seed.book_id
            project_id = seed.project_id

            await self._lock_project(session, user_id, project_id)
            await self._lock_book(session, user_id, book_id, project_id)
            chapter = await self._lock_chapter(session, book_id, str(seed.book_chapter_id))
            draft = await session.scalar(
                select(MentorExerciseDraftRow)
                .where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.origin == "book",
                    MentorExerciseDraftRow.book_chapter_id == chapter.id,
                )
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if draft is None:
                raise ResourceNotFound("练习草稿不存在")
            if draft.status == "confirmed":
                return await self._confirmed_dto(session, draft, user_id, book_id, project_id)
            if draft.status != "pending":
                raise Conflict("练习草稿当前状态不能确认")

            payload = draft.payload if isinstance(draft.payload, dict) else {}
            citations = [
                {
                    "resourceId": citation.get("resourceId"),
                    "paragraphId": citation.get("paragraphId"),
                    "textSha256": citation.get("textSha256"),
                }
                for question in self._questions(draft)
                for citation in question.get("citations", [])
                if isinstance(citation, dict)
            ]
            views = await filter_book_citations(session, user_id, project_id, citations)
            if any(not view["available"] for view in views):
                raise Conflict(
                    "章节引用已失效或发生变化，不能确认练习。",
                    code="learning_book_practice_sources_unavailable",
                )
            if int(payload.get("baseChapterVersion", chapter.version)) != chapter.version:
                raise Conflict(
                    "章节在出题后已发生变化，不能确认练习。",
                    code="learning_book_practice_chapter_changed",
                )

            questions = self._questions(draft)
            question_drafts = tuple(
                QuestionDraft(
                    kind="single-choice",
                    prompt=str(question.get("prompt", "")),
                    options=tuple(str(option) for option in question.get("options", [])),
                    correct_index=int(question.get("correctIndex", 0)),
                    points=1,
                    explanation=str(question.get("explanation", "")) or None,
                )
                for question in questions
            )
            sources = tuple(
                {"citations": list(question.get("citations", []))} for question in questions
            )

            # Conditional claim makes SQLite and PostgreSQL agree on one winner:
            # the loser re-reads the committed row and returns the same assessment.
            claim_token = uuid.uuid4().hex
            claimed_at = utc_now()
            claimed = await session.execute(
                update(MentorExerciseDraftRow)
                .where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.origin == "book",
                    MentorExerciseDraftRow.book_chapter_id == chapter.id,
                    MentorExerciseDraftRow.status == "pending",
                )
                .values(
                    status="confirming",
                    confirmation_started_at=claimed_at,
                    confirmation_token=claim_token,
                    updated_at=claimed_at,
                )
            )
            if int(getattr(claimed, "rowcount", 0) or 0) != 1:
                await session.rollback()
                fresh = await session.scalar(
                    select(MentorExerciseDraftRow)
                    .where(
                        MentorExerciseDraftRow.id == draft_id,
                        MentorExerciseDraftRow.user_id == user_id,
                        MentorExerciseDraftRow.origin == "book",
                        MentorExerciseDraftRow.book_chapter_id == chapter.id,
                    )
                    .execution_options(populate_existing=True)
                )
                if fresh is not None and fresh.status == "confirmed":
                    return await self._confirmed_dto(session, fresh, user_id, book_id, project_id)
                raise Conflict(
                    "练习草稿正在确认，请稍后重试。",
                    code="learning_book_practice_confirmation_in_progress",
                )
            assessment = await AssessmentService(session).create_without_commit(
                user_id,
                AssessmentDraft(
                    project_id=project_id,
                    title=str(payload.get("title") or "章节练习"),
                    description="由学习书章节当前已核验引用生成的练习。",
                    kind="quiz",
                    questions=question_drafts,
                ),
                sources=sources,
            )
            draft.status = "confirmed"
            draft.assessment_id = assessment.id
            draft.confirmation_started_at = None
            draft.confirmation_token = None
            draft.updated_at = next_updated_at(draft.updated_at)
            await session.commit()
            return self._dto(draft, book_id, project_id)

    async def _confirmed_dto(
        self,
        session: AsyncSession,
        draft: MentorExerciseDraftRow,
        user_id: str,
        book_id: str,
        project_id: str,
    ) -> BookPracticeDraft:
        if draft.assessment_id:
            exists = await session.scalar(
                select(AssessmentRow.id).where(
                    AssessmentRow.id == draft.assessment_id,
                    AssessmentRow.user_id == user_id,
                )
            )
            if exists is None:
                raise Conflict(
                    "该练习关联的评估已被删除。",
                    code="learning_book_practice_assessment_missing",
                )
        return self._dto(draft, book_id, project_id)

    @staticmethod
    async def _lock_project(session: AsyncSession, user_id: str, project_id: str) -> None:
        # A no-op UPDATE takes the project write lock on both SQLite and
        # PostgreSQL before any draft read; the conditional claim below then sees
        # the winner's committed state instead of a stale pre-lock snapshot.
        result = await session.execute(
            update(LearningProjectRow)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .values(updated_at=LearningProjectRow.updated_at)
        )
        if int(getattr(result, "rowcount", 0) or 0) != 1:
            raise ResourceNotFound("练习草稿不存在")

    @staticmethod
    async def _lock_book(
        session: AsyncSession, user_id: str, book_id: str, project_id: str
    ) -> None:
        book = await session.scalar(
            select(LearningBookRow)
            .where(
                LearningBookRow.id == book_id,
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == project_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if book is None:
            raise ResourceNotFound("练习草稿不存在")

    @staticmethod
    async def _lock_chapter(
        session: AsyncSession, book_id: str, chapter_id: str
    ) -> LearningBookChapterRow:
        chapter = await session.scalar(
            select(LearningBookChapterRow)
            .where(
                LearningBookChapterRow.id == chapter_id,
                LearningBookChapterRow.book_id == book_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if chapter is None:
            raise ResourceNotFound("练习草稿不存在")
        return chapter

    async def _context(
        self,
        session: AsyncSession,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
    ) -> tuple[LearningBookRow, LearningBookChapterRow]:
        project = await session.scalar(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if project is None:
            raise ResourceNotFound("学习项目不存在")
        book = await session.scalar(
            select(LearningBookRow)
            .where(
                LearningBookRow.id == book_id,
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == project_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if book is None:
            raise ResourceNotFound("学习书不存在")
        chapter = await session.scalar(
            select(LearningBookChapterRow)
            .where(
                LearningBookChapterRow.id == chapter_id,
                LearningBookChapterRow.book_id == book_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if chapter is None:
            raise ResourceNotFound("章节不存在")
        return book, chapter

    async def _book_id_for_chapter(
        self, session: AsyncSession, user_id: str, draft: MentorExerciseDraftRow
    ) -> str:
        chapter = await session.scalar(
            select(LearningBookChapterRow).where(LearningBookChapterRow.id == draft.book_chapter_id)
        )
        if chapter is None:
            raise ResourceNotFound("练习草稿不存在")
        book = await session.scalar(
            select(LearningBookRow).where(
                LearningBookRow.id == chapter.book_id,
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == draft.project_id,
            )
        )
        if book is None:
            raise ResourceNotFound("练习草稿不存在")
        return book.id

    async def _find_by_request(
        self, session: AsyncSession, user_id: str, client_request_id: str
    ) -> MentorExerciseDraftRow | None:
        return await session.scalar(
            select(MentorExerciseDraftRow).where(
                MentorExerciseDraftRow.user_id == user_id,
                MentorExerciseDraftRow.client_request_id == client_request_id,
            )
        )

    async def _filter_questions(
        self,
        session: AsyncSession,
        user_id: str,
        project_id: str,
        draft: MentorExerciseDraftRow,
    ) -> list[dict[str, Any]]:
        questions = self._questions(draft)
        citations = [
            {
                "resourceId": citation.get("resourceId"),
                "paragraphId": citation.get("paragraphId"),
                "textSha256": citation.get("textSha256"),
            }
            for question in questions
            for citation in question.get("citations", [])
            if isinstance(citation, dict)
        ]
        views = await filter_book_citations(session, user_id, project_id, citations)
        by_key = {(view["resourceId"], view["paragraphId"]): view for view in views}
        result: list[dict[str, Any]] = []
        for question in questions:
            copied = dict(question)
            copied_citations = []
            for citation in question.get("citations", []):
                if not isinstance(citation, dict):
                    continue
                key = (citation.get("resourceId"), citation.get("paragraphId"))
                view = by_key.get(key)
                if view is None:
                    continue
                copied_citations.append(
                    {
                        **citation,
                        "available": view["available"],
                        "status": view["status"],
                        "reason": view["reason"],
                        "quote": view["quote"],
                        "sourceName": view["sourceName"],
                        "page": view["page"],
                        "textSha256": view["textSha256"],
                    }
                )
            copied["citations"] = copied_citations
            result.append(copied)
        return result

    @staticmethod
    def _questions(draft: MentorExerciseDraftRow) -> list[dict[str, Any]]:
        payload = draft.payload if isinstance(draft.payload, dict) else {}
        questions = payload.get("questions")
        return (
            [question for question in questions if isinstance(question, dict)]
            if isinstance(questions, list)
            else []
        )

    def _dto(
        self,
        draft: MentorExerciseDraftRow,
        book_id: str,
        project_id: str,
        questions: list[dict[str, Any]] | None = None,
    ) -> BookPracticeDraft:
        payload = draft.payload if isinstance(draft.payload, dict) else {}
        resolved = questions if questions is not None else self._questions(draft)
        if draft.status == "confirmed":
            # After the assessment exists, answers must not be returned by the
            # draft endpoint; the assessment read API hides them until submit.
            resolved = []
        return BookPracticeDraft(
            id=draft.id,
            book_id=book_id,
            chapter_id=str(draft.book_chapter_id or ""),
            project_id=project_id,
            title=str(payload.get("title") or "章节练习"),
            resource_ids=list(draft.resource_ids or ()),
            questions=resolved,
            status=draft.status,
            assessment_id=draft.assessment_id,
            created_at=draft.created_at,
        )
