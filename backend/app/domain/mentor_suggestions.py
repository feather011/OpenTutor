"""Read-only next-step suggestions for the mentor.

Candidates are derived from project tasks, review cycles, completed assessment
evidence and real learning-path task→node mappings. Nothing here writes.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import ensure_utc
from app.domain.knowledge import KnowledgeService
from app.domain.projects import ProjectService
from app.domain.question_bank import QuestionBankService
from app.domain.review_cycle import review_cycle_state
from app.domain.tasks import TaskService
from app.models.assessment import AssessmentNodeRow
from app.models.learning_path import LearningPathArtifactRow, LearningPathDraftRow

__all__ = [
    "MentorSuggestion",
    "MentorSuggestionResult",
    "MentorSuggestionService",
]

SuggestionTarget = Literal["review", "task", "knowledge_node"]
DateBasis = Literal["client", "server"]
_MASTERY_REVIEW_THRESHOLD = 60


@dataclass(frozen=True)
class MentorSuggestion:
    code: str
    target_type: SuggestionTarget
    target_id: str
    title: str
    reason: str
    facts: dict[str, Any]


@dataclass(frozen=True)
class MentorSuggestionResult:
    as_of: date
    date_basis: DateBasis
    items: tuple[MentorSuggestion, ...]
    truncated: bool
    empty_reason: str | None


def _local_date(value: datetime, zone: ZoneInfo) -> date:
    return ensure_utc(value).astimezone(zone).date()


class MentorSuggestionService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def suggest(
        self,
        user_id: str,
        project_id: str,
        *,
        as_of: date,
        date_basis: DateBasis = "server",
        timezone_name: str | None = None,
        limit: int = 3,
    ) -> MentorSuggestionResult:
        if not 1 <= limit <= 5:
            raise ValueError("limit 必须在 1..5")
        await ProjectService(self._session).get_project(user_id, project_id)
        zone = self._zone(timezone_name)
        tasks = await TaskService(self._session).list(user_id, project_id=project_id)
        task_by_id = {task.id: task for task in tasks}
        nodes = await KnowledgeService(self._session).list_nodes(user_id, project_id=project_id)
        node_by_id = {node.id: node for node in nodes}
        path_tasks = await self._path_task_nodes(user_id, project_id)
        assessments = await QuestionBankService(self._session).reviews_for_suggestions(
            user_id, project_id, on_or_before=as_of
        )

        review_overdue: list[MentorSuggestion] = []
        review_due: list[MentorSuggestion] = []
        for review in assessments:
            attempt_dates = [_local_date(value, zone) for value in review.attempt_dates]
            if review_cycle_state(review.planned_date, attempt_dates, as_of) != "due":
                continue
            last = (
                "上次答对"
                if review.last_correct is True
                else "上次答错"
                if review.last_correct is False
                else "尚无作答"
            )
            reason = (
                f"复习计划日期 {review.planned_date.isoformat()}，"
                f"{'已逾期' if review.planned_date < as_of else '今天到期'}；"
                f"{last}，累计 {len(review.attempt_dates)} 次。"
            )
            suggestion = MentorSuggestion(
                code=("review_overdue" if review.planned_date < as_of else "review_due"),
                target_type="review",
                target_id=review.id,
                title=review.prompt,
                reason=reason,
                facts={
                    "plannedDate": review.planned_date.isoformat(),
                    "attemptCount": len(review.attempt_dates),
                    "lastCorrect": review.last_correct,
                    "bankItemId": review.bank_item_id,
                },
            )
            (review_overdue if review.planned_date < as_of else review_due).append(suggestion)

        task_overdue: list[MentorSuggestion] = []
        task_due: list[MentorSuggestion] = []
        for task in tasks:
            if task.status == "done" or task.due_date is None or task.due_date > as_of:
                continue
            reason = (
                f"任务截止日期 {task.due_date.isoformat()}，"
                f"{'已逾期' if task.due_date < as_of else '今天到期'}；"
                f"当前状态 {task.status}。"
            )
            suggestion = MentorSuggestion(
                code="task_overdue" if task.due_date < as_of else "task_due",
                target_type="task",
                target_id=task.id,
                title=task.title,
                reason=reason,
                facts={
                    "dueDate": task.due_date.isoformat(),
                    "status": task.status,
                    "priority": task.priority,
                },
            )
            (task_overdue if task.due_date < as_of else task_due).append(suggestion)

        path_gaps: list[MentorSuggestion] = []
        for task_id, node_id in sorted(path_tasks.items()):
            path_task = task_by_id.get(task_id)
            node = node_by_id.get(node_id)
            if (
                path_task is None
                or node is None
                or path_task.status != "done"
                or node.mastery is not None
            ):
                continue
            completed = (
                path_task.completed_at.date().isoformat()
                if path_task.completed_at is not None
                else "已完成"
            )
            path_gaps.append(
                MentorSuggestion(
                    code="path_task_unassessed",
                    target_type="knowledge_node",
                    target_id=node.id,
                    title=node.title,
                    reason=(
                        f"任务「{path_task.title}」已于 {completed} 完成；"
                        f"关联知识点「{node.title}」尚未评估，不显示掌握度。"
                    ),
                    facts={
                        "taskId": path_task.id,
                        "nodeId": node.id,
                        "taskStatus": path_task.status,
                        "evidenceState": "not-assessed",
                    },
                )
            )

        mastery_low: list[MentorSuggestion] = []
        shared_counts = await self._shared_assessment_counts(
            [
                entry.assessment_id
                for node in nodes
                if node.mastery is not None
                for entry in node.mastery.evidence
            ]
        )
        for node in nodes:
            mastery = node.mastery
            if mastery is None or mastery.percent >= _MASTERY_REVIEW_THRESHOLD:
                continue
            evidence_ids = [entry.assessment_id for entry in mastery.evidence]
            shared = [
                assessment_id
                for assessment_id in evidence_ids
                if shared_counts.get(assessment_id, 0) > 1
            ]
            display = "aggregate-with-shared" if shared else "node"
            if shared:
                max_nodes = max(shared_counts[item] for item in shared)
                reason = (
                    f"关联评估汇总 {mastery.percent}%"
                    f"（{len(evidence_ids)} 条评估证据，其中包含覆盖 {max_nodes} 个知识点的"
                    "整份评估）；不是本知识点的独立成绩，建议复习。"
                )
            else:
                reason = (
                    f"节点级评估证据 {mastery.percent}%（{len(evidence_ids)} 条），"
                    "低于掌握阈值，建议复习。"
                )
            mastery_low.append(
                MentorSuggestion(
                    code="mastery_low",
                    target_type="knowledge_node",
                    target_id=node.id,
                    title=node.title,
                    reason=reason,
                    facts={
                        "percent": mastery.percent,
                        "evidenceCount": len(evidence_ids),
                        "masteryDisplay": display,
                        "sharedAssessmentCount": len(shared),
                    },
                )
            )

        ordered = [
            *sorted(review_overdue, key=lambda item: (item.facts["plannedDate"], item.target_id)),
            *sorted(review_due, key=lambda item: (item.facts["plannedDate"], item.target_id)),
            *sorted(task_overdue, key=lambda item: (item.facts["dueDate"], item.target_id)),
            *sorted(task_due, key=lambda item: (item.facts["dueDate"], item.target_id)),
            *sorted(path_gaps, key=lambda item: (item.title, item.target_id)),
            *sorted(mastery_low, key=lambda item: (item.facts["percent"], item.target_id)),
        ]
        selected = tuple(ordered[:limit])
        return MentorSuggestionResult(
            as_of=as_of,
            date_basis=date_basis,
            items=selected,
            truncated=len(ordered) > len(selected),
            empty_reason=(
                None if selected else "当前项目没有到期的复习、未完成任务或需要复习的评估证据。"
            ),
        )

    @staticmethod
    def _zone(name: str | None) -> ZoneInfo:
        if name:
            return ZoneInfo(name)
        return datetime.now(UTC).astimezone().tzinfo or UTC  # type: ignore[return-value]

    async def _path_task_nodes(self, user_id: str, project_id: str) -> dict[str, str]:
        draft_ids = select(LearningPathDraftRow.id).where(
            LearningPathDraftRow.user_id == user_id,
            LearningPathDraftRow.project_id == project_id,
        )
        rows = (
            await self._session.scalars(
                select(LearningPathArtifactRow).where(
                    LearningPathArtifactRow.user_id == user_id,
                    LearningPathArtifactRow.draft_id.in_(draft_ids),
                    LearningPathArtifactRow.entity_kind.in_(("task", "knowledge_node")),
                )
            )
        ).all()
        by_step: dict[tuple[str, str], dict[str, str]] = {}
        for row in rows:
            by_step.setdefault((row.draft_id, row.step_id), {})[row.entity_kind] = row.entity_id
        result: dict[str, str] = {}
        for mapping in by_step.values():
            task_id = mapping.get("task")
            node_id = mapping.get("knowledge_node")
            if task_id and node_id:
                result[task_id] = node_id
        return result

    async def _shared_assessment_counts(self, assessment_ids: list[str]) -> dict[str, int]:
        unique = list(dict.fromkeys(assessment_ids))
        if not unique:
            return {}
        rows = (
            await self._session.execute(
                select(AssessmentNodeRow.assessment_id, func.count())
                .where(AssessmentNodeRow.assessment_id.in_(unique))
                .group_by(AssessmentNodeRow.assessment_id)
            )
        ).all()
        return {assessment_id: int(count) for assessment_id, count in rows}
