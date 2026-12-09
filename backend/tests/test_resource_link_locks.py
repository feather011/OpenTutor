"""Resource link/delete locking on SQLite.

These tests exercise the service-level protocol: a no-op UPDATE on the resource
row serializes link changes on SQLite (where FOR UPDATE has no meaning), while
project rows are locked in ascending order. SQLite event interleaving proves the
protocol logic only; real row-lock waits are verified separately on PostgreSQL.
"""

from __future__ import annotations

import asyncio

import pytest
from sqlalchemy import func, select

from app.core.errors import ResourceNotFound
from app.db.session import create_database
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceDraft, ResourcePatch, ResourceService
from app.models.resource_project import ResourceProjectRow


async def _project(database, name: str) -> str:
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project("user-a", ProjectDraft(name=name))
    return project.id


async def _resource(database, project_ids: tuple[str, ...] = ()) -> str:
    async with database.session_factory() as session:
        resource = await ResourceService(session).create(
            "user-a", ResourceDraft(title="线性代数讲义", project_ids=project_ids)
        )
    return resource.id


async def _links(database, resource_id: str) -> set[str]:
    async with database.session_factory() as session:
        rows = await session.scalars(
            select(ResourceProjectRow.project_id).where(
                ResourceProjectRow.resource_id == resource_id
            )
        )
        return set(rows.all())


async def _count(database, model) -> int:
    async with database.session_factory() as session:
        return int((await session.scalar(select(func.count()).select_from(model))) or 0)


@pytest.mark.asyncio
async def test_zero_link_delete_blocks_concurrent_link(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database)
    locked, release = asyncio.Event(), asyncio.Event()
    paused = {"done": False}
    original = ResourceService._lock_resource_row

    async def paused_lock(self, user_id, target_id):
        row = await original(self, user_id, target_id)
        if not paused["done"]:
            paused["done"] = True
            locked.set()
            await release.wait()
        return row

    monkeypatch.setattr(ResourceService, "_lock_resource_row", paused_lock)

    async def delete() -> object:
        async with database.session_factory() as session:
            try:
                await ResourceService(session).delete("user-a", resource_id)
                return "deleted"
            except Exception as error:
                return error

    async def link() -> object:
        async with database.session_factory() as session:
            try:
                await ResourceService(session).update(
                    "user-a", resource_id, ResourcePatch(project_ids=(project_b,))
                )
                return "linked"
            except Exception as error:
                return error

    try:
        deleting = asyncio.create_task(delete())
        await asyncio.wait_for(locked.wait(), timeout=5)
        linking = asyncio.create_task(link())
        await asyncio.sleep(0.2)
        assert not linking.done(), "link update must wait for the resource row"
        release.set()
        assert await asyncio.wait_for(deleting, timeout=10) == "deleted"
        result = await asyncio.wait_for(linking, timeout=10)
        assert isinstance(result, ResourceNotFound)
        assert await _links(database, resource_id) == set()
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_link_then_delete_removes_new_link(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database, "项目 A")
    resource_id = await _resource(database)
    try:
        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=(project_id,))
            )
        assert await _links(database, resource_id) == {project_id}

        async with database.session_factory() as session:
            await ResourceService(session).delete("user-a", resource_id)

        assert await _links(database, resource_id) == set()
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_cross_project_update_with_deleted_project(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_a = await _project(database, "项目 A")
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database, (project_a,))
    try:
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_a)

        async with database.session_factory() as session:
            with pytest.raises(ResourceNotFound):
                await ResourceService(session).update(
                    "user-a",
                    resource_id,
                    ResourcePatch(project_ids=(project_a, project_b)),
                )

        assert await _links(database, resource_id) == set()
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_concurrent_updates_serialize_without_duplicate_links(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)
    project_a = await _project(database, "项目 A")
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database)
    locked, release = asyncio.Event(), asyncio.Event()
    paused = {"done": False}
    original = ResourceService._lock_resource_row

    async def paused_lock(self, user_id, target_id):
        row = await original(self, user_id, target_id)
        task = asyncio.current_task()
        if not paused["done"] and task is not None and task.get_name() == "first-update":
            paused["done"] = True
            locked.set()
            await release.wait()
        return row

    monkeypatch.setattr(ResourceService, "_lock_resource_row", paused_lock)

    async def update(project_id: str) -> object:
        async with database.session_factory() as session:
            try:
                await ResourceService(session).update(
                    "user-a", resource_id, ResourcePatch(project_ids=(project_id,))
                )
                return "ok"
            except Exception as error:
                return error

    try:
        first = asyncio.create_task(update(project_a), name="first-update")
        await asyncio.wait_for(locked.wait(), timeout=5)
        second = asyncio.create_task(update(project_b), name="second-update")
        await asyncio.sleep(0.2)
        assert not second.done(), "second update must wait for the resource row"
        release.set()
        assert await asyncio.wait_for(first, timeout=10) == "ok"
        assert await asyncio.wait_for(second, timeout=10) == "ok"
        assert await _links(database, resource_id) in ({project_a}, {project_b})
        assert await _count(database, ResourceProjectRow) == 1
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_retry_exhaustion_returns_busy_and_keeps_resource(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.domain import resources as resources_module

    database = create_database(migrated_database_url)
    project_id = await _project(database, "项目 A")
    resource_id = await _resource(database, (project_id,))

    async def always_retry(self, *args, **kwargs):
        raise resources_module._LinkRetry

    monkeypatch.setattr(ResourceService, "_lock_link_set", always_retry)
    try:
        async with database.session_factory() as session:
            with pytest.raises(Exception) as raised:
                await ResourceService(session).delete("user-a", resource_id)
        assert getattr(raised.value, "code", None) == "resource_links_busy"
        assert await _links(database, resource_id) == {project_id}
        assert await _count(database, ResourceProjectRow) == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_update_then_project_delete_leaves_no_orphan(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_a = await _project(database, "项目 A")
    resource_id = await _resource(database, (project_a,))
    try:
        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=(project_a,))
            )
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_a)
        assert await _links(database, resource_id) == set()
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_update_to_valid_unlinked_project_after_current_deleted(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_a = await _project(database, "项目 A")
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database, (project_a,))
    try:
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_a)

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=(project_b,))
            )

        assert await _links(database, resource_id) == {project_b}
        assert await _count(database, ResourceProjectRow) == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_update_to_deleted_unlinked_project_returns_404(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_a = await _project(database, "项目 A")
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database, (project_a,))
    try:
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_b)

        async with database.session_factory() as session:
            with pytest.raises(ResourceNotFound):
                await ResourceService(session).update(
                    "user-a", resource_id, ResourcePatch(project_ids=(project_b,))
                )

        assert await _links(database, resource_id) == {project_a}
    finally:
        await database.dispose()
