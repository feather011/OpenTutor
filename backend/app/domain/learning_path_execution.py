"""Read-only execution projection for an applied learning path.

The projection never writes. It resolves the applied record mapping to current
project rows, reports task/practice/assessment facts separately, and tolerates
records deleted or unlinked after application. See
``openspec/changes/learning-path-execution-evidence/design.md``.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput, ResourceNotFound
from app.domain.assessments import STATUS_COMPLETED
from app.domain.evidence import Mastery, mastery_by_node
from app.domain.percentages import percent_half_up
from app.models.assessment import AssessmentNodeRow, AssessmentRow
from app.models.knowledge import KnowledgeChapterRow, KnowledgeNodeRow
from app.models.learning_path import LearningPathArtifactRow, LearningPathDraftRow
from app.models.learning_project import LearningProjectRow
from app.models.plan_entry import PlanEntryRow
from app.models.question_bank import (
    QuestionBankAttemptRow,
    QuestionBankItemNodeRow,
    QuestionBankItemRow,
)
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow
from app.models.task import TaskRow

__all__ = [
    "MASTERY_REVIEW_THRESHOLD",
    "ExecutionAssessment",
    "ExecutionEvidence",
    "ExecutionNode",
    "ExecutionPlanEntry",
    "ExecutionPractice",
    "ExecutionResource",
    "ExecutionStep",
    "ExecutionSuggestion",
    "ExecutionTask",
    "ExecutionView",
    "LearningPathExecutionService",
    "suggest_next_steps",
]

#: Below this percentage the review suggestion is produced. Mirrors the
#: "learning" level threshold in ``app.domain.evidence``.
MASTERY_REVIEW_THRESHOLD = 60

EntityState = Literal["available", "deleted", "moved", "out-of-project", "removed"]


@dataclass(frozen=True)
class ExecutionNode:
    id: str
    state: EntityState
    title: str
    objective: str
    chapter_id: str | None
    chapter_title: str | None


@dataclass(frozen=True)
class ExecutionTask:
    id: str
    state: EntityState
    title: str
    status: str | None
    completed_at: datetime | None


@dataclass(frozen=True)
class ExecutionPlanEntry:
    id: str | None
    state: EntityState
    planned_date: date | None


@dataclass(frozen=True)
class ExecutionResource:
    id: str
    state: EntityState
    title: str


@dataclass(frozen=True)
class ExecutionAssessment:
    id: str
    title: str
    score: int
    max_score: int
    percent: int
    completed_at: datetime
    covered_node_count: int
    shared: bool


@dataclass(frozen=True)
class ExecutionPracticeItem:
    id: str
    prompt: str
    attempt_count: int
    correct_attempt_count: int
    last_answered_at: datetime
    last_correct: bool


@dataclass(frozen=True)
class ExecutionPractice:
    item_count: int
    attempt_count: int
    correct_attempt_count: int
    last_answered_at: datetime | None
    last_correct: bool | None
    items: tuple[ExecutionPracticeItem, ...] = ()


@dataclass(frozen=True)
class ExecutionEvidence:
    state: Literal["recorded", "not-assessed", "node-missing"]
    mastery: Mastery | None
    display: Literal["node", "aggregate-with-shared"] | None
    assessments: tuple[ExecutionAssessment, ...]
    practice: ExecutionPractice


@dataclass(frozen=True)
class ExecutionStep:
    step_id: str
    position: int
    title: str
    objective: str
    estimated_minutes: int
    original_planned_date: date | None
    current_planned_date: date | None
    node: ExecutionNode | None
    task: ExecutionTask | None
    plan_entry: ExecutionPlanEntry | None
    resources: tuple[ExecutionResource, ...]
    evidence: ExecutionEvidence


@dataclass(frozen=True)
class ExecutionSuggestion:
    code: str
    step_id: str
    reason: str


@dataclass(frozen=True)
class ExecutionView:
    draft_id: str
    project_id: str
    goal: str
    applied_version: int | None
    applied_at: datetime | None
    steps: tuple[ExecutionStep, ...]
    suggestions: tuple[ExecutionSuggestion, ...]


def _iso_date(value: date | None) -> str:
    return value.isoformat() if value is not None else "未安排"


def suggest_next_steps(
    steps: tuple[ExecutionStep, ...], today: date, *, limit: int = 5
) -> tuple[ExecutionSuggestion, ...]:
    """Deterministic, read-only suggestions from already assembled facts."""

    suggestions: list[ExecutionSuggestion] = []
    for step in steps:
        if len(suggestions) >= limit:
            break
        unavailable = [
            resource.title
            for resource in step.resources
            if resource.state in {"deleted", "out-of-project"}
        ]
        if unavailable:
            labels = "、".join(f"「{title}」" for title in unavailable)
            suggestions.append(
                ExecutionSuggestion(
                    code="resource-unavailable",
                    step_id=step.step_id,
                    reason=f"资料来源 {labels} 已删除或不再属于本项目，先恢复资料再学习。",
                )
            )
        if step.task is None or step.task.state == "deleted":
            suggestions.append(
                ExecutionSuggestion(
                    code="task-unavailable",
                    step_id=step.step_id,
                    reason="该步骤的任务已删除，无法记录完成状态。",
                )
            )
        elif (
            step.task.status != "done"
            and step.current_planned_date is not None
            and step.current_planned_date <= today
        ):
            suggestions.append(
                ExecutionSuggestion(
                    code="due",
                    step_id=step.step_id,
                    reason=(
                        f"当前计划日期为 {_iso_date(step.current_planned_date)}，任务仍未完成。"
                    ),
                )
            )
        if step.evidence.state == "node-missing":
            continue
        if (
            step.task is not None
            and step.task.status == "done"
            and step.evidence.state == "not-assessed"
        ):
            completed = (
                step.task.completed_at.isoformat()
                if step.task.completed_at is not None
                else "已完成"
            )
            suggestions.append(
                ExecutionSuggestion(
                    code="completed-without-evidence",
                    step_id=step.step_id,
                    reason=f"任务已于 {completed} 完成，但关联知识点尚未评估。",
                )
            )
        if (
            step.evidence.mastery is not None
            and step.evidence.mastery.percent < MASTERY_REVIEW_THRESHOLD
        ):
            mastery = step.evidence.mastery
            awarded = sum(item.score for item in step.evidence.assessments)
            possible = sum(item.max_score for item in step.evidence.assessments)
            if possible > 0:
                basis = f"关联评估汇总为 {awarded}/{possible} 分（{mastery.percent}%）"
            else:
                basis = f"关联评估汇总为 {mastery.percent}%"
            if step.evidence.display == "aggregate-with-shared":
                basis += "，包含覆盖多个知识点的整份评估成绩"
            suggestions.append(
                ExecutionSuggestion(
                    code="review-below-threshold",
                    step_id=step.step_id,
                    reason=f"{basis}，低于掌握阈值，建议复习。",
                )
            )
    return tuple(suggestions[:limit])


async def _begin_read_snapshot(session: AsyncSession) -> None:
    """Start a database-level snapshot before the first business query.

    ``SERIALIZABLE`` is understood by both SQLite and PostgreSQL, so this
    module does not branch on the dialect. pysqlite does not start a
    transaction for a plain SELECT, so an explicit ``BEGIN`` is issued; on
    PostgreSQL it is a no-op inside the transaction SQLAlchemy already began.
    Both statements must run before any business query in the session.
    """

    await session.connection(
        execution_options={
            "isolation_level": "SERIALIZABLE",
            "postgresql_readonly": True,
        }
    )
    await session.execute(text("BEGIN"))


class LearningPathExecutionService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def load(self, user_id: str, draft_id: str, *, today: date) -> ExecutionView:
        await _begin_read_snapshot(self._session)

        draft = await self._session.scalar(
            select(LearningPathDraftRow).where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
            )
        )
        if draft is None:
            raise ResourceNotFound("学习路径草稿不存在")
        if draft.status != "applied":
            raise InvalidInput("学习路径尚未应用")
        project = await self._session.scalar(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id == draft.project_id,
                LearningProjectRow.user_id == user_id,
            )
        )
        if project is None:
            raise ResourceNotFound("学习项目不存在")

        steps = list(draft.steps or ())
        artifacts = list(
            (
                await self._session.scalars(
                    select(LearningPathArtifactRow).where(
                        LearningPathArtifactRow.draft_id == draft.id,
                        LearningPathArtifactRow.user_id == user_id,
                    )
                )
            ).all()
        )
        by_step: dict[str, dict[str, list[str]]] = {}
        for artifact in artifacts:
            by_step.setdefault(artifact.step_id, {}).setdefault(artifact.entity_kind, []).append(
                artifact.entity_id
            )

        node_ids: list[str] = []
        task_ids: list[str] = []
        resource_ids: list[str] = []
        for step in steps:
            step_id = str(step.get("id", ""))
            mapping = by_step.get(step_id, {})
            node_ids.extend(mapping.get("knowledge_node", ()))
            task_ids.extend(mapping.get("task", ()))
            resource_ids.extend(mapping.get("resource", ()))
        # Applied result is the frozen mapping; artifacts carry per-step
        # resources, while node/task/plan IDs also exist in the snapshot.
        applied = draft.applied_result if isinstance(draft.applied_result, dict) else {}
        for kind in ("node", "task"):
            values = applied.get("nodeIds" if kind == "node" else "taskIds")
            if isinstance(values, dict):
                for value in values.values():
                    if isinstance(value, str):
                        (node_ids if kind == "node" else task_ids).append(value)

        nodes = await self._load_nodes(user_id, draft.project_id, node_ids)
        tasks = await self._load_tasks(user_id, draft.project_id, task_ids)
        plans = await self._load_plans(user_id, task_ids)
        resources = await self._load_resources(user_id, draft.project_id, resource_ids)
        mastery = await mastery_by_node(self._session, list(nodes))
        assessments = await self._load_assessments(user_id, draft.project_id, list(nodes))
        practice = await self._load_practice(user_id, draft.project_id, list(nodes))

        applied_chapter_id = (
            applied.get("chapterId") if isinstance(applied.get("chapterId"), str) else None
        )
        assembled: list[ExecutionStep] = []
        for position, step in enumerate(steps):
            step_id = str(step.get("id", ""))
            mapping = by_step.get(step_id, {})
            step_node_ids: list[str] | tuple[str, ...] = mapping.get("knowledge_node", ())
            if not step_node_ids and isinstance(applied.get("nodeIds"), dict):
                value = applied["nodeIds"].get(step_id)
                if isinstance(value, str):
                    step_node_ids = (value,)
            node_id = step_node_ids[0] if step_node_ids else None
            node = nodes.get(node_id) if node_id else None
            if node is None and node_id:
                node = ExecutionNode(
                    id=node_id,
                    state="deleted",
                    title="",
                    objective="",
                    chapter_id=None,
                    chapter_title=None,
                )
            if (
                node is not None
                and node.state == "available"
                and applied_chapter_id is not None
                and node.chapter_id != applied_chapter_id
            ):
                node = ExecutionNode(
                    id=node.id,
                    state="moved",
                    title=node.title,
                    objective=node.objective,
                    chapter_id=node.chapter_id,
                    chapter_title=node.chapter_title,
                )
            task_id = mapping.get("task", [None])[0] if mapping.get("task") else None
            if task_id is None and isinstance(applied.get("taskIds"), dict):
                value = applied["taskIds"].get(step_id)
                task_id = value if isinstance(value, str) else None
            task = tasks.get(task_id) if task_id else None
            if task is None and task_id:
                task = ExecutionTask(
                    id=task_id,
                    state="deleted",
                    title="",
                    status=None,
                    completed_at=None,
                )
            step_resources = tuple(
                resources.get(
                    resource_id,
                    ExecutionResource(
                        id=resource_id,
                        state="deleted",
                        title="",
                    ),
                )
                for resource_id in mapping.get("resource", ())
            )
            current_plan = plans.get(task_id) if task_id else None
            node_evidence = (
                self._evidence_for(
                    node,
                    mastery.get(node.id) if node else None,
                    assessments.get(node.id, ()) if node else (),
                    practice.get(node.id) if node else None,
                )
                if node is not None
                else ExecutionEvidence(
                    state="node-missing",
                    mastery=None,
                    display=None,
                    assessments=(),
                    practice=ExecutionPractice(0, 0, 0, None, None),
                )
            )
            original = step.get("plannedDate")
            original_date = date.fromisoformat(str(original)) if isinstance(original, str) else None
            assembled.append(
                ExecutionStep(
                    step_id=step_id,
                    position=position,
                    title=str(step.get("title", "")),
                    objective=str(step.get("objective", "")),
                    estimated_minutes=int(step.get("estimatedMinutes", 0) or 0),
                    original_planned_date=original_date,
                    current_planned_date=(
                        current_plan.planned_date if current_plan is not None else None
                    ),
                    node=node,
                    task=task,
                    plan_entry=(
                        ExecutionPlanEntry(
                            id=current_plan.id,
                            state="available",
                            planned_date=current_plan.planned_date,
                        )
                        if current_plan is not None
                        else ExecutionPlanEntry(
                            id=mapping.get("plan_entry", [None])[0]
                            if mapping.get("plan_entry")
                            else None,
                            state="removed",
                            planned_date=None,
                        )
                    ),
                    resources=step_resources,
                    evidence=node_evidence,
                )
            )

        return ExecutionView(
            draft_id=draft.id,
            project_id=draft.project_id,
            goal=draft.goal,
            applied_version=draft.applied_version,
            applied_at=draft.applied_at,
            steps=tuple(assembled),
            suggestions=suggest_next_steps(tuple(assembled), today),
        )

    @staticmethod
    def _evidence_for(
        node: ExecutionNode,
        mastery: Mastery | None,
        assessments: tuple[ExecutionAssessment, ...],
        practice: ExecutionPractice | None,
    ) -> ExecutionEvidence:
        empty_practice = ExecutionPractice(0, 0, 0, None, None)
        if node.state == "deleted":
            return ExecutionEvidence(
                state="node-missing",
                mastery=None,
                display=None,
                assessments=(),
                practice=empty_practice,
            )
        if mastery is None:
            return ExecutionEvidence(
                state="not-assessed",
                mastery=None,
                display=None,
                assessments=assessments,
                practice=practice or empty_practice,
            )
        display: Literal["node", "aggregate-with-shared"] = (
            "aggregate-with-shared" if any(item.shared for item in assessments) else "node"
        )
        return ExecutionEvidence(
            state="recorded",
            mastery=mastery,
            display=display,
            assessments=assessments,
            practice=practice or empty_practice,
        )

    async def _load_nodes(
        self, user_id: str, project_id: str, ids: list[str]
    ) -> dict[str, ExecutionNode]:
        unique = list(dict.fromkeys(ids))
        if not unique:
            return {}
        rows = (
            await self._session.execute(
                select(KnowledgeNodeRow, KnowledgeChapterRow)
                .join(KnowledgeChapterRow, KnowledgeChapterRow.id == KnowledgeNodeRow.chapter_id)
                .where(
                    KnowledgeNodeRow.id.in_(unique),
                    KnowledgeChapterRow.user_id == user_id,
                    KnowledgeChapterRow.project_id == project_id,
                )
            )
        ).all()
        return {
            node.id: ExecutionNode(
                id=node.id,
                state="available",
                title=node.title,
                objective=node.objective,
                chapter_id=chapter.id,
                chapter_title=chapter.title,
            )
            for node, chapter in rows
        }

    async def _load_tasks(
        self, user_id: str, project_id: str, ids: list[str]
    ) -> dict[str, ExecutionTask]:
        unique = list(dict.fromkeys(ids))
        if not unique:
            return {}
        rows = (
            await self._session.scalars(
                select(TaskRow).where(
                    TaskRow.id.in_(unique),
                    TaskRow.user_id == user_id,
                    TaskRow.project_id == project_id,
                )
            )
        ).all()
        return {
            row.id: ExecutionTask(
                id=row.id,
                state="available",
                title=row.title,
                status=row.status,
                completed_at=row.completed_at,
            )
            for row in rows
        }

    async def _load_plans(self, user_id: str, task_ids: list[str]) -> dict[str, PlanEntryRow]:
        unique = list(dict.fromkeys(task_ids))
        if not unique:
            return {}
        rows = (
            await self._session.scalars(
                select(PlanEntryRow).where(
                    PlanEntryRow.task_id.in_(unique),
                    PlanEntryRow.user_id == user_id,
                )
            )
        ).all()
        return {row.task_id: row for row in rows}

    async def _load_resources(
        self, user_id: str, project_id: str, ids: list[str]
    ) -> dict[str, ExecutionResource]:
        unique = list(dict.fromkeys(ids))
        if not unique:
            return {}
        rows = (
            await self._session.scalars(
                select(ResourceRow).where(
                    ResourceRow.id.in_(unique),
                    ResourceRow.user_id == user_id,
                )
            )
        ).all()
        linked = set(
            (
                await self._session.scalars(
                    select(ResourceProjectRow.resource_id).where(
                        ResourceProjectRow.resource_id.in_(unique),
                        ResourceProjectRow.project_id == project_id,
                    )
                )
            ).all()
        )
        return {
            row.id: ExecutionResource(
                id=row.id,
                state="available" if row.id in linked else "out-of-project",
                title=row.title,
            )
            for row in rows
        }

    async def _load_assessments(
        self, user_id: str, project_id: str, node_ids: list[str]
    ) -> dict[str, tuple[ExecutionAssessment, ...]]:
        if not node_ids:
            return {}
        rows = (
            await self._session.execute(
                select(
                    AssessmentNodeRow.node_id,
                    AssessmentRow.id,
                    AssessmentRow.title,
                    AssessmentRow.score,
                    AssessmentRow.max_score,
                    AssessmentRow.completed_at,
                )
                .join(AssessmentRow, AssessmentRow.id == AssessmentNodeRow.assessment_id)
                .where(
                    AssessmentNodeRow.node_id.in_(node_ids),
                    AssessmentRow.user_id == user_id,
                    AssessmentRow.project_id == project_id,
                    AssessmentRow.status == STATUS_COMPLETED,
                    AssessmentRow.score.is_not(None),
                    AssessmentRow.max_score.is_not(None),
                    AssessmentRow.max_score > 0,
                )
                .order_by(AssessmentRow.completed_at, AssessmentRow.id)
            )
        ).all()
        assessment_ids = list(dict.fromkeys(row[1] for row in rows))
        counts: dict[str, int] = {}
        if assessment_ids:
            count_rows = (
                await self._session.execute(
                    select(AssessmentNodeRow.assessment_id, func.count())
                    .where(AssessmentNodeRow.assessment_id.in_(assessment_ids))
                    .group_by(AssessmentNodeRow.assessment_id)
                )
            ).all()
            counts = {assessment_id: int(count) for assessment_id, count in count_rows}

        grouped: dict[str, list[ExecutionAssessment]] = {}
        for node_id, assessment_id, title, score, max_score, completed_at in rows:
            if completed_at is None or score is None or max_score is None:
                continue
            covered = counts.get(assessment_id, 1)
            grouped.setdefault(node_id, []).append(
                ExecutionAssessment(
                    id=assessment_id,
                    title=title,
                    score=score,
                    max_score=max_score,
                    percent=percent_half_up(score, max_score),
                    completed_at=completed_at,
                    covered_node_count=covered,
                    shared=covered > 1,
                )
            )
        return {node_id: tuple(items) for node_id, items in grouped.items()}

    async def _load_practice(
        self, user_id: str, project_id: str, node_ids: list[str]
    ) -> dict[str, ExecutionPractice]:
        if not node_ids:
            return {}
        item_rows = (
            await self._session.execute(
                select(QuestionBankItemNodeRow.node_id, QuestionBankItemRow.id)
                .join(
                    QuestionBankItemRow,
                    QuestionBankItemRow.id == QuestionBankItemNodeRow.bank_item_id,
                )
                .where(
                    QuestionBankItemNodeRow.node_id.in_(node_ids),
                    QuestionBankItemRow.user_id == user_id,
                    QuestionBankItemRow.project_id == project_id,
                )
            )
        ).all()
        if not item_rows:
            return {}
        nodes_by_item: dict[str, list[str]] = {}
        item_ids: list[str] = []
        for node_id, item_id in item_rows:
            nodes_by_item.setdefault(item_id, []).append(node_id)
            item_ids.append(item_id)
        attempts = (
            await self._session.scalars(
                select(QuestionBankAttemptRow)
                .where(
                    QuestionBankAttemptRow.bank_item_id.in_(list(dict.fromkeys(item_ids))),
                    QuestionBankAttemptRow.user_id == user_id,
                )
                .order_by(
                    QuestionBankAttemptRow.answered_at,
                    QuestionBankAttemptRow.id,
                )
            )
        ).all()
        attempts_by_item: dict[str, list[QuestionBankAttemptRow]] = {}
        for attempt in attempts:
            attempts_by_item.setdefault(attempt.bank_item_id, []).append(attempt)
        prompts = {
            row.id: row.prompt
            for row in (
                await self._session.scalars(
                    select(QuestionBankItemRow).where(
                        QuestionBankItemRow.id.in_(list(dict.fromkeys(item_ids))),
                        QuestionBankItemRow.user_id == user_id,
                        QuestionBankItemRow.project_id == project_id,
                    )
                )
            ).all()
        }

        result: dict[str, ExecutionPractice] = {}
        for item_id, item_node_ids in nodes_by_item.items():
            item_attempts = attempts_by_item.get(item_id, [])
            if not item_attempts or item_id not in prompts:
                continue
            last = item_attempts[-1]
            item_view = ExecutionPracticeItem(
                id=item_id,
                prompt=prompts[item_id],
                attempt_count=len(item_attempts),
                correct_attempt_count=sum(1 for attempt in item_attempts if attempt.is_correct),
                last_answered_at=last.answered_at,
                last_correct=last.is_correct,
            )
            for node_id in item_node_ids:
                previous = result.get(node_id)
                result[node_id] = ExecutionPractice(
                    item_count=(previous.item_count + 1 if previous else 1),
                    attempt_count=(
                        (previous.attempt_count if previous else 0) + len(item_attempts)
                    ),
                    correct_attempt_count=(
                        (previous.correct_attempt_count if previous else 0)
                        + item_view.correct_attempt_count
                    ),
                    last_answered_at=(
                        max(previous.last_answered_at, last.answered_at)
                        if previous and previous.last_answered_at is not None
                        else last.answered_at
                    ),
                    last_correct=(
                        last.is_correct
                        if previous is None
                        or previous.last_answered_at is None
                        or last.answered_at >= previous.last_answered_at
                        else previous.last_correct
                    ),
                    items=(previous.items if previous else ()) + (item_view,),
                )
        return result
