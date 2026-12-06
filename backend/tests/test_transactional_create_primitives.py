"""No-commit creation primitives for a future path application transaction."""

from __future__ import annotations

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.knowledge import ChapterDraft, KnowledgeNodeDraft, KnowledgeService
from app.domain.plan import PlanService
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceDraft, ResourceService
from app.domain.tasks import TaskDraft, TaskService
from app.models.activity import ActivityRow
from app.models.knowledge import (
    KnowledgeChapterRow,
    KnowledgeNodePrerequisiteRow,
    KnowledgeNodeResourceRow,
    KnowledgeNodeRow,
)
from app.models.plan_entry import PlanEntryRow
from app.models.resource import ResourceFileRow, ResourceRow
from app.models.resource_project import ResourceProjectRow
from app.models.task import TaskRow

USER = "user-a"
_COUNT_ROWS = (
    ResourceRow,
    ResourceFileRow,
    ResourceProjectRow,
    KnowledgeChapterRow,
    KnowledgeNodeRow,
    KnowledgeNodeResourceRow,
    KnowledgeNodePrerequisiteRow,
    TaskRow,
    PlanEntryRow,
)


async def _counts(session: AsyncSession) -> dict[str, int]:
    result: dict[str, int] = {}
    for model in _COUNT_ROWS:
        result[model.__tablename__] = int(
            await session.scalar(select(func.count()).select_from(model)) or 0
        )
    return result


async def _seed_project(session: AsyncSession) -> str:
    project = await ProjectService(session).create_project(USER, ProjectDraft(name="事务原语"))
    return project.id


async def _create_primitives(session: AsyncSession, project_id: str) -> dict[str, str]:
    resources = ResourceService(session)
    plain = await resources.create_without_commit(
        USER, ResourceDraft(title="普通资源", project_ids=(project_id,))
    )
    imported = await resources.import_file_without_commit(
        USER,
        filename="note.md",
        content="# 笔记\n\n事务内导入。".encode(),
        project_id=project_id,
    )
    knowledge = KnowledgeService(session)
    chapter = await knowledge.create_chapter_without_commit(
        USER, ChapterDraft(project_id=project_id, title="未提交章节")
    )
    first = await knowledge.create_node_without_commit(
        USER,
        KnowledgeNodeDraft(
            chapter_id=chapter.id,
            title="未提交知识点",
            resource_ids=(imported.id,),
        ),
    )
    second = await knowledge.create_node_without_commit(
        USER,
        KnowledgeNodeDraft(
            chapter_id=chapter.id,
            title="依赖前一个未提交节点",
            prerequisite_ids=(first.id,),
        ),
    )
    task = await TaskService(session).create_without_commit(
        USER, TaskDraft(project_id=project_id, title="未提交任务")
    )
    entry = await PlanService(session).schedule_without_commit(USER, task.id, date(2026, 12, 8))
    return {
        "plain": plain.id,
        "imported": imported.id,
        "chapter": chapter.id,
        "first": first.id,
        "second": second.id,
        "task": task.id,
        "entry": entry.id,
    }


async def test_no_commit_creates_are_visible_before_commit_then_rollback_fully(
    migrated_session: AsyncSession,
) -> None:
    project_id = await _seed_project(migrated_session)
    activity_before = int(
        await migrated_session.scalar(select(func.count()).select_from(ActivityRow)) or 0
    )
    before = await _counts(migrated_session)

    ids = await _create_primitives(migrated_session, project_id)
    assert all(ids.values())

    # Same session sees every uncommitted row and relation.
    during = await _counts(migrated_session)
    assert during["resources"] == before["resources"] + 2
    assert during["resource_files"] == before["resource_files"] + 1
    assert during["resource_projects"] == before["resource_projects"] + 2
    assert during["knowledge_chapters"] == before["knowledge_chapters"] + 1
    assert during["knowledge_nodes"] == before["knowledge_nodes"] + 2
    assert during["knowledge_node_resources"] == before["knowledge_node_resources"] + 1
    assert during["knowledge_node_prerequisites"] == before["knowledge_node_prerequisites"] + 1
    assert during["tasks"] == before["tasks"] + 1
    assert during["plan_entries"] == before["plan_entries"] + 1

    await migrated_session.rollback()
    after = await _counts(migrated_session)
    assert after == before
    activity_after = int(
        await migrated_session.scalar(select(func.count()).select_from(ActivityRow)) or 0
    )
    assert activity_after == activity_before


async def test_no_commit_creates_persist_together_after_outer_commit(
    migrated_session: AsyncSession,
) -> None:
    project_id = await _seed_project(migrated_session)
    activity_before = int(
        await migrated_session.scalar(select(func.count()).select_from(ActivityRow)) or 0
    )
    ids = await _create_primitives(migrated_session, project_id)

    await migrated_session.commit()
    assert (
        int(
            await migrated_session.scalar(
                select(func.count())
                .select_from(ResourceRow)
                .where(ResourceRow.id.in_([ids["plain"], ids["imported"]]))
            )
            or 0
        )
        == 2
    )
    assert (
        int(
            await migrated_session.scalar(
                select(func.count()).select_from(TaskRow).where(TaskRow.id == ids["task"])
            )
            or 0
        )
        == 1
    )
    assert (
        int(
            await migrated_session.scalar(
                select(func.count())
                .select_from(PlanEntryRow)
                .where(PlanEntryRow.id == ids["entry"])
            )
            or 0
        )
        == 1
    )
    activity_after = int(
        await migrated_session.scalar(select(func.count()).select_from(ActivityRow)) or 0
    )
    assert activity_after > activity_before
