"""评估、作答与结果的业务规则。

对应 openspec/changes/assessment-domain 的 design.md D1–D8：

* 评估必须归属一个自己的学习项目；覆盖的知识点必须属于同一个项目；
* 只接受可客观判定的题型（单选 / 判断），评分是纯粹的算术；
* 草稿可编辑；提交后冻结（重复提交与编辑都返回 409）；
* 作答视图不下发正确答案，结果视图才给出对错与正确选项；
* 学习证据由 `app/domain/evidence.py` 投影，掌握度只依赖已完成评估。

路由层只做 HTTP 形状，业务规则都在这里。
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict, InvalidInput, ResourceNotFound
from app.core.time import next_updated_at, utc_now
from app.domain.activities import record_activity
from app.domain.grading import grade_single_choice
from app.domain.question_bank import detach_question_bank_from_assessment
from app.domain.source_access import linked_resource_ids, sanitize_source_verified
from app.models.assessment import (
    ASSESSMENT_KINDS,
    QUESTION_KINDS,
    TRUE_FALSE_OPTIONS,
    AssessmentAnswerRow,
    AssessmentNodeRow,
    AssessmentQuestionRow,
    AssessmentRow,
)
from app.models.knowledge import KnowledgeChapterRow, KnowledgeNodeRow
from app.models.learning_project import LearningProjectRow

__all__ = [
    "ASSESSMENT_KINDS",
    "QUESTION_KINDS",
    "Assessment",
    "AssessmentAnswerDraft",
    "AssessmentDraft",
    "AssessmentPatch",
    "AssessmentQuestion",
    "AssessmentResult",
    "AssessmentService",
    "QuestionDraft",
    "QuestionResult",
    "QuestionView",
    "assessment_ids_for_project",
    "delete_assessment_links_for_nodes",
    "delete_assessments_for_project",
]

TITLE_MAX_LENGTH = 200
DESCRIPTION_MAX_LENGTH = 20_000
PROMPT_MAX_LENGTH = 500
MAX_QUESTIONS = 50
MIN_OPTIONS = 2
MAX_OPTIONS = 8
MAX_POINTS = 100
STATUS_DRAFT = "draft"
STATUS_COMPLETED = "completed"


@dataclass(frozen=True)
class Assessment:
    """评估摘要（不含题目正文）。"""

    id: str
    user_id: str
    project_id: str
    title: str
    description: str
    kind: str
    status: str
    score: int | None
    max_score: int | None
    knowledge_node_ids: tuple[str, ...]
    question_count: int
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None


@dataclass(frozen=True)
class AssessmentQuestion:
    """题目（含正确答案），只在服务端内部使用。"""

    id: str
    position: int
    kind: str
    prompt: str
    options: tuple[str, ...]
    correct_index: int
    points: int
    explanation: str | None = None
    source: dict[str, Any] | None = None


@dataclass(frozen=True)
class QuestionView:
    """作答视图里的题目：**不含** `correct_index`。"""

    id: str
    position: int
    kind: str
    prompt: str
    options: tuple[str, ...]
    points: int


@dataclass(frozen=True)
class QuestionResult:
    """结果视图里的题目：正确答案 + 本人选择 + 对错。"""

    question_id: str
    position: int
    kind: str
    prompt: str
    options: tuple[str, ...]
    correct_index: int
    selected_index: int
    is_correct: bool
    points: int
    points_awarded: int
    explanation: str | None = None
    source: dict[str, Any] | None = None


@dataclass(frozen=True)
class AssessmentResult:
    assessment: Assessment
    questions: tuple[QuestionResult, ...]


@dataclass(frozen=True)
class QuestionDraft:
    """创建 / 更新题目时的输入。"""

    kind: str
    prompt: str
    options: tuple[str, ...] = ()
    correct_index: int = 0
    points: int = 1
    explanation: str | None = None


@dataclass(frozen=True)
class AssessmentDraft:
    """创建评估的输入。"""

    project_id: str
    title: str
    description: str = ""
    kind: str = "quiz"
    knowledge_node_ids: tuple[str, ...] = ()
    questions: tuple[QuestionDraft, ...] = ()


@dataclass(frozen=True)
class AssessmentPatch:
    """更新评估的输入。`None` 表示不修改；仅草稿可更新。"""

    title: str | None = None
    description: str | None = None
    kind: str | None = None
    knowledge_node_ids: tuple[str, ...] | None = None
    questions: tuple[QuestionDraft, ...] | None = None


@dataclass(frozen=True)
class AssessmentAnswerDraft:
    """一次提交里对某道题的作答。"""

    question_id: str
    selected_index: int


def _require_title(value: str) -> str:
    text = value.strip()
    if not text:
        raise InvalidInput("评估标题不能为空")
    if len(text) > TITLE_MAX_LENGTH:
        raise InvalidInput(f"评估标题不能超过 {TITLE_MAX_LENGTH} 个字符")
    return text


def _optional_text(value: str, field_name: str) -> str:
    text = value.strip()
    if len(text) > DESCRIPTION_MAX_LENGTH:
        raise InvalidInput(f"{field_name}不能超过 {DESCRIPTION_MAX_LENGTH} 个字符")
    return text


def _require_kind(value: str) -> str:
    normalized = value.strip().lower()
    if normalized not in ASSESSMENT_KINDS:
        raise InvalidInput(f"评估类型只能是 {' / '.join(ASSESSMENT_KINDS)}")
    return normalized


def _require_status_filter(value: str) -> str:
    normalized = value.strip().lower()
    if normalized not in (STATUS_DRAFT, STATUS_COMPLETED):
        raise InvalidInput("评估状态只能是 draft / completed")
    return normalized


def _unique(values: Sequence[str]) -> tuple[str, ...]:
    seen: list[str] = []
    for value in values:
        if value and value not in seen:
            seen.append(value)
    return tuple(seen)


def _validate_questions(drafts: Sequence[QuestionDraft]) -> list[QuestionDraft]:
    """题型与选项的校验。返回规范化后的草稿（判断题选项由服务端固定）。"""
    if not drafts:
        raise InvalidInput("评估至少需要一道题目")
    if len(drafts) > MAX_QUESTIONS:
        raise InvalidInput(f"一次评估最多 {MAX_QUESTIONS} 道题目")

    normalized: list[QuestionDraft] = []
    for index, draft in enumerate(drafts, start=1):
        kind = draft.kind.strip().lower()
        if kind not in QUESTION_KINDS:
            raise InvalidInput(
                f"第 {index} 题：题型只能是 {' / '.join(QUESTION_KINDS)}"
                "（本阶段只支持可客观判定的题目）"
            )
        prompt = draft.prompt.strip()
        if not prompt:
            raise InvalidInput(f"第 {index} 题：题干不能为空")
        if len(prompt) > PROMPT_MAX_LENGTH:
            raise InvalidInput(f"第 {index} 题：题干不能超过 {PROMPT_MAX_LENGTH} 个字符")
        if not isinstance(draft.points, int) or draft.points <= 0:
            raise InvalidInput(f"第 {index} 题：分值必须是正整数")
        if draft.points > MAX_POINTS:
            raise InvalidInput(f"第 {index} 题：分值不能超过 {MAX_POINTS}")

        if kind == "true-false":
            options = TRUE_FALSE_OPTIONS
        else:
            options = tuple(option.strip() for option in draft.options)
            if not (MIN_OPTIONS <= len(options) <= MAX_OPTIONS):
                raise InvalidInput(f"第 {index} 题：单选题需要 {MIN_OPTIONS}–{MAX_OPTIONS} 个选项")
            if any(not option for option in options):
                raise InvalidInput(f"第 {index} 题：选项不能为空")
            if len(set(options)) != len(options):
                raise InvalidInput(f"第 {index} 题：选项不能重复")

        if not (0 <= draft.correct_index < len(options)):
            raise InvalidInput(f"第 {index} 题：正确选项不在选项范围内")

        normalized.append(
            QuestionDraft(
                kind=kind,
                prompt=prompt,
                options=options,
                correct_index=draft.correct_index,
                points=draft.points,
                explanation=draft.explanation,
            )
        )
    return normalized


class AssessmentService:
    """评估 CRUD、提交与结果查询。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ------------------------------------------------------------------ 读取

    async def list_assessments(
        self,
        user_id: str,
        *,
        project_id: str | None = None,
        status: str | None = None,
    ) -> list[Assessment]:
        """列出当前账号的评估（新的在前）。"""
        statement = select(AssessmentRow).where(AssessmentRow.user_id == user_id)
        if project_id:
            statement = statement.where(AssessmentRow.project_id == project_id)
        if status:
            statement = statement.where(AssessmentRow.status == _require_status_filter(status))
        statement = statement.order_by(AssessmentRow.created_at.desc(), AssessmentRow.id.desc())
        rows = list((await self._session.scalars(statement)).all())
        return await self._with_relations(rows)

    async def get(self, user_id: str, assessment_id: str) -> Assessment:
        """取单个评估摘要。"""
        row = await self._find_row(user_id, assessment_id)
        assessments = await self._with_relations([row])
        return assessments[0]

    async def get_with_questions(
        self, user_id: str, assessment_id: str
    ) -> tuple[Assessment, tuple[QuestionView, ...]]:
        """作答视图：题目与选项，**不含正确答案**。"""
        row = await self._find_row(user_id, assessment_id)
        assessment = (await self._with_relations([row]))[0]
        questions = await self._question_rows(assessment_id)
        views = tuple(
            QuestionView(
                id=question.id,
                position=question.position,
                kind=question.kind,
                prompt=question.prompt,
                options=question.options,
                points=question.points,
            )
            for question in questions
        )
        return assessment, views

    async def result(self, user_id: str, assessment_id: str) -> AssessmentResult:
        """结果视图；未完成的评估没有结果。"""
        row = await self._find_row(user_id, assessment_id)
        if row.status != STATUS_COMPLETED:
            raise Conflict("评估还没有提交，暂时没有结果")
        return await self._result_for(row)

    # ------------------------------------------------------------------ 写入

    async def create(self, user_id: str, draft: AssessmentDraft) -> Assessment:
        """创建草稿评估（HTTP 路径；自己提交事务）。"""
        assessment = await self.create_without_commit(user_id, draft)
        await self._session.commit()
        return assessment

    async def create_without_commit(
        self,
        user_id: str,
        draft: AssessmentDraft,
        *,
        sources: Sequence[dict[str, Any] | None] | None = None,
    ) -> Assessment:
        """按同一套规则创建评估，但把提交留给调用方。

        ``sources`` 与 ``draft.questions`` 一一对应，用于记录题目的原文依据；
        HTTP 创建不传，因此接口契约不变。
        """
        title = _require_title(draft.title)
        description = _optional_text(draft.description, "评估说明")
        kind = _require_kind(draft.kind)
        await self._assert_project_owned(user_id, draft.project_id)
        node_ids = _unique(draft.knowledge_node_ids)
        await self._assert_nodes_in_project(user_id, draft.project_id, node_ids)
        questions = _validate_questions(draft.questions)

        now = utc_now()
        row = AssessmentRow(
            user_id=user_id,
            project_id=draft.project_id,
            title=title,
            description=description,
            kind=kind,
            status=STATUS_DRAFT,
            score=None,
            max_score=None,
            created_at=now,
            updated_at=now,
            completed_at=None,
        )
        self._session.add(row)
        await self._session.flush()
        await self._replace_questions(row.id, questions, sources)
        await self._replace_nodes(row.id, node_ids)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="assessment",
            title=f"创建了评估「{row.title}」",
            detail=f"{len(questions)} 道题 · 覆盖 {len(node_ids)} 个知识点",
            project_id=row.project_id,
            related_id=row.id,
        )
        return (await self._with_relations([row]))[0]

    async def update(self, user_id: str, assessment_id: str, patch: AssessmentPatch) -> Assessment:
        """更新草稿评估。已提交的评估不可编辑。"""
        row = await self._find_row(user_id, assessment_id)
        self._assert_draft(row)
        before_nodes = (await _node_ids_for(self._session, [row.id])).get(row.id, ())
        before_questions = tuple(
            (
                question.kind,
                question.prompt,
                question.options,
                question.correct_index,
                question.points,
            )
            for question in await self._question_rows(row.id)
        )
        before = (row.title, row.description, row.kind, before_nodes, before_questions)

        if patch.title is not None:
            row.title = _require_title(patch.title)
        if patch.description is not None:
            row.description = _optional_text(patch.description, "评估说明")
        if patch.kind is not None:
            row.kind = _require_kind(patch.kind)
        if patch.knowledge_node_ids is not None:
            node_ids = _unique(patch.knowledge_node_ids)
            await self._assert_nodes_in_project(user_id, row.project_id, node_ids)
            await self._replace_nodes(row.id, node_ids)
        if patch.questions is not None:
            questions = _validate_questions(patch.questions)
            await self._replace_questions(row.id, questions)

        row.updated_at = next_updated_at(row.updated_at)
        after_nodes = (await _node_ids_for(self._session, [row.id])).get(row.id, ())
        after_questions = tuple(
            (
                question.kind,
                question.prompt,
                question.options,
                question.correct_index,
                question.points,
            )
            for question in await self._question_rows(row.id)
        )
        after = (row.title, row.description, row.kind, after_nodes, after_questions)
        if before != after:
            await record_activity(
                self._session,
                user_id=user_id,
                kind="assessment",
                title=f"更新了评估「{row.title}」",
                detail="评估信息或题目已更新",
                project_id=row.project_id,
                related_id=row.id,
            )
        await self._session.commit()
        return (await self._with_relations([row]))[0]

    async def delete(self, user_id: str, assessment_id: str) -> None:
        """删除评估及其题目、作答与知识点关联。"""
        row = await self._find_row(user_id, assessment_id)
        # Hold the assessment row while detaching bank snapshots and deleting
        # children, so a concurrent collection waits and then finds it gone.
        await self._session.execute(
            select(AssessmentRow.id)
            .where(
                AssessmentRow.id == assessment_id,
                AssessmentRow.user_id == user_id,
            )
            .with_for_update()
        )
        await record_activity(
            self._session,
            user_id=user_id,
            kind="assessment",
            title=f"删除了评估「{row.title}」",
            detail="评估、题目与作答记录一并删除，相关知识点会失去这条证据",
            project_id=row.project_id,
            related_id=row.id,
        )
        await detach_question_bank_from_assessment(self._session, row.id)
        await _delete_children(self._session, [row.id])
        await self._session.delete(row)
        await self._session.commit()

    async def submit(
        self,
        user_id: str,
        assessment_id: str,
        answers: Sequence[AssessmentAnswerDraft],
    ) -> AssessmentResult:
        """提交作答：每题恰好一次，按正确与否计分，写结果并冻结评估。"""
        row = await self._find_row(user_id, assessment_id)
        self._assert_draft(row)

        questions = await self._question_rows(assessment_id)
        by_id = {question.id: question for question in questions}
        selections: dict[str, int] = {}
        for answer in answers:
            if answer.question_id not in by_id:
                raise InvalidInput("作答里包含不属于本次评估的题目")
            if answer.question_id in selections:
                raise InvalidInput("同一道题只能作答一次")
            question = by_id[answer.question_id]
            if not (0 <= answer.selected_index < len(question.options)):
                raise InvalidInput(f"第 {question.position} 题：选项不在范围内")
            selections[answer.question_id] = answer.selected_index

        if set(selections) != set(by_id):
            raise InvalidInput("需要回答全部题目后才能提交")

        now = utc_now()
        awarded = 0
        possible = 0
        for question in questions:
            selected = selections[question.id]
            is_correct = grade_single_choice(
                question.correct_index,
                selected,
                len(question.options),
                position=question.position,
            )
            points_awarded = question.points if is_correct else 0
            awarded += points_awarded
            possible += question.points
            self._session.add(
                AssessmentAnswerRow(
                    assessment_id=row.id,
                    question_id=question.id,
                    selected_index=selected,
                    is_correct=is_correct,
                    points_awarded=points_awarded,
                    answered_at=now,
                )
            )

        row.score = awarded
        row.max_score = possible
        row.status = STATUS_COMPLETED
        row.completed_at = now
        row.updated_at = next_updated_at(row.updated_at)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="assessment",
            title=f"完成了评估「{row.title}」",
            detail="作答已提交，结果已记录为学习证据",
            outcome=f"得分 {awarded} / {possible}",
            project_id=row.project_id,
            related_id=row.id,
        )
        await self._session.commit()
        return await self._result_for(row)

    # ------------------------------------------------------------------ 内部

    async def _find_row(self, user_id: str, assessment_id: str) -> AssessmentRow:
        result = await self._session.execute(
            select(AssessmentRow).where(
                AssessmentRow.id == assessment_id,
                AssessmentRow.user_id == user_id,
            )
        )
        row = result.scalar_one_or_none()
        if row is None:
            raise ResourceNotFound("评估不存在")
        return row

    @staticmethod
    def _assert_draft(row: AssessmentRow) -> None:
        if row.status != STATUS_DRAFT:
            raise Conflict("评估已经提交，不能再修改或重复提交")

    async def _assert_project_owned(self, user_id: str, project_id: str) -> None:
        found = await self._session.scalar(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
        )
        if found is None:
            raise ResourceNotFound("学习项目不存在")

    async def _assert_nodes_in_project(
        self, user_id: str, project_id: str, node_ids: Sequence[str]
    ) -> None:
        """知识点必须存在（当前账号）且属于评估的项目。"""
        if not node_ids:
            return
        rows = (
            await self._session.execute(
                select(KnowledgeNodeRow.id, KnowledgeChapterRow.project_id)
                .join(KnowledgeChapterRow, KnowledgeChapterRow.id == KnowledgeNodeRow.chapter_id)
                .where(
                    KnowledgeNodeRow.id.in_(node_ids),
                    KnowledgeChapterRow.user_id == user_id,
                )
            )
        ).all()
        found = {node_id for node_id, _ in rows}
        if found != set(node_ids):
            raise ResourceNotFound("知识点不存在")
        if any(project != project_id for _, project in rows):
            raise InvalidInput("知识点不属于该学习项目")

    async def _question_rows(self, assessment_id: str) -> list[AssessmentQuestion]:
        rows = (
            await self._session.scalars(
                select(AssessmentQuestionRow)
                .where(AssessmentQuestionRow.assessment_id == assessment_id)
                .order_by(AssessmentQuestionRow.position, AssessmentQuestionRow.id)
            )
        ).all()
        return [
            AssessmentQuestion(
                id=row.id,
                position=row.position,
                kind=row.kind,
                prompt=row.prompt,
                options=tuple(str(option) for option in row.options),
                correct_index=row.correct_index,
                points=row.points,
                explanation=row.explanation,
                source=row.source if isinstance(row.source, dict) else None,
            )
            for row in rows
        ]

    async def _replace_questions(
        self,
        assessment_id: str,
        questions: Sequence[QuestionDraft],
        sources: Sequence[dict[str, Any] | None] | None = None,
    ) -> None:
        """草稿里全量替换题目。位置按传入顺序重新编号。

        先删旧的：草稿还没有作答，直接替换不会丢失记录；不删就会出现
        「旧题还在、新题又加了一遍」的情况。
        """
        await self._session.execute(
            delete(AssessmentQuestionRow).where(
                AssessmentQuestionRow.assessment_id == assessment_id
            )
        )
        if sources is not None and len(sources) != len(questions):
            raise InvalidInput("题目来源数量与题目数量不一致")
        # 题号从 1 开始：它会直接出现在题干前缀（「第 1 题」），0 起始会在
        # 界面上显示成「第 0 题」。
        for offset, draft in enumerate(questions):
            self._session.add(
                AssessmentQuestionRow(
                    assessment_id=assessment_id,
                    position=offset + 1,
                    kind=draft.kind,
                    prompt=draft.prompt,
                    options=list(draft.options),
                    correct_index=draft.correct_index,
                    points=draft.points,
                    explanation=draft.explanation,
                    source=None if sources is None else sources[offset],
                )
            )

    async def _replace_nodes(self, assessment_id: str, node_ids: Sequence[str]) -> None:
        await self._session.execute(
            delete(AssessmentNodeRow).where(AssessmentNodeRow.assessment_id == assessment_id)
        )
        for node_id in node_ids:
            self._session.add(AssessmentNodeRow(assessment_id=assessment_id, node_id=node_id))

    async def _result_for(self, row: AssessmentRow) -> AssessmentResult:
        assessment = (await self._with_relations([row]))[0]
        questions = await self._question_rows(row.id)
        linked = await linked_resource_ids(self._session, row.user_id, row.project_id)
        answers = {
            answer.question_id: answer
            for answer in (
                await self._session.scalars(
                    select(AssessmentAnswerRow).where(AssessmentAnswerRow.assessment_id == row.id)
                )
            ).all()
        }
        results: list[QuestionResult] = []
        for question in questions:
            answer = answers.get(question.id)
            if answer is None:
                # 已完成的评估必然有全部作答；这里按异常处理，不伪造结果。
                raise InvalidInput("评估的作答记录不完整，无法给出结果")
            results.append(
                QuestionResult(
                    question_id=question.id,
                    position=question.position,
                    kind=question.kind,
                    prompt=question.prompt,
                    options=question.options,
                    correct_index=question.correct_index,
                    selected_index=answer.selected_index,
                    is_correct=answer.is_correct,
                    points=question.points,
                    points_awarded=answer.points_awarded,
                    explanation=question.explanation,
                    source=await sanitize_source_verified(
                        self._session, row.user_id, row.project_id, question.source, linked
                    ),
                )
            )
        return AssessmentResult(assessment=assessment, questions=tuple(results))

    async def _with_relations(self, rows: Sequence[AssessmentRow]) -> list[Assessment]:
        ids = [row.id for row in rows]
        node_ids = await _node_ids_for(self._session, ids)
        counts = await _question_counts(self._session, ids)
        return [
            Assessment(
                id=row.id,
                user_id=row.user_id,
                project_id=row.project_id,
                title=row.title,
                description=row.description,
                kind=row.kind,
                status=row.status,
                score=row.score,
                max_score=row.max_score,
                knowledge_node_ids=node_ids.get(row.id, ()),
                question_count=counts.get(row.id, 0),
                created_at=row.created_at,
                updated_at=row.updated_at,
                completed_at=row.completed_at,
            )
            for row in rows
        ]


async def _node_ids_for(
    session: AsyncSession, assessment_ids: Sequence[str]
) -> dict[str, tuple[str, ...]]:
    if not assessment_ids:
        return {}
    rows = (
        await session.execute(
            select(AssessmentNodeRow.assessment_id, AssessmentNodeRow.node_id)
            .where(AssessmentNodeRow.assessment_id.in_(assessment_ids))
            .order_by(AssessmentNodeRow.node_id)
        )
    ).all()
    grouped: dict[str, list[str]] = defaultdict(list)
    for assessment_id, node_id in rows:
        grouped[assessment_id].append(node_id)
    return {key: tuple(values) for key, values in grouped.items()}


async def _question_counts(session: AsyncSession, assessment_ids: Sequence[str]) -> dict[str, int]:
    if not assessment_ids:
        return {}
    rows = (
        await session.execute(
            select(AssessmentQuestionRow.assessment_id, func.count())
            .where(AssessmentQuestionRow.assessment_id.in_(assessment_ids))
            .group_by(AssessmentQuestionRow.assessment_id)
        )
    ).all()
    return {assessment_id: int(count) for assessment_id, count in rows}


async def _delete_children(session: AsyncSession, assessment_ids: Sequence[str]) -> None:
    """删除评估的子记录。SQLite 不启用外键级联，这里显式删除。"""
    if not assessment_ids:
        return
    await session.execute(
        delete(AssessmentAnswerRow).where(AssessmentAnswerRow.assessment_id.in_(assessment_ids))
    )
    await session.execute(
        delete(AssessmentQuestionRow).where(AssessmentQuestionRow.assessment_id.in_(assessment_ids))
    )
    await session.execute(
        delete(AssessmentNodeRow).where(AssessmentNodeRow.assessment_id.in_(assessment_ids))
    )


async def assessment_ids_for_project(session: AsyncSession, project_id: str) -> tuple[str, ...]:
    """项目下的评估 id（按 id 排序），供项目关系派生使用。"""
    return tuple(
        (
            await session.scalars(
                select(AssessmentRow.id)
                .where(AssessmentRow.project_id == project_id)
                .order_by(AssessmentRow.id)
            )
        ).all()
    )


async def delete_assessments_for_project(session: AsyncSession, project_id: str) -> None:
    """删除项目下的全部评估与子记录（删除项目时调用）。"""
    ids = list(
        (
            await session.scalars(
                select(AssessmentRow.id).where(AssessmentRow.project_id == project_id)
            )
        ).all()
    )
    if not ids:
        return
    await _delete_children(session, ids)
    await session.execute(delete(AssessmentRow).where(AssessmentRow.id.in_(ids)))


async def delete_assessment_links_for_nodes(session: AsyncSession, node_ids: Sequence[str]) -> None:
    """删除一批知识点与评估的关联（删除节点 / 章节时调用）。评估本身保留。"""
    if not node_ids:
        return
    await session.execute(delete(AssessmentNodeRow).where(AssessmentNodeRow.node_id.in_(node_ids)))
