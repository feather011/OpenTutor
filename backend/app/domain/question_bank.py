"""Question bank: collect wrong answers, schedule review, practise independently.

The bank item is a snapshot taken from a submitted assessment's wrong answer.
Nothing here mutates the original assessment. Deletion helpers are explicit
because SQLite runs without foreign-key enforcement in this application.
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date, datetime
from typing import Any

from sqlalchemy import delete, insert, literal, select, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, utc_now
from app.domain.grading import grade_single_choice
from app.domain.question_fingerprint import content_fingerprint
from app.domain.question_import import (
    ImportPreview,
    ImportResult,
    parse_import_csv,
)
from app.domain.source_access import linked_resource_ids, sanitize_source_verified
from app.models.assessment import (
    AssessmentAnswerRow,
    AssessmentQuestionRow,
    AssessmentRow,
)
from app.models.knowledge import KnowledgeChapterRow, KnowledgeNodeRow
from app.models.learning_project import LearningProjectRow
from app.models.question_bank import (
    QuestionBankAttemptRow,
    QuestionBankItemNodeRow,
    QuestionBankItemRow,
    ReviewItemRow,
)

__all__ = [
    "BankAttempt",
    "BankAttemptView",
    "BankItemView",
    "QuestionBankService",
    "ReviewDueItem",
    "ReviewView",
    "delete_question_bank_for_project",
    "delete_question_bank_links_for_nodes",
    "detach_question_bank_from_assessment",
]

_ASSESSMENT_COMPLETED = "completed"


@dataclass(frozen=True)
class BankAttempt:
    id: str
    selected_index: int
    is_correct: bool
    answered_at: datetime


@dataclass(frozen=True)
class ReviewView:
    id: str
    bank_item_id: str
    project_id: str
    prompt: str
    planned_date: date
    attempt_count: int
    last_correct: bool | None
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class ReviewDueItem:
    """A project review row with its real attempt history for cycle checks."""

    id: str
    bank_item_id: str
    prompt: str
    planned_date: date
    attempt_dates: tuple[datetime, ...]
    last_correct: bool | None


@dataclass(frozen=True)
class BankAttemptView:
    id: str
    selected_index: int
    is_correct: bool
    answered_at: datetime


@dataclass(frozen=True)
class BankItemView:
    id: str
    project_id: str
    assessment_id: str | None
    assessment_question_id: str | None
    prompt: str
    options: tuple[str, ...]
    kind: str
    origin: str
    original_selected_index: int | None
    original_answered_at: datetime | None
    knowledge_node_ids: tuple[str, ...]
    revealed: bool
    correct_index: int | None
    explanation: str | None
    source: dict[str, Any] | None
    attempts: tuple[BankAttemptView, ...]
    review: ReviewView | None
    created_at: datetime
    updated_at: datetime


class QuestionBankService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ------------------------------------------------------------------ collect

    async def collect(
        self, user_id: str, assessment_id: str, question_id: str
    ) -> tuple[BankItemView, bool]:
        """Collect a wrong question; returns (item, created)."""
        assessment = await self._session.scalar(
            select(AssessmentRow).where(
                AssessmentRow.id == assessment_id,
                AssessmentRow.user_id == user_id,
            )
        )
        if assessment is None:
            raise ResourceNotFound("评估不存在")
        if assessment.status != _ASSESSMENT_COMPLETED:
            raise InvalidInput("只能收藏已提交评估中的错题")
        question = await self._session.scalar(
            select(AssessmentQuestionRow).where(
                AssessmentQuestionRow.id == question_id,
                AssessmentQuestionRow.assessment_id == assessment.id,
            )
        )
        if question is None:
            raise ResourceNotFound("题目不存在")
        question_id = question.id
        answer = await self._session.scalar(
            select(AssessmentAnswerRow).where(
                AssessmentAnswerRow.assessment_id == assessment.id,
                AssessmentAnswerRow.question_id == question.id,
            )
        )
        if answer is None:
            raise InvalidInput("这道题还没有作答记录")
        if answer.is_correct:
            raise InvalidInput(
                "这道题当时答对了，不能收藏为错题",
                code="question_not_wrong",
            )

        await self._lock_project(user_id, assessment.project_id)
        locked_assessment = await self._session.scalar(
            select(AssessmentRow.id)
            .where(
                AssessmentRow.id == assessment.id,
                AssessmentRow.user_id == user_id,
                AssessmentRow.status == _ASSESSMENT_COMPLETED,
            )
            .with_for_update()
        )
        if locked_assessment is None:
            raise ResourceNotFound("评估不存在")

        existing = await self._session.scalar(
            select(QuestionBankItemRow).where(
                QuestionBankItemRow.user_id == user_id,
                QuestionBankItemRow.assessment_question_id == question_id,
            )
        )
        if existing is not None:
            return await self.get_item(user_id, existing.id), False

        now = utc_now()
        item_id = str(uuid.uuid4())
        columns = QuestionBankItemRow.__table__.c
        values: dict[str, Any] = {
            "id": item_id,
            "user_id": user_id,
            "project_id": assessment.project_id,
            "assessment_id": assessment.id,
            "assessment_question_id": question_id,
            "kind": question.kind,
            "prompt": question.prompt,
            "options": list(question.options),
            "correct_index": question.correct_index,
            "explanation": question.explanation,
            "source": question.source if isinstance(question.source, dict) else None,
            "origin": "assessment",
            "content_fingerprint": content_fingerprint(
                question.prompt, list(question.options), question.correct_index
            ),
            "import_fingerprint": None,
            "original_selected_index": answer.selected_index,
            "original_answered_at": answer.answered_at,
            "created_at": now,
            "updated_at": now,
        }
        # One statement: insert only while the project, assessment, question and
        # wrong answer still exist and no item was collected yet. A deletion that
        # commits first therefore inserts nothing (404), never an orphan.
        statement = insert(QuestionBankItemRow).from_select(
            list(values),
            select(
                *[literal(value, type_=columns[name].type) for name, value in values.items()]
            ).where(
                select(LearningProjectRow.id)
                .where(
                    LearningProjectRow.id == assessment.project_id,
                    LearningProjectRow.user_id == user_id,
                )
                .exists(),
                select(AssessmentRow.id)
                .where(
                    AssessmentRow.id == assessment.id,
                    AssessmentRow.user_id == user_id,
                    AssessmentRow.status == _ASSESSMENT_COMPLETED,
                )
                .exists(),
                select(AssessmentQuestionRow.id)
                .where(
                    AssessmentQuestionRow.id == question_id,
                    AssessmentQuestionRow.assessment_id == assessment.id,
                )
                .exists(),
                select(AssessmentAnswerRow.id)
                .where(
                    AssessmentAnswerRow.assessment_id == assessment.id,
                    AssessmentAnswerRow.question_id == question_id,
                    AssessmentAnswerRow.is_correct.is_(False),
                )
                .exists(),
                ~select(QuestionBankItemRow.id)
                .where(
                    QuestionBankItemRow.user_id == user_id,
                    QuestionBankItemRow.assessment_question_id == question_id,
                )
                .exists(),
            ),
        )
        for attempt in range(10):
            try:
                inserted = await self._run_insert(statement)
                if inserted == 1:
                    await self._session.commit()
                    return await self.get_item(user_id, item_id), True
                await self._session.rollback()
                existing = await self._wait_for_item(user_id, question_id)
                if existing is not None:
                    return await self.get_item(user_id, existing.id), False
                raise ResourceNotFound("评估或题目已不存在") from None
            except IntegrityError:
                # PostgreSQL: both transactions passed NOT EXISTS and one lost
                # the unique insert (23505). The winner is committed now.
                await self._session.rollback()
                existing = await self._wait_for_item(user_id, question_id)
                if existing is not None:
                    return await self.get_item(user_id, existing.id), False
                if attempt == 9:
                    raise
                await asyncio.sleep(0.05)
            except OperationalError:
                await self._session.rollback()
                if attempt == 9:
                    raise
                await asyncio.sleep(0.05)
        raise AssertionError("unreachable")

    # ------------------------------------------------------------------ reads

    async def list_items(
        self,
        user_id: str,
        *,
        project_id: str | None = None,
        node_id: str | None = None,
    ) -> list[BankItemView]:
        statement = select(QuestionBankItemRow).where(QuestionBankItemRow.user_id == user_id)
        if project_id is not None:
            await self._assert_project_owned(user_id, project_id)
            statement = statement.where(QuestionBankItemRow.project_id == project_id)
        if node_id is not None:
            link_project = await self._node_project(user_id, node_id)
            if project_id is not None and link_project != project_id:
                raise ResourceNotFound("知识点不存在")
            statement = statement.where(QuestionBankItemRow.project_id == link_project)
            statement = statement.join(
                QuestionBankItemNodeRow,
                QuestionBankItemNodeRow.bank_item_id == QuestionBankItemRow.id,
            ).where(QuestionBankItemNodeRow.node_id == node_id)
        statement = statement.order_by(
            QuestionBankItemRow.created_at.desc(), QuestionBankItemRow.id.desc()
        )
        rows = list((await self._session.scalars(statement)).all())
        return [await self._to_view(row) for row in rows]

    async def get_item(self, user_id: str, item_id: str) -> BankItemView:
        row = await self._session.scalar(
            select(QuestionBankItemRow).where(
                QuestionBankItemRow.id == item_id,
                QuestionBankItemRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("题库条目不存在")
        return await self._to_view(row)

    # ------------------------------------------------------------------ practice

    async def add_attempt(self, user_id: str, item_id: str, selected_index: int) -> BankAttempt:
        row = await self._session.scalar(
            select(QuestionBankItemRow).where(
                QuestionBankItemRow.id == item_id,
                QuestionBankItemRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("题库条目不存在")
        await self._lock_project(user_id, row.project_id)
        locked_item = await self._session.scalar(
            select(QuestionBankItemRow.id)
            .where(
                QuestionBankItemRow.id == item_id,
                QuestionBankItemRow.user_id == user_id,
            )
            .with_for_update()
        )
        if locked_item is None:
            raise ResourceNotFound("题库条目不存在")
        options = list(row.options) if isinstance(row.options, list) else []
        is_correct = grade_single_choice(row.correct_index, selected_index, len(options))
        attempt_id = str(uuid.uuid4())
        answered_at = utc_now()
        # Ownership and insertion in one statement: if the project/item was
        # deleted meanwhile, the SELECT yields no row, so no orphan attempt.
        statement = insert(QuestionBankAttemptRow).from_select(
            [
                "id",
                "user_id",
                "bank_item_id",
                "selected_index",
                "is_correct",
                "answered_at",
            ],
            select(
                literal(attempt_id),
                literal(user_id),
                QuestionBankItemRow.id,
                literal(selected_index),
                literal(is_correct),
                literal(answered_at),
            ).where(
                QuestionBankItemRow.id == item_id,
                QuestionBankItemRow.user_id == user_id,
            ),
        )
        for attempt in range(10):
            try:
                result = await self._session.execute(statement)
                if int(getattr(result, "rowcount", 0) or 0) != 1:
                    await self._session.rollback()
                    raise ResourceNotFound("题库条目不存在")
                await self._session.commit()
                break
            except OperationalError:
                # SQLite write lock: retry the same conditional insert.
                await self._session.rollback()
                if attempt == 9:
                    raise
                await asyncio.sleep(0.05)
        return BankAttempt(
            id=attempt_id,
            selected_index=selected_index,
            is_correct=is_correct,
            answered_at=answered_at,
        )

    # ------------------------------------------------------------------ import

    async def preview_import(self, user_id: str, project_id: str, data: bytes) -> ImportPreview:
        await self._assert_project_owned(user_id, project_id)
        existing = await self._existing_fingerprints(user_id, project_id)
        return parse_import_csv(data, project_id=project_id, existing_fingerprints=existing)

    async def confirm_import(self, user_id: str, project_id: str, data: bytes) -> ImportResult:
        await self._lock_project(user_id, project_id)
        await self._begin_import_write(user_id, project_id)
        existing = await self._existing_fingerprints(user_id, project_id)
        preview = parse_import_csv(data, project_id=project_id, existing_fingerprints=existing)
        rows = []
        imported = 0
        duplicates = 0
        invalid = 0
        for row in preview.rows:
            if row.status != "importable":
                if row.status == "duplicate":
                    duplicates += 1
                else:
                    invalid += 1
                rows.append(row)
                continue
            now = utc_now()
            values: dict[str, Any] = {
                "id": str(uuid.uuid4()),
                "user_id": user_id,
                "project_id": project_id,
                "assessment_id": None,
                "assessment_question_id": None,
                "kind": "single-choice",
                "prompt": row.prompt,
                "options": list(row.options),
                "correct_index": row.correct_index,
                "explanation": row.explanation or None,
                "source": None,
                "origin": "import",
                "content_fingerprint": row.content_fingerprint,
                "import_fingerprint": row.import_fingerprint,
                "original_selected_index": None,
                "original_answered_at": None,
                "created_at": now,
                "updated_at": now,
            }
            columns = QuestionBankItemRow.__table__.c
            statement = insert(QuestionBankItemRow).from_select(
                list(values),
                select(
                    *[literal(value, type_=columns[name].type) for name, value in values.items()]
                ).where(
                    select(LearningProjectRow.id)
                    .where(
                        LearningProjectRow.id == project_id,
                        LearningProjectRow.user_id == user_id,
                    )
                    .exists(),
                    ~select(QuestionBankItemRow.id)
                    .where(
                        QuestionBankItemRow.user_id == user_id,
                        QuestionBankItemRow.project_id == project_id,
                        QuestionBankItemRow.content_fingerprint == row.content_fingerprint,
                    )
                    .exists(),
                ),
            )
            inserted = 0
            for attempt in range(10):
                try:
                    async with self._session.begin_nested():
                        inserted = await self._run_insert(statement)
                    break
                except IntegrityError:
                    # A concurrent import saved the same content first.
                    inserted = -1
                    break
                except OperationalError:
                    # SQLite write lock under concurrent imports: retry the
                    # same conditional insert inside the open transaction.
                    if attempt == 9:
                        raise
                    await asyncio.sleep(0.05)
            if inserted == 1:
                imported += 1
                rows.append(replace(row, status="imported"))
            else:
                duplicates += 1
                rows.append(_as_duplicate(row))
        await self._session.commit()
        return ImportResult(
            rows=tuple(rows), imported=imported, duplicate=duplicates, invalid=invalid
        )

    async def _existing_fingerprints(self, user_id: str, project_id: str) -> set[str]:
        rows = (
            await self._session.execute(
                select(
                    QuestionBankItemRow.prompt,
                    QuestionBankItemRow.options,
                    QuestionBankItemRow.correct_index,
                    QuestionBankItemRow.content_fingerprint,
                ).where(
                    QuestionBankItemRow.user_id == user_id,
                    QuestionBankItemRow.project_id == project_id,
                )
            )
        ).all()
        fingerprints: set[str] = set()
        for prompt, options, correct_index, fingerprint in rows:
            if fingerprint:
                fingerprints.add(str(fingerprint))
            else:
                fingerprints.add(
                    content_fingerprint(str(prompt), list(options or ()), int(correct_index))
                )
        return fingerprints

    # ------------------------------------------------------------------ knowledge links

    async def set_nodes(
        self, user_id: str, item_id: str, node_ids: tuple[str, ...]
    ) -> BankItemView:
        item = await self._session.scalar(
            select(QuestionBankItemRow).where(
                QuestionBankItemRow.id == item_id,
                QuestionBankItemRow.user_id == user_id,
            )
        )
        if item is None:
            raise ResourceNotFound("题库条目不存在")
        project_id = item.project_id
        unique_ids = tuple(dict.fromkeys(node_ids))
        if len(unique_ids) > 20:
            raise InvalidInput("一个题目最多关联 20 个知识点")
        await self._lock_project(user_id, project_id)
        locked_item = await self._session.scalar(
            select(QuestionBankItemRow.id)
            .where(
                QuestionBankItemRow.id == item_id,
                QuestionBankItemRow.user_id == user_id,
            )
            .with_for_update()
        )
        if locked_item is None:
            raise ResourceNotFound("题库条目不存在")

        found = await self._nodes_in_project(user_id, project_id, unique_ids)
        if found != set(unique_ids):
            raise ResourceNotFound("知识点不存在")

        # The delete takes SQLite's write lock; re-read the nodes while holding
        # it so a concurrent node deletion cannot be overwritten. PostgreSQL
        # serialises the same way through the project and node rows.
        await self._session.execute(
            delete(QuestionBankItemNodeRow).where(QuestionBankItemNodeRow.bank_item_id == item_id)
        )
        found = await self._nodes_in_project(user_id, project_id, unique_ids)
        if found != set(unique_ids):
            await self._session.rollback()
            raise ResourceNotFound("知识点不存在")
        now = utc_now()
        for node_id in unique_ids:
            self._session.add(
                QuestionBankItemNodeRow(bank_item_id=item_id, node_id=node_id, created_at=now)
            )
        await self._session.execute(
            update(QuestionBankItemRow)
            .where(QuestionBankItemRow.id == item_id)
            .values(updated_at=now)
        )
        await self._session.commit()
        return await self.get_item(user_id, item_id)

    async def _nodes_in_project(
        self, user_id: str, project_id: str, node_ids: tuple[str, ...]
    ) -> set[str]:
        if not node_ids:
            return set()
        return set(
            (
                await self._session.scalars(
                    select(KnowledgeNodeRow.id)
                    .join(
                        KnowledgeChapterRow,
                        KnowledgeChapterRow.id == KnowledgeNodeRow.chapter_id,
                    )
                    .where(
                        KnowledgeNodeRow.id.in_(node_ids),
                        KnowledgeChapterRow.user_id == user_id,
                        KnowledgeChapterRow.project_id == project_id,
                    )
                )
            ).all()
        )

    async def _node_project(self, user_id: str, node_id: str) -> str:
        project_id = await self._session.scalar(
            select(KnowledgeChapterRow.project_id)
            .join(KnowledgeNodeRow, KnowledgeNodeRow.chapter_id == KnowledgeChapterRow.id)
            .where(
                KnowledgeNodeRow.id == node_id,
                KnowledgeChapterRow.user_id == user_id,
            )
        )
        if project_id is None:
            raise ResourceNotFound("知识点不存在")
        return str(project_id)

    async def _node_ids(self, item_ids: list[str]) -> dict[str, tuple[str, ...]]:
        if not item_ids:
            return {}
        rows = (
            await self._session.execute(
                select(
                    QuestionBankItemNodeRow.bank_item_id,
                    QuestionBankItemNodeRow.node_id,
                ).where(QuestionBankItemNodeRow.bank_item_id.in_(item_ids))
            )
        ).all()
        grouped: dict[str, list[str]] = {}
        for item_id, node_id in rows:
            grouped.setdefault(item_id, []).append(node_id)
        return {item_id: tuple(sorted(nodes)) for item_id, nodes in grouped.items()}

    # ------------------------------------------------------------------ review

    async def add_review(
        self,
        user_id: str,
        bank_item_id: str,
        *,
        planned_date: date | None = None,
    ) -> tuple[ReviewView, bool]:
        item = await self._session.scalar(
            select(QuestionBankItemRow).where(
                QuestionBankItemRow.id == bank_item_id,
                QuestionBankItemRow.user_id == user_id,
            )
        )
        if item is None:
            raise ResourceNotFound("题库条目不存在")
        item_id = item.id
        await self._lock_project(user_id, item.project_id)
        locked_item = await self._session.scalar(
            select(QuestionBankItemRow.id)
            .where(
                QuestionBankItemRow.id == item_id,
                QuestionBankItemRow.user_id == user_id,
            )
            .with_for_update()
        )
        if locked_item is None:
            raise ResourceNotFound("题库条目不存在")
        existing = await self._session.scalar(
            select(ReviewItemRow).where(
                ReviewItemRow.user_id == user_id,
                ReviewItemRow.bank_item_id == bank_item_id,
            )
        )
        if existing is not None:
            return await self._review_view(existing, item), False
        now = utc_now()
        review_id = str(uuid.uuid4())
        source_columns = ReviewItemRow.__table__.c
        values: dict[str, Any] = {
            "id": review_id,
            "user_id": user_id,
            "project_id": item.project_id,
            "bank_item_id": item_id,
            "planned_date": planned_date or now.date(),
            "created_at": now,
            "updated_at": now,
        }
        # Same idea as collection: the review row is inserted only while its
        # bank item and project still exist and no review was added yet.
        statement = insert(ReviewItemRow).from_select(
            list(values),
            select(
                *[literal(value, type_=source_columns[name].type) for name, value in values.items()]
            ).where(
                select(QuestionBankItemRow.id)
                .where(
                    QuestionBankItemRow.id == item_id,
                    QuestionBankItemRow.user_id == user_id,
                )
                .exists(),
                select(LearningProjectRow.id)
                .where(
                    LearningProjectRow.id == item.project_id,
                    LearningProjectRow.user_id == user_id,
                )
                .exists(),
                ~select(ReviewItemRow.id)
                .where(
                    ReviewItemRow.user_id == user_id,
                    ReviewItemRow.bank_item_id == bank_item_id,
                )
                .exists(),
            ),
        )
        for attempt in range(10):
            try:
                inserted = await self._run_insert(statement)
                if inserted == 1:
                    await self._session.commit()
                    refreshed = await self._session.get(QuestionBankItemRow, item_id)
                    if refreshed is None:
                        raise ResourceNotFound("题库条目不存在")
                    review = await self._session.get(ReviewItemRow, review_id)
                    if review is None:
                        raise ResourceNotFound("复习条目不存在")
                    return await self._review_view(review, refreshed), True
                await self._session.rollback()
                existing = await self._wait_for_review(user_id, bank_item_id)
                refreshed = await self._session.get(QuestionBankItemRow, item_id)
                if existing is not None and refreshed is not None:
                    return await self._review_view(existing, refreshed), False
                raise ResourceNotFound("题库条目已不存在") from None
            except IntegrityError:
                await self._session.rollback()
                existing = await self._wait_for_review(user_id, bank_item_id)
                refreshed = await self._session.get(QuestionBankItemRow, item_id)
                if existing is not None and refreshed is not None:
                    return await self._review_view(existing, refreshed), False
                if attempt == 9:
                    raise
                await asyncio.sleep(0.05)
            except OperationalError:
                await self._session.rollback()
                if attempt == 9:
                    raise
                await asyncio.sleep(0.05)
        raise AssertionError("unreachable")

    async def reschedule(self, user_id: str, review_id: str, planned_date: date) -> ReviewView:
        row = await self._session.scalar(
            select(ReviewItemRow).where(
                ReviewItemRow.id == review_id,
                ReviewItemRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("复习条目不存在")
        row.planned_date = planned_date
        row.updated_at = utc_now()
        await self._session.commit()
        item = await self._session.get(QuestionBankItemRow, row.bank_item_id)
        if item is None:
            raise ResourceNotFound("题库条目不存在")
        return await self._review_view(row, item)

    async def reviews_for_suggestions(
        self, user_id: str, project_id: str, on_or_before: date
    ) -> list[ReviewDueItem]:
        """Return project review rows and attempt timestamps up to a date.

        The caller applies the shared review-cycle rule and only then limits
        results, so completed cycles cannot consume a suggestion slot.
        """
        rows = list(
            (
                await self._session.scalars(
                    select(ReviewItemRow)
                    .where(
                        ReviewItemRow.user_id == user_id,
                        ReviewItemRow.project_id == project_id,
                        ReviewItemRow.planned_date <= on_or_before,
                    )
                    .order_by(ReviewItemRow.planned_date, ReviewItemRow.id)
                )
            ).all()
        )
        if not rows:
            return []
        item_ids = list(dict.fromkeys(row.bank_item_id for row in rows))
        items = {
            item.id: item
            for item in (
                await self._session.scalars(
                    select(QuestionBankItemRow).where(
                        QuestionBankItemRow.id.in_(item_ids),
                        QuestionBankItemRow.user_id == user_id,
                        QuestionBankItemRow.project_id == project_id,
                    )
                )
            ).all()
        }
        attempts = (
            await self._session.scalars(
                select(QuestionBankAttemptRow)
                .where(
                    QuestionBankAttemptRow.bank_item_id.in_(item_ids),
                    QuestionBankAttemptRow.user_id == user_id,
                )
                .order_by(
                    QuestionBankAttemptRow.answered_at,
                    QuestionBankAttemptRow.id,
                )
            )
        ).all()
        by_item: dict[str, list[QuestionBankAttemptRow]] = {}
        for attempt in attempts:
            by_item.setdefault(attempt.bank_item_id, []).append(attempt)
        result: list[ReviewDueItem] = []
        for row in rows:
            item = items.get(row.bank_item_id)
            if item is None:
                continue
            item_attempts = by_item.get(item.id, [])
            result.append(
                ReviewDueItem(
                    id=row.id,
                    bank_item_id=item.id,
                    prompt=item.prompt,
                    planned_date=row.planned_date,
                    attempt_dates=tuple(
                        ensure_utc(attempt.answered_at) for attempt in item_attempts
                    ),
                    last_correct=item_attempts[-1].is_correct if item_attempts else None,
                )
            )
        return result

    async def reviews_in_range(
        self, user_id: str, from_date: date, to_date: date
    ) -> list[ReviewView]:
        rows = list(
            (
                await self._session.scalars(
                    select(ReviewItemRow)
                    .where(
                        ReviewItemRow.user_id == user_id,
                        ReviewItemRow.planned_date >= from_date,
                        ReviewItemRow.planned_date <= to_date,
                    )
                    .order_by(ReviewItemRow.planned_date, ReviewItemRow.id)
                )
            ).all()
        )
        result: list[ReviewView] = []
        for row in rows:
            item = await self._session.get(QuestionBankItemRow, row.bank_item_id)
            if item is None:
                continue
            result.append(await self._review_view(row, item))
        return result

    # ------------------------------------------------------------------ helpers

    async def _lock_project(self, user_id: str, project_id: str) -> None:
        """Serialize bank writes against project deletion on PostgreSQL.

        SQLite ignores ``FOR UPDATE``; its single-writer transaction and the
        conditional insert cover the same race there.
        """
        found = await self._session.scalar(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
        )
        if found is None:
            raise ResourceNotFound("学习项目不存在")

    async def _begin_import_write(self, user_id: str, project_id: str) -> None:
        """Start the real write transaction before any row savepoint.

        SQLite (pysqlite legacy mode) begins a transaction lazily on the first
        write. Without this, the first ``SAVEPOINT`` can become the outermost
        transaction and ``RELEASE`` would publish rows before the batch commits.
        The no-op update starts that transaction and re-verifies ownership.
        """
        statement = (
            update(LearningProjectRow)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .values(updated_at=LearningProjectRow.updated_at)
        )
        for attempt in range(10):
            try:
                result = await self._session.execute(statement)
                break
            except OperationalError:
                # SQLite: another writer holds the lock; start over cleanly.
                await self._session.rollback()
                if attempt == 9:
                    raise
                await asyncio.sleep(0.05)
        if int(getattr(result, "rowcount", 0) or 0) != 1:
            raise ResourceNotFound("学习项目不存在")

    async def _run_insert(self, statement: Any) -> int:
        """Execute one conditional insert (internal seam for race tests)."""
        result = await self._session.execute(statement)
        return int(getattr(result, "rowcount", 0) or 0)

    async def _wait_for_item(
        self, user_id: str, question_id: str, *, attempts: int = 40
    ) -> QuestionBankItemRow | None:
        for _ in range(attempts):
            row = await self._session.scalar(
                select(QuestionBankItemRow).where(
                    QuestionBankItemRow.user_id == user_id,
                    QuestionBankItemRow.assessment_question_id == question_id,
                )
            )
            if row is not None:
                return row
            await asyncio.sleep(0.05)
        return None

    async def _wait_for_review(
        self, user_id: str, bank_item_id: str, *, attempts: int = 40
    ) -> ReviewItemRow | None:
        for _ in range(attempts):
            row = await self._session.scalar(
                select(ReviewItemRow).where(
                    ReviewItemRow.user_id == user_id,
                    ReviewItemRow.bank_item_id == bank_item_id,
                )
            )
            if row is not None:
                return row
            await asyncio.sleep(0.05)
        return None

    async def _to_view(self, row: QuestionBankItemRow) -> BankItemView:
        attempts = await self._attempt_rows(row.id)
        review_row = await self._session.scalar(
            select(ReviewItemRow).where(
                ReviewItemRow.user_id == row.user_id,
                ReviewItemRow.bank_item_id == row.id,
            )
        )
        linked = await linked_resource_ids(self._session, row.user_id, row.project_id)
        revealed = bool(attempts)
        node_ids = await self._node_ids([row.id])
        return BankItemView(
            id=row.id,
            project_id=row.project_id,
            assessment_id=row.assessment_id,
            assessment_question_id=row.assessment_question_id,
            prompt=row.prompt,
            options=tuple(str(option) for option in row.options or ()),
            kind=row.kind,
            origin=row.origin or "assessment",
            original_selected_index=row.original_selected_index,
            original_answered_at=(
                ensure_utc(row.original_answered_at)
                if row.original_answered_at is not None
                else None
            ),
            knowledge_node_ids=node_ids.get(row.id, ()),
            revealed=revealed,
            correct_index=row.correct_index if revealed else None,
            explanation=row.explanation if revealed else None,
            source=(
                await sanitize_source_verified(
                    self._session,
                    row.user_id,
                    row.project_id,
                    row.source if isinstance(row.source, dict) else None,
                    linked,
                )
                if revealed
                else None
            ),
            attempts=tuple(
                BankAttemptView(
                    id=attempt.id,
                    selected_index=attempt.selected_index,
                    is_correct=attempt.is_correct,
                    answered_at=ensure_utc(attempt.answered_at),
                )
                for attempt in attempts
            ),
            review=(await self._review_view(review_row, row) if review_row is not None else None),
            created_at=ensure_utc(row.created_at),
            updated_at=ensure_utc(row.updated_at),
        )

    async def _review_view(self, row: ReviewItemRow, item: QuestionBankItemRow) -> ReviewView:
        attempts = await self._attempt_rows(item.id)
        return ReviewView(
            id=row.id,
            bank_item_id=item.id,
            project_id=row.project_id,
            prompt=item.prompt,
            planned_date=row.planned_date,
            attempt_count=len(attempts),
            last_correct=attempts[-1].is_correct if attempts else None,
            created_at=ensure_utc(row.created_at),
            updated_at=ensure_utc(row.updated_at),
        )

    async def _attempt_rows(self, item_id: str) -> list[QuestionBankAttemptRow]:
        return list(
            (
                await self._session.scalars(
                    select(QuestionBankAttemptRow)
                    .where(QuestionBankAttemptRow.bank_item_id == item_id)
                    .order_by(
                        QuestionBankAttemptRow.answered_at,
                        QuestionBankAttemptRow.id,
                    )
                )
            ).all()
        )

    async def _assert_project_owned(self, user_id: str, project_id: str) -> None:
        found = await self._session.scalar(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
        )
        if found is None:
            raise ResourceNotFound("学习项目不存在")


async def delete_question_bank_for_project(session: AsyncSession, project_id: str) -> None:
    """Delete attempts, reviews and items for a project (caller owns the transaction)."""
    item_ids = list(
        (
            await session.scalars(
                select(QuestionBankItemRow.id).where(QuestionBankItemRow.project_id == project_id)
            )
        ).all()
    )
    # Delete the items first: a concurrent practice insert is a conditional
    # INSERT...SELECT on the item, so it either commits before this point (and
    # is removed below) or finds no item and inserts nothing.
    await session.execute(
        delete(QuestionBankItemRow).where(QuestionBankItemRow.project_id == project_id)
    )
    if item_ids:
        await session.execute(
            delete(QuestionBankAttemptRow).where(QuestionBankAttemptRow.bank_item_id.in_(item_ids))
        )
    if item_ids:
        await session.execute(
            delete(QuestionBankItemNodeRow).where(
                QuestionBankItemNodeRow.bank_item_id.in_(item_ids)
            )
        )
    await session.execute(delete(ReviewItemRow).where(ReviewItemRow.project_id == project_id))


async def detach_question_bank_from_assessment(session: AsyncSession, assessment_id: str) -> None:
    """Keep the bank snapshot but clear references to a deleted assessment."""
    await session.execute(
        update(QuestionBankItemRow)
        .where(QuestionBankItemRow.assessment_id == assessment_id)
        .values(assessment_id=None, assessment_question_id=None)
    )


def _as_duplicate(row: Any) -> Any:
    return replace(
        row,
        status="duplicate",
        reason="duplicate",
        message="项目中已有相同内容的题目",
    )


async def delete_question_bank_links_for_nodes(
    session: AsyncSession, node_ids: Sequence[str]
) -> None:
    """Remove node links when knowledge nodes/chapters are deleted; items stay."""
    if not node_ids:
        return
    await session.execute(
        delete(QuestionBankItemNodeRow).where(QuestionBankItemNodeRow.node_id.in_(node_ids))
    )
