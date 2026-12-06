"""Atomic formal-record creation for a reviewed learning-path draft.

This is an internal application primitive, not a public endpoint. It requires
the caller to own one ``AsyncSession`` and to commit or roll back the complete
operation. Concurrency/idempotency and application-time source revalidation are
deliberately left to later increments.
"""

from __future__ import annotations

import hashlib
import re
import uuid
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from app.core.errors import InvalidInput, ResourceNotFound
from app.core.time import utc_now
from app.domain.knowledge import ChapterDraft, KnowledgeNodeDraft, KnowledgeService
from app.domain.plan import PlanService
from app.domain.resources import ResourceService
from app.domain.tasks import TaskDraft, TaskService
from app.models.learning_path import (
    LearningPathArtifactRow,
    LearningPathCandidateRow,
    LearningPathDraftRow,
)

__all__ = ["AppliedLearningPath", "LearningPathApplicationService"]

_PARAGRAPH_ID = re.compile(r"p\d{1,6}")


@dataclass(frozen=True)
class _ParsedStep:
    id: str
    title: str
    objective: str
    estimated_minutes: int
    resource_ids: tuple[str, ...]
    prerequisite_ids: tuple[str, ...]
    planned_date: date | None


@dataclass(frozen=True)
class AppliedLearningPath:
    draft_id: str
    chapter_id: str
    resource_ids: tuple[str, ...]
    node_ids: dict[str, str]
    task_ids: dict[str, str]
    plan_entry_ids: dict[str, str]
    artifact_ids: tuple[str, ...]


class LearningPathApplicationService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def apply_without_commit(self, user_id: str, draft_id: str) -> AppliedLearningPath:
        """Create all formal records in the caller's transaction.

        No commit, rollback, retry or independent session is used here. Any
        validation, uniqueness or database error propagates to the caller.
        """
        row = await self._session.scalar(
            select(LearningPathDraftRow).where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("学习路径草稿不存在")
        if row.status not in {"draft", "applying"}:
            raise InvalidInput("只有草稿状态的学习路径可以应用")
        steps = list(row.steps or ())
        if not steps:
            raise InvalidInput("学习路径还没有可应用的步骤")

        candidates = list(
            (
                await self._session.scalars(
                    select(LearningPathCandidateRow)
                    .options(undefer(LearningPathCandidateRow.content))
                    .where(
                        LearningPathCandidateRow.draft_id == draft_id,
                        LearningPathCandidateRow.user_id == user_id,
                        LearningPathCandidateRow.id.in_(row.selected_candidate_ids or ()),
                    )
                )
            ).all()
        )
        if len(candidates) != len(row.selected_candidate_ids or ()):
            raise InvalidInput("选中的候选资料已失效或被删除")

        resources = ResourceService(self._session)
        candidate_resources = {}
        for candidate in candidates:
            if candidate.status != "validated" or candidate.content is None:
                raise InvalidInput("选中的候选资料尚未验证或没有内容")
            if (
                candidate.sha256 is None
                or hashlib.sha256(candidate.content).hexdigest() != candidate.sha256
            ):
                raise InvalidInput("选中的候选资料内容已变化")
            filename = candidate.filename or candidate.title or "candidate"
            imported = await resources.import_file_without_commit(
                user_id,
                filename=filename,
                content=candidate.content,
                project_id=row.project_id,
            )
            candidate_resources[candidate.id] = imported

        selected_resources = {}
        for resource_id in row.selected_resource_ids or ():
            resource = await resources.get(user_id, resource_id)
            if row.project_id not in resource.project_ids:
                raise InvalidInput("选中的项目资料已不再属于当前项目")
            selected_resources[resource.id] = resource

        existing_nodes = {
            node.id: node
            for node in await KnowledgeService(self._session).list_nodes(
                user_id, project_id=row.project_id
            )
        }
        step_ids = {str(step.get("id")) for step in steps}
        if len(step_ids) != len(steps) or "" in step_ids:
            raise InvalidInput("步骤 ID 重复或缺失")

        parsed: list[_ParsedStep] = []
        for step in steps:
            step_id = str(step.get("id"))
            if not isinstance(step.get("title"), str) or not isinstance(step.get("objective"), str):
                raise InvalidInput("步骤标题或学习目标不完整")
            sources = step.get("sources")
            if not isinstance(sources, list) or not sources:
                raise InvalidInput("步骤没有来源")
            step_resource_ids: list[str] = []
            for source in sources:
                if not isinstance(source, dict):
                    raise InvalidInput("步骤来源格式无效")
                kind = source.get("kind")
                source_id = source.get("id")
                paragraph_id = source.get("paragraphId")
                if (
                    kind not in {"resource", "candidate"}
                    or not isinstance(source_id, str)
                    or not isinstance(paragraph_id, str)
                    or _PARAGRAPH_ID.fullmatch(paragraph_id) is None
                ):
                    raise InvalidInput("步骤来源格式无效")
                if kind == "resource":
                    if source_id not in selected_resources:
                        raise InvalidInput("步骤引用了未选择的项目资料")
                    target_id = source_id
                else:
                    selected_candidate = next(
                        (item for item in candidates if item.id == source_id), None
                    )
                    if selected_candidate is None:
                        raise InvalidInput("步骤引用了未选择或未验证的候选")
                    target_id = candidate_resources[source_id].id
                if target_id not in step_resource_ids:
                    step_resource_ids.append(target_id)
            prerequisites = step.get("prerequisiteIds", [])
            if not isinstance(prerequisites, list) or not all(
                isinstance(item, str) for item in prerequisites
            ):
                raise InvalidInput("步骤先修关系格式无效")
            planned_date = None
            if step.get("plannedDate") is not None:
                try:
                    planned_date = date.fromisoformat(str(step["plannedDate"]))
                except ValueError:
                    raise InvalidInput("步骤计划日期格式无效") from None
            parsed.append(
                _ParsedStep(
                    id=step_id,
                    title=str(step["title"]),
                    objective=str(step["objective"]),
                    estimated_minutes=int(step.get("estimatedMinutes", 0)),
                    resource_ids=tuple(step_resource_ids),
                    prerequisite_ids=tuple(prerequisites),
                    planned_date=planned_date,
                )
            )

        chapter = await KnowledgeService(self._session).create_chapter_without_commit(
            user_id,
            ChapterDraft(
                project_id=row.project_id,
                title=f"学习路径：{row.goal[:80]}",
                description="由学习路径草稿应用生成",
            ),
        )
        node_ids: dict[str, str] = {}
        task_ids: dict[str, str] = {}
        plan_entry_ids: dict[str, str] = {}
        artifact_ids: list[str] = []

        for index, parsed_step in enumerate(parsed):
            step_id = parsed_step.id
            mapped_prerequisites: list[str] = []
            for prerequisite in parsed_step.prerequisite_ids:
                if prerequisite in node_ids:
                    mapped_prerequisites.append(node_ids[prerequisite])
                elif prerequisite in existing_nodes:
                    mapped_prerequisites.append(prerequisite)
                elif prerequisite in step_ids:
                    raise InvalidInput("先修关系指向了尚未创建或后置的步骤")
                else:
                    raise InvalidInput("先修关系指向了未知知识点")
            node = await KnowledgeService(self._session).create_node_without_commit(
                user_id,
                KnowledgeNodeDraft(
                    chapter_id=chapter.id,
                    title=parsed_step.title,
                    objective=parsed_step.objective,
                    position=index,
                    prerequisite_ids=tuple(mapped_prerequisites),
                    resource_ids=parsed_step.resource_ids,
                ),
            )
            node_ids[step_id] = node.id
            task = await TaskService(self._session).create_without_commit(
                user_id,
                TaskDraft(
                    project_id=row.project_id,
                    title=parsed_step.title,
                    detail=parsed_step.objective,
                    estimated_minutes=parsed_step.estimated_minutes,
                ),
            )
            task_ids[step_id] = task.id
            plan_id: str | None = None
            if parsed_step.planned_date is not None:
                entry = await PlanService(self._session).schedule_without_commit(
                    user_id, task.id, parsed_step.planned_date
                )
                plan_entry_ids[step_id] = entry.id
                plan_id = entry.id

            step_artifacts = [("resource", resource_id) for resource_id in parsed_step.resource_ids]
            step_artifacts.append(("knowledge_node", node.id))
            step_artifacts.append(("task", task.id))
            if plan_id is not None:
                step_artifacts.append(("plan_entry", plan_id))
            for kind, entity_id in step_artifacts:
                artifact = LearningPathArtifactRow(
                    id=str(uuid.uuid4()),
                    draft_id=draft_id,
                    user_id=user_id,
                    step_id=step_id,
                    entity_kind=kind,
                    entity_id=entity_id,
                    created_at=utc_now(),
                )
                self._session.add(artifact)
                artifact_ids.append(artifact.id)
        await self._session.flush()
        return AppliedLearningPath(
            draft_id=draft_id,
            chapter_id=chapter.id,
            resource_ids=tuple(
                [resource.id for resource in selected_resources.values()]
                + [resource.id for resource in candidate_resources.values()]
            ),
            node_ids=node_ids,
            task_ids=task_ids,
            plan_entry_ids=plan_entry_ids,
            artifact_ids=tuple(artifact_ids),
        )
