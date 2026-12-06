"""Source/project race boundaries around path application."""

from __future__ import annotations

import asyncio

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict, InvalidInput, ResourceNotFound
from app.db.session import create_database
from app.domain.learning_path import LearningPathDraftService
from app.domain.learning_path_apply_coordinator import LearningPathApplyCoordinator
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourcePatch, ResourceService
from app.models.learning_path import (
    LearningPathArtifactRow,
    LearningPathCandidateRow,
    LearningPathDraftRow,
)
from app.models.learning_project import LearningProjectRow
from app.models.resource_project import ResourceProjectRow
from app.models.task import TaskRow

USER = "user-a"
NOTE = "第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。"


async def _setup(session: AsyncSession):
    project = await ProjectService(session).create_project(USER, ProjectDraft(name="竞争测试"))
    resource = await ResourceService(session).import_file(
        USER, filename="race.md", content=NOTE.encode(), project_id=project.id
    )
    draft = await LearningPathDraftService(session).create(
        USER, project_id=project.id, goal="竞争目标", timeframe="4 周"
    )
    selected = await LearningPathDraftService(session).set_sources(
        USER, draft.id, resource_ids=[resource.id], candidate_ids=[], version=draft.version
    )
    steps = [
        {
            "id": "step-1",
            "title": "第一步",
            "objective": "读第一段。",
            "estimatedMinutes": 30,
            "plannedDate": None,
            "prerequisiteIds": [],
            "sources": [{"kind": "resource", "id": resource.id, "paragraphId": "p0"}],
        }
    ]
    saved = await LearningPathDraftService(session).save_generated_steps(
        USER, draft.id, version=selected.version, steps=steps
    )
    return project, resource, saved


async def _candidate_setup(session: AsyncSession):
    project = await ProjectService(session).create_project(USER, ProjectDraft(name="候选竞争"))
    draft = await LearningPathDraftService(session).create(
        USER, project_id=project.id, goal="候选竞争目标", timeframe="4 周"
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
            "title": "第一步",
            "objective": "读候选。",
            "estimatedMinutes": 30,
            "plannedDate": None,
            "prerequisiteIds": [],
            "sources": [{"kind": "candidate", "id": candidate["id"], "paragraphId": "p0"}],
        }
    ]
    saved = await LearningPathDraftService(session).save_generated_steps(
        USER, draft.id, version=selected.version, steps=steps
    )
    return project, candidate, saved


async def test_project_deleted_before_apply_leaves_no_records(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project, _resource, draft = await _setup(session)
    await ProjectService(session).delete_project(USER, project.id)
    with pytest.raises(ResourceNotFound):
        await LearningPathApplyCoordinator(session).apply(
            USER, draft.id, expected_version=draft.version
        )
    assert await session.scalar(select(func.count()).select_from(TaskRow)) == 0
    assert await session.scalar(select(func.count()).select_from(LearningPathArtifactRow)) == 0


async def test_apply_then_project_delete_removes_drafts_and_artifacts(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project, resource, draft = await _setup(session)
    result = await LearningPathApplyCoordinator(session).apply(
        USER, draft.id, expected_version=draft.version
    )
    assert result.chapter_id
    await ProjectService(session).delete_project(USER, project.id)
    assert await session.scalar(select(func.count()).select_from(LearningPathDraftRow)) == 0
    assert await session.scalar(select(func.count()).select_from(LearningPathArtifactRow)) == 0
    assert await ResourceService(session).get(USER, resource.id)


async def test_unlinked_resource_before_apply_fails_without_records(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    _project, resource, draft = await _setup(session)
    await ResourceService(session).update(USER, resource.id, ResourcePatch(project_ids=()))
    with pytest.raises(InvalidInput):
        await LearningPathApplyCoordinator(session).apply(
            USER, draft.id, expected_version=draft.version
        )
    assert await session.scalar(select(func.count()).select_from(TaskRow)) == 0
    assert await session.scalar(select(func.count()).select_from(LearningPathArtifactRow)) == 0


async def test_apply_then_unlink_keeps_applied_records_but_removes_project_link(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project, resource, draft = await _setup(session)
    result = await LearningPathApplyCoordinator(session).apply(
        USER, draft.id, expected_version=draft.version
    )
    await ResourceService(session).update(USER, resource.id, ResourcePatch(project_ids=()))
    links = await session.scalar(
        select(func.count())
        .select_from(ResourceProjectRow)
        .where(
            ResourceProjectRow.project_id == project.id,
            ResourceProjectRow.resource_id == resource.id,
        )
    )
    assert links == 0
    assert await session.scalar(select(func.count()).select_from(TaskRow)) == 1
    assert len(result.artifact_ids) == 3


async def test_candidate_removed_before_apply_fails_without_records(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    _project, candidate, draft = await _candidate_setup(session)
    removed = await LearningPathDraftService(session).remove_candidate(
        USER, draft.id, candidate["id"], version=draft.version
    )
    with pytest.raises(Conflict):
        await LearningPathApplyCoordinator(session).apply(
            USER, draft.id, expected_version=removed.version
        )
    assert await session.scalar(select(func.count()).select_from(TaskRow)) == 0
    assert await session.scalar(select(func.count()).select_from(LearningPathArtifactRow)) == 0


async def test_apply_then_candidate_remove_is_rejected_and_candidate_remains(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    _project, candidate, draft = await _candidate_setup(session)
    await LearningPathApplyCoordinator(session).apply(
        USER, draft.id, expected_version=draft.version
    )
    with pytest.raises(Conflict):
        await LearningPathDraftService(session).remove_candidate(
            USER, draft.id, candidate["id"], version=draft.version
        )
    assert (
        await session.scalar(
            select(func.count())
            .select_from(LearningPathCandidateRow)
            .where(LearningPathCandidateRow.id == candidate["id"])
        )
        == 1
    )


async def test_apply_waits_for_unlink_transaction_and_then_fails(
    migrated_database_url: str,
) -> None:
    if migrated_database_url.startswith("postgresql"):
        pytest.skip(
            "PostgreSQL MVCC: a raw delete that bypasses the project lock does not "
            "block the apply; the real unlink service locks the project row."
        )
    first = create_database(migrated_database_url)
    second = create_database(migrated_database_url)
    try:
        async with first.session_factory() as setup:
            project, resource, draft = await _setup(setup)
        async with first.session_factory() as locker:
            await locker.execute(
                delete(ResourceProjectRow).where(
                    ResourceProjectRow.project_id == project.id,
                    ResourceProjectRow.resource_id == resource.id,
                )
            )

            async def release() -> None:
                await asyncio.sleep(0.2)
                await locker.commit()

            task = asyncio.create_task(release())
            try:
                async with second.session_factory() as applicant:
                    with pytest.raises(InvalidInput):
                        await LearningPathApplyCoordinator(applicant).apply(
                            USER, draft.id, expected_version=draft.version
                        )
            finally:
                await task
        async with second.session_factory() as check:
            assert (
                await check.scalar(select(func.count()).select_from(LearningPathArtifactRow)) == 0
            )
            assert await check.scalar(select(func.count()).select_from(TaskRow)) == 0
    finally:
        await first.dispose()
        await second.dispose()


async def test_apply_waits_for_project_delete_transaction_and_then_not_found(
    migrated_database_url: str,
) -> None:
    first = create_database(migrated_database_url)
    second = create_database(migrated_database_url)
    try:
        async with first.session_factory() as setup:
            project, _resource, draft = await _setup(setup)
        async with first.session_factory() as locker:
            await locker.execute(
                delete(LearningPathCandidateRow).where(
                    LearningPathCandidateRow.draft_id == draft.id
                )
            )
            await locker.execute(
                delete(LearningPathDraftRow).where(LearningPathDraftRow.id == draft.id)
            )
            await locker.execute(
                delete(LearningProjectRow).where(LearningProjectRow.id == project.id)
            )

            async def release() -> None:
                await asyncio.sleep(0.2)
                await locker.commit()

            task = asyncio.create_task(release())
            try:
                async with second.session_factory() as applicant:
                    with pytest.raises(ResourceNotFound):
                        await LearningPathApplyCoordinator(applicant).apply(
                            USER, draft.id, expected_version=draft.version
                        )
            finally:
                await task
        async with second.session_factory() as check:
            assert (
                await check.scalar(select(func.count()).select_from(LearningPathArtifactRow)) == 0
            )
            assert await check.scalar(select(func.count()).select_from(TaskRow)) == 0
    finally:
        await first.dispose()
        await second.dispose()
