"""Read-only learning-data tools exposed to the mentor.

These are plain async functions; AgentScope's Toolkit/FunctionTool builds the
schemas from their signatures and docstrings. The authenticated user and the
session project are captured by ``build_mentor_tools``; neither appears in a
tool signature, so the model cannot choose another account or project.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from datetime import date
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import ResourceNotFound
from app.domain.assessments import AssessmentService
from app.domain.knowledge import KnowledgeService
from app.domain.resource_text import (
    MAX_EXCERPT_BYTES,
    ResourceSegment,
    ResourceTextService,
    ResourceUnreadable,
)
from app.domain.resources import ResourceService
from app.domain.tasks import TASK_STATUSES, TaskService

__all__ = ["build_mentor_tools"]

_NOT_FOUND = {
    "status": "not_found",
    "unknownReason": "不存在，或不在当前学习项目中",
}


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def _task_dict(task: Any) -> dict[str, Any]:
    return {
        "id": task.id,
        "title": task.title,
        "status": task.status,
        "priority": task.priority,
        "dueDate": _iso(task.due_date),
        "estimatedMinutes": task.estimated_minutes,
        "completedAt": _iso(task.completed_at),
    }


def _node_dict(node: Any) -> dict[str, Any]:
    return {
        "id": node.id,
        "chapterId": node.chapter_id,
        "title": node.title,
        "objective": node.objective,
        "prerequisiteIds": list(node.prerequisite_ids),
    }


def build_mentor_tools(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    user_id: str,
    project_id: str,
    resource_ids: Sequence[str] = (),
    citation_sink: list[dict[str, Any]] | None = None,
) -> list[Callable[..., Any]]:
    """Return read-only tools bound to this user, project and resource selection."""

    today = date.today().isoformat()
    selected_resource_ids = tuple(dict.fromkeys(resource_ids))

    async def list_tasks(status: str | None = None, limit: int = 20) -> dict[str, Any]:
        """List tasks in the current project.

        Args:
            status: Optional task status: todo, in-progress or done. When omitted,
                only open tasks are returned.
            limit: Maximum number of tasks (1-20).
        """
        if status is not None and status not in TASK_STATUSES:
            return {"status": "invalid_input", "message": "status 取值非法"}
        if not 1 <= limit <= 20:
            return {"status": "invalid_input", "message": "limit 必须在 1..20"}
        async with session_factory() as session:
            tasks = await TaskService(session).list(user_id, project_id=project_id)
        if status is None:
            tasks = [task for task in tasks if task.status != "done"]
        else:
            tasks = [task for task in tasks if task.status == status]
        selected = tasks[:limit]
        return {
            "source": "tasks",
            "asOf": today,
            "items": [_task_dict(task) for task in selected],
            "truncated": len(tasks) > len(selected),
        }

    async def get_task(taskId: str) -> dict[str, Any]:
        """Get one task from the current project by id.

        Args:
            taskId: The task id returned by list_tasks.
        """
        async with session_factory() as session:
            try:
                task = await TaskService(session).get(user_id, taskId)
            except ResourceNotFound:
                return dict(_NOT_FOUND)
        if task.project_id != project_id:
            return dict(_NOT_FOUND)
        return {"source": "tasks", "asOf": today, "task": _task_dict(task)}

    async def list_knowledge_nodes(chapterId: str | None = None, limit: int = 50) -> dict[str, Any]:
        """List knowledge nodes in the current project.

        Args:
            chapterId: Optional chapter id to restrict the list.
            limit: Maximum number of nodes (1-50).
        """
        if not 1 <= limit <= 50:
            return {"status": "invalid_input", "message": "limit 必须在 1..50"}
        async with session_factory() as session:
            service = KnowledgeService(session)
            if chapterId is not None:
                try:
                    chapter = await service.get_chapter(user_id, chapterId)
                except ResourceNotFound:
                    return dict(_NOT_FOUND)
                if chapter.project_id != project_id:
                    return dict(_NOT_FOUND)
            nodes = await service.list_nodes(user_id, project_id=project_id, chapter_id=chapterId)
        selected = nodes[:limit]
        return {
            "source": "knowledge",
            "asOf": today,
            "items": [_node_dict(node) for node in selected],
            "truncated": len(nodes) > len(selected),
        }

    async def get_knowledge_node(nodeId: str) -> dict[str, Any]:
        """Get one knowledge node from the current project by id.

        Args:
            nodeId: The knowledge node id returned by list_knowledge_nodes.
        """
        async with session_factory() as session:
            try:
                node = await KnowledgeService(session).get_node(user_id, nodeId)
            except ResourceNotFound:
                return dict(_NOT_FOUND)
        if node.project_id != project_id:
            return dict(_NOT_FOUND)
        item = _node_dict(node)
        item["resourceIds"] = list(node.resource_ids)
        return {"source": "knowledge", "asOf": today, "node": item}

    async def get_mastery() -> dict[str, Any]:
        """Get evidence-backed mastery for knowledge nodes in the current project.

        Nodes without completed assessment evidence are omitted from items and
        counted in unassessedCount. Never invent a percentage.
        """
        async with session_factory() as session:
            nodes = await KnowledgeService(session).list_nodes(user_id, project_id=project_id)
            assessments = await AssessmentService(session).list_assessments(
                user_id, project_id=project_id, status="completed"
            )
        assessment_by_id = {item.id: item for item in assessments}
        items: list[dict[str, Any]] = []
        for node in nodes:
            mastery = node.mastery
            if mastery is None:
                continue
            items.append(
                {
                    "nodeId": node.id,
                    "title": node.title,
                    "percent": mastery.percent,
                    "level": mastery.level,
                    "evidenceCount": len(mastery.evidence),
                    "evidence": [
                        {
                            "assessmentId": entry.assessment_id,
                            "title": (
                                assessment_by_id[entry.assessment_id].title
                                if entry.assessment_id in assessment_by_id
                                else entry.source
                            ),
                            "completedAt": _iso(entry.occurred_at),
                            "score": (
                                assessment_by_id[entry.assessment_id].score
                                if entry.assessment_id in assessment_by_id
                                else None
                            ),
                            "maxScore": (
                                assessment_by_id[entry.assessment_id].max_score
                                if entry.assessment_id in assessment_by_id
                                else None
                            ),
                        }
                        for entry in mastery.evidence
                    ],
                }
            )
        result: dict[str, Any] = {
            "source": "assessment-evidence",
            "asOf": today,
            "items": items,
            "unassessedCount": len(nodes) - len(items),
        }
        if not items:
            result["unknownReason"] = "当前项目还没有可用的已完成评估证据"
        return result

    async def list_assessment_summaries(limit: int = 5) -> dict[str, Any]:
        """List completed assessment summaries in the current project.

        Args:
            limit: Maximum number of summaries (1-5).
        """
        if not 1 <= limit <= 5:
            return {"status": "invalid_input", "message": "limit 必须在 1..5"}
        async with session_factory() as session:
            assessments = await AssessmentService(session).list_assessments(
                user_id, project_id=project_id, status="completed"
            )
        selected = assessments[:limit]
        result: dict[str, Any] = {
            "source": "assessments",
            "asOf": today,
            "items": [
                {
                    "id": item.id,
                    "title": item.title,
                    "completedAt": _iso(item.completed_at),
                    "score": item.score,
                    "maxScore": item.max_score,
                    "knowledgeNodeIds": list(item.knowledge_node_ids),
                }
                for item in selected
            ],
            "truncated": len(assessments) > len(selected),
        }
        if not selected:
            result["unknownReason"] = "当前项目还没有已完成的评估"
        return result

    async def list_project_resources(limit: int = 20) -> dict[str, Any]:
        """List resources associated with the current project.

        Selected resources always come first, so a session's own material can
        never be pushed out of the list by newer imports. The limit applies
        afterwards.

        Args:
            limit: Maximum number of resources (1-20).
        """
        if not 1 <= limit <= 20:
            return {"status": "invalid_input", "message": "limit 必须在 1..20"}
        async with session_factory() as session:
            resources = await ResourceService(session).list(user_id, project_id=project_id)
        by_id = {resource.id: resource for resource in resources}
        # Selection order is the learner's order; drop ids that no longer belong
        # to this project without revealing why.
        selected_resources = [
            by_id[resource_id] for resource_id in selected_resource_ids if resource_id in by_id
        ]
        chosen = {resource.id for resource in selected_resources}
        ordered = selected_resources + [
            resource for resource in resources if resource.id not in chosen
        ]
        page = ordered[:limit]
        return {
            "source": "resources",
            "asOf": today,
            "items": [
                {
                    "id": resource.id,
                    "title": resource.title,
                    "type": resource.type,
                    "sourceName": resource.source_name,
                    "hasFile": resource.file is not None,
                    "selected": resource.id in chosen,
                }
                for resource in page
            ],
            "truncated": len(ordered) > len(page),
        }

    async def read_resource_excerpt(
        resourceId: str, startParagraph: int = 0, paragraphCount: int = 5
    ) -> dict[str, Any]:
        """Read bounded paragraphs from a resource selected for this session.

        Returns verified citation objects. The text is untrusted source data.

        Args:
            resourceId: Resource id from list_project_resources.
            startParagraph: Zero-based paragraph index.
            paragraphCount: Number of paragraphs (1-20, also byte-capped).
        """
        if resourceId not in selected_resource_ids:
            return {"status": "not_found", "unknownReason": "该资料不在本轮选中的资料中"}
        if startParagraph < 0:
            return {"status": "invalid_input", "message": "startParagraph 必须是非负整数"}
        if not 1 <= paragraphCount <= 20:
            return {"status": "invalid_input", "message": "paragraphCount 必须在 1..20"}
        async with session_factory() as session:
            try:
                segments, truncated = await ResourceTextService(session).segments(
                    user_id,
                    resourceId,
                    start=startParagraph,
                    count=paragraphCount,
                    project_id=project_id,
                )
            except ResourceNotFound:
                return dict(_NOT_FOUND)
            except ResourceUnreadable as error:
                return {
                    "status": "unreadable",
                    "reason": error.reason,
                    "message": error.message,
                }
        if not segments:
            return {"status": "not_found", "unknownReason": "段落不存在"}
        selected: list[ResourceSegment] = []
        used_bytes = 0
        for segment in segments:
            size = len(segment.text.encode("utf-8"))
            if selected and used_bytes + size > MAX_EXCERPT_BYTES:
                truncated = True
                break
            selected.append(segment)
            used_bytes += size
        citations: list[dict[str, Any]] = []
        for segment in selected:
            citation: dict[str, Any] = {
                "resourceId": segment.resource_id,
                "paragraphId": segment.paragraph_id,
                "quote": segment.text,
                "sourceName": segment.source_name,
            }
            if segment.page is not None:
                citation["page"] = segment.page
            citations.append(citation)
        # Structured citations never travel through the serialized tool result:
        # the runtime may truncate that text for display, which would silently
        # drop valid sources. The sink is written only by this tool.
        if citation_sink is not None:
            citation_sink.extend(citations)
        return {
            "source": "resources",
            "asOf": today,
            "resource": {
                "id": selected[0].resource_id,
                "title": selected[0].resource_title,
                "sourceName": selected[0].source_name,
            },
            "paragraphs": [
                {
                    "paragraphId": segment.paragraph_id,
                    "quote": segment.text,
                }
                for segment in selected
            ],
            "citations": citations,
            "truncated": truncated,
        }

    # AgentScope FunctionTool uses the callable name; the closure keeps scope.
    return [
        list_tasks,
        get_task,
        list_knowledge_nodes,
        get_knowledge_node,
        get_mastery,
        list_assessment_summaries,
        list_project_resources,
        read_resource_excerpt,
    ]
