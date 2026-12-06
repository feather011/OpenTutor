"""Atomic application writes for reviewed learning-path drafts."""

from __future__ import annotations

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.knowledge import ChapterDraft, KnowledgeNodeDraft, KnowledgeService
from app.domain.learning_path import LearningPathDraftService
from app.domain.learning_path_apply import LearningPathApplicationService
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceService
from app.domain.tasks import TaskService
from app.models.activity import ActivityRow
from app.models.knowledge import (
    KnowledgeChapterRow,
    KnowledgeNodePrerequisiteRow,
    KnowledgeNodeResourceRow,
    KnowledgeNodeRow,
)
from app.models.learning_path import LearningPathArtifactRow, LearningPathCandidateRow
from app.models.plan_entry import PlanEntryRow
from app.models.resource import ResourceFileRow, ResourceRow
from app.models.resource_project import ResourceProjectRow
from app.models.task import TaskRow

USER = "user-a"
NOTE = "第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。"


async def _setup(session: AsyncSession):
    project = await ProjectService(session).create_project(USER, ProjectDraft(name="应用测试"))
    resource = await ResourceService(session).import_file(
        USER,
        filename="apply-note.md",
        content=NOTE.encode(),
        project_id=project.id,
    )
    existing_chapter = await KnowledgeService(session).create_chapter(
        USER, ChapterDraft(project_id=project.id, title="已有章节")
    )
    existing_node = await KnowledgeService(session).create_node(
        USER, KnowledgeNodeDraft(chapter_id=existing_chapter.id, title="已有知识点")
    )
    draft = await LearningPathDraftService(session).create(
        USER,
        project_id=project.id,
        goal="掌握特征值",
        timeframe="4 周",
    )
    selected = await LearningPathDraftService(session).set_sources(
        USER,
        draft.id,
        resource_ids=[resource.id],
        candidate_ids=[],
        version=draft.version,
    )
    planned = selected.created_at.date()
    steps = [
        {
            "id": "step-1",
            "title": "阅读第一段",
            "objective": "理解特征向量。",
            "estimatedMinutes": 30,
            "plannedDate": planned.isoformat(),
            "prerequisiteIds": [],
            "sources": [{"kind": "resource", "id": resource.id, "paragraphId": "p0"}],
        },
        {
            "id": "step-2",
            "title": "阅读第二段",
            "objective": "理解特征值。",
            "estimatedMinutes": 45,
            "plannedDate": None,
            "prerequisiteIds": ["step-1", existing_node.id],
            "sources": [{"kind": "resource", "id": resource.id, "paragraphId": "p1"}],
        },
    ]
    return project, resource, existing_node, selected, steps


async def _counts(session: AsyncSession) -> dict[str, int]:
    models = (
        ResourceRow,
        ResourceFileRow,
        ResourceProjectRow,
        KnowledgeChapterRow,
        KnowledgeNodeRow,
        KnowledgeNodeResourceRow,
        KnowledgeNodePrerequisiteRow,
        LearningPathArtifactRow,
        PlanEntryRow,
        TaskRow,
        ActivityRow,
    )
    result = {}
    for model in models:
        result[model.__tablename__] = int(
            await session.scalar(select(func.count()).select_from(model)) or 0
        )
    return result


async def test_apply_creates_chapter_nodes_tasks_plan_and_artifacts_then_commits(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    _project, resource, existing_node, draft, steps = await _setup(session)
    saved = await LearningPathDraftService(session).save_generated_steps(
        USER, draft.id, version=draft.version, steps=steps
    )
    before = await _counts(session)

    applied = await LearningPathApplicationService(session).apply_without_commit(USER, saved.id)
    assert applied.chapter_id
    assert len(applied.node_ids) == 2
    assert len(applied.task_ids) == 2
    assert len(applied.plan_entry_ids) == 1
    assert len(applied.artifact_ids) == 7
    assert applied.resource_ids == (resource.id,)

    second_node = await KnowledgeService(session).get_node(USER, applied.node_ids["step-2"])
    assert applied.node_ids["step-1"] in second_node.prerequisite_ids
    assert existing_node.id in second_node.prerequisite_ids
    assert not await session.scalar(
        select(PlanEntryRow.id).where(PlanEntryRow.task_id == applied.task_ids["step-2"])
    )

    artifacts = list(
        (
            await session.scalars(
                select(LearningPathArtifactRow).where(LearningPathArtifactRow.draft_id == saved.id)
            )
        ).all()
    )
    assert {item.entity_kind for item in artifacts} == {
        "resource",
        "knowledge_node",
        "task",
        "plan_entry",
    }
    assert all(item.user_id == USER for item in artifacts)

    await session.commit()
    after = await _counts(session)
    assert after["resources"] == before["resources"]
    assert after["resource_files"] == before["resource_files"]
    assert after["knowledge_nodes"] > before["knowledge_nodes"]
    assert after["tasks"] == before["tasks"] + 2
    assert after["plan_entries"] == before["plan_entries"] + 1
    assert after["learning_path_artifacts"] == before["learning_path_artifacts"] + 7
    assert (await LearningPathDraftService(session).get(USER, saved.id)).steps


async def test_candidate_bytes_are_imported_once_and_source_artifacts_point_to_resource(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project = await ProjectService(session).create_project(USER, ProjectDraft(name="候选应用"))
    draft = await LearningPathDraftService(session).create(
        USER, project_id=project.id, goal="候选资料路径", timeframe="4 周"
    )
    uploaded = await LearningPathDraftService(session).upload_file(
        USER,
        draft.id,
        filename="candidate.md",
        content_type="text/markdown",
        content=NOTE.encode(),
        version=draft.version,
    )
    candidate = uploaded.candidates[0]
    selected = await LearningPathDraftService(session).set_sources(
        USER,
        draft.id,
        resource_ids=[],
        candidate_ids=[candidate["id"]],
        version=uploaded.version,
    )
    steps = [
        {
            "id": "step-1",
            "title": "使用候选",
            "objective": "阅读候选正文。",
            "estimatedMinutes": 30,
            "plannedDate": None,
            "prerequisiteIds": [],
            "sources": [{"kind": "candidate", "id": candidate["id"], "paragraphId": "p0"}],
        }
    ]
    saved = await LearningPathDraftService(session).save_generated_steps(
        USER, draft.id, version=selected.version, steps=steps
    )
    applied = await LearningPathApplicationService(session).apply_without_commit(USER, saved.id)
    resource_ids = applied.resource_ids
    assert len(resource_ids) == 1
    imported = await ResourceService(session).get(USER, resource_ids[0])
    assert "candidate" in imported.title or "candidate" in imported.source_name

    artifacts = list(
        (
            await session.scalars(
                select(LearningPathArtifactRow).where(
                    LearningPathArtifactRow.draft_id == saved.id,
                    LearningPathArtifactRow.entity_kind == "resource",
                )
            )
        ).all()
    )
    assert [item.entity_id for item in artifacts] == [imported.id]
    assert await session.scalar(
        select(LearningPathCandidateRow.id).where(LearningPathCandidateRow.id == candidate["id"])
    )


async def test_mid_apply_failure_rolls_back_every_formal_row_and_mapping(
    migrated_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    session = migrated_session
    _project, _resource, _existing_node, draft, steps = await _setup(session)
    saved = await LearningPathDraftService(session).save_generated_steps(
        USER, draft.id, version=draft.version, steps=steps
    )
    before = await _counts(session)

    async def fail_task(*_args: object, **_kwargs: object) -> object:
        raise RuntimeError("injected task failure")

    monkeypatch.setattr(TaskService, "create_without_commit", fail_task)
    with pytest.raises(RuntimeError, match="injected"):
        await LearningPathApplicationService(session).apply_without_commit(USER, saved.id)
    await session.rollback()

    assert await _counts(session) == before
    assert await LearningPathDraftService(session).get(USER, saved.id)
    assert (
        await session.scalar(
            select(LearningPathCandidateRow.id).where(LearningPathCandidateRow.draft_id == saved.id)
        )
        is None
    )
