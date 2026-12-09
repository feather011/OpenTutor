"""PostgreSQL-only resource link/delete locking checks.

These are directed tests, not a full PostgreSQL regression. They require
``OT_TEST_POSTGRES_URL`` pointing at an isolated admin database; each test
creates and drops its own database and verifies the real server.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Callable, Iterator
from uuid import uuid4

import asyncpg
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import func, select, text

from app.core.errors import ResourceNotFound
from app.db.session import create_database
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceDraft, ResourcePatch, ResourceService
from app.models.activity import ActivityRow
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow


@pytest.fixture
def postgres_database_url(
    make_alembic_config: Callable[[str], Config],
) -> Iterator[str]:
    admin_url = os.environ.get("OT_TEST_POSTGRES_URL")
    if not admin_url:
        pytest.skip("set OT_TEST_POSTGRES_URL to run PostgreSQL directed tests")
    if not admin_url.startswith(("postgresql://", "postgres://")):
        pytest.skip("OT_TEST_POSTGRES_URL must be a PostgreSQL admin URL")

    name = f"opentutor_test_{uuid4().hex}"

    async def sql(statement: str) -> None:
        connection = await asyncpg.connect(admin_url)
        try:
            await connection.execute(statement)
        finally:
            await connection.close()

    asyncio.run(sql(f'CREATE DATABASE "{name}"'))
    target_url = f"{admin_url.rsplit('/', 1)[0]}/{name}"
    alembic_url = target_url.replace("postgresql://", "postgresql+asyncpg://", 1)
    try:
        command.upgrade(make_alembic_config(alembic_url), "head")

        async def verify() -> None:
            connection = await asyncpg.connect(target_url)
            try:
                assert await connection.fetchval("SELECT current_database()") == name
                assert "PostgreSQL" in await connection.fetchval("SELECT version()")
            finally:
                await connection.close()

        asyncio.run(verify())
        yield alembic_url
    finally:
        asyncio.run(sql(f'DROP DATABASE "{name}" WITH (FORCE)'))


async def _wait_blocked(session_factory, pid: int) -> None:
    async with session_factory() as monitor:
        for _ in range(150):
            blocked = await monitor.scalar(
                text("SELECT cardinality(pg_blocking_pids(:pid)) > 0"), {"pid": pid}
            )
            if blocked:
                return
            await asyncio.sleep(0.02)
    raise AssertionError(f"connection {pid} did not wait on a lock")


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
async def test_zero_link_delete_wins_and_late_link_is_not_found(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database)
    held, release = asyncio.Event(), asyncio.Event()
    original = ResourceService._lock_resource_row

    async def paused(self, user_id, target_id):
        row = await original(self, user_id, target_id)
        task = asyncio.current_task()
        if task is not None and task.get_name() == "delete-zero":
            held.set()
            await release.wait()
        return row

    monkeypatch.setattr(ResourceService, "_lock_resource_row", paused)
    queue: asyncio.Queue[int] = asyncio.Queue()

    async def delete() -> object:
        async with database.session_factory() as session:
            try:
                await ResourceService(session).delete("user-a", resource_id)
                return "deleted"
            except Exception as error:
                return error

    async def link() -> object:
        async with database.session_factory() as session:
            await queue.put(await session.scalar(text("SELECT pg_backend_pid()")))
            try:
                await ResourceService(session).update(
                    "user-a", resource_id, ResourcePatch(project_ids=(project_b,))
                )
                return "linked"
            except Exception as error:
                return error

    try:
        deleting = asyncio.create_task(delete(), name="delete-zero")
        await asyncio.wait_for(held.wait(), timeout=5)
        linking = asyncio.create_task(link())
        await _wait_blocked(database.session_factory, await queue.get())
        release.set()
        assert await asyncio.wait_for(deleting, timeout=10) == "deleted"
        assert isinstance(await asyncio.wait_for(linking, timeout=10), ResourceNotFound)
        assert await _count(database, ResourceRow) == 0
        assert await _links(database, resource_id) == set()
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_link_wins_then_delete_removes_the_new_link(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database)
    held, release = asyncio.Event(), asyncio.Event()
    original = ResourceService._lock_resource_row

    async def paused(self, user_id, target_id):
        row = await original(self, user_id, target_id)
        task = asyncio.current_task()
        if task is not None and task.get_name() == "link-zero":
            held.set()
            await release.wait()
        return row

    monkeypatch.setattr(ResourceService, "_lock_resource_row", paused)
    queue: asyncio.Queue[int] = asyncio.Queue()

    async def link() -> object:
        async with database.session_factory() as session:
            try:
                await ResourceService(session).update(
                    "user-a", resource_id, ResourcePatch(project_ids=(project_b,))
                )
                return "linked"
            except Exception as error:
                return error

    async def delete() -> object:
        async with database.session_factory() as session:
            await queue.put(await session.scalar(text("SELECT pg_backend_pid()")))
            try:
                await ResourceService(session).delete("user-a", resource_id)
                return "deleted"
            except Exception as error:
                return error

    try:
        linking = asyncio.create_task(link(), name="link-zero")
        await asyncio.wait_for(held.wait(), timeout=5)
        deleting = asyncio.create_task(delete())
        await _wait_blocked(database.session_factory, await queue.get())
        release.set()
        assert await asyncio.wait_for(linking, timeout=10) == "linked"
        assert await asyncio.wait_for(deleting, timeout=10) == "deleted"
        assert await _count(database, ResourceRow) == 0
        assert await _links(database, resource_id) == set()
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_resource_delete_holds_projects_and_project_delete_waits(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    project_a = await _project(database, "项目 A")
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database, (project_a, project_b))
    held, release = asyncio.Event(), asyncio.Event()
    original = ResourceService._lock_link_set

    async def paused(self, *args, **kwargs):
        await original(self, *args, **kwargs)
        task = asyncio.current_task()
        if task is not None and task.get_name() == "resource-delete":
            held.set()
            await release.wait()

    monkeypatch.setattr(ResourceService, "_lock_link_set", paused)
    queue: asyncio.Queue[int] = asyncio.Queue()

    async def delete_resource() -> object:
        async with database.session_factory() as session:
            try:
                await ResourceService(session).delete("user-a", resource_id)
                return "deleted"
            except Exception as error:
                return error

    async def delete_project() -> object:
        async with database.session_factory() as session:
            await queue.put(await session.scalar(text("SELECT pg_backend_pid()")))
            try:
                await ProjectService(session).delete_project("user-a", project_b)
                return "deleted"
            except Exception as error:
                return error

    try:
        deleting_resource = asyncio.create_task(delete_resource(), name="resource-delete")
        await asyncio.wait_for(held.wait(), timeout=5)
        deleting_project = asyncio.create_task(delete_project())
        await _wait_blocked(database.session_factory, await queue.get())
        release.set()
        assert await asyncio.wait_for(deleting_resource, timeout=10) == "deleted"
        assert await asyncio.wait_for(deleting_project, timeout=10) == "deleted"
        assert await _count(database, ResourceRow) == 0
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_delete_linked_a_blocks_concurrent_addition_of_b(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    project_a = await _project(database, "项目 A")
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database, (project_a,))
    held, release = asyncio.Event(), asyncio.Event()
    original = ResourceService._lock_resource_row

    async def paused(self, user_id, target_id):
        row = await original(self, user_id, target_id)
        task = asyncio.current_task()
        if task is not None and task.get_name() == "delete-linked":
            held.set()
            await release.wait()
        return row

    monkeypatch.setattr(ResourceService, "_lock_resource_row", paused)
    queue: asyncio.Queue[int] = asyncio.Queue()

    async def delete() -> object:
        async with database.session_factory() as session:
            try:
                await ResourceService(session).delete("user-a", resource_id)
                return "deleted"
            except Exception as error:
                return error

    async def link() -> object:
        async with database.session_factory() as session:
            await queue.put(await session.scalar(text("SELECT pg_backend_pid()")))
            try:
                await ResourceService(session).update(
                    "user-a",
                    resource_id,
                    ResourcePatch(project_ids=(project_a, project_b)),
                )
                return "linked"
            except Exception as error:
                return error

    try:
        deleting = asyncio.create_task(delete(), name="delete-linked")
        await asyncio.wait_for(held.wait(), timeout=5)
        linking = asyncio.create_task(link())
        await _wait_blocked(database.session_factory, await queue.get())
        release.set()
        assert await asyncio.wait_for(deleting, timeout=10) == "deleted"
        assert isinstance(await asyncio.wait_for(linking, timeout=10), ResourceNotFound)
        assert await _links(database, resource_id) == set()
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_project_delete_then_resource_delete_leaves_no_orphan(
    postgres_database_url: str,
) -> None:
    database = create_database(postgres_database_url)
    project_id = await _project(database, "项目 A")
    resource_id = await _resource(database, (project_id,))
    try:
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_id)
        async with database.session_factory() as session:
            await ResourceService(session).delete("user-a", resource_id)
        assert await _count(database, ResourceRow) == 0
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_cross_project_update_rejects_deleted_desired_project(
    postgres_database_url: str,
) -> None:
    database = create_database(postgres_database_url)
    project_a = await _project(database, "项目 A")
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database, (project_a,))
    try:
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_b)

        async with database.session_factory() as session:
            with pytest.raises(ResourceNotFound):
                await ResourceService(session).update(
                    "user-a",
                    resource_id,
                    ResourcePatch(project_ids=(project_a, project_b)),
                )

        assert await _links(database, resource_id) == {project_a}
        assert await _count(database, ResourceRow) == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_project_fk_cascade_removes_links_without_orphan(
    postgres_database_url: str,
) -> None:
    database = create_database(postgres_database_url)
    project_id = await _project(database, "项目 A")
    resource_id = await _resource(database, (project_id,))
    try:
        async with database.session_factory() as session:
            await session.execute(
                text("DELETE FROM learning_projects WHERE id = :id"), {"id": project_id}
            )
            await session.commit()

        assert await _links(database, resource_id) == set()
        assert await _count(database, ResourceRow) == 1
        assert await _count(database, ResourceProjectRow) == 0
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_project_delete_locks_first_and_resource_delete_waits(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    import app.domain.projects as projects_module
    from app.domain.tasks import delete_tasks_for_project as original_delete_tasks

    database = create_database(postgres_database_url)
    project_id = await _project(database, "项目 A")
    resource_id = await _resource(database, (project_id,))
    held, release = asyncio.Event(), asyncio.Event()
    original = original_delete_tasks

    async def paused_delete_tasks(session, target_project_id):
        await original(session, target_project_id)
        if not held.is_set():
            held.set()
            await release.wait()

    monkeypatch.setattr(projects_module, "delete_tasks_for_project", paused_delete_tasks)
    queue: asyncio.Queue[int] = asyncio.Queue()

    async def delete_project() -> object:
        async with database.session_factory() as session:
            try:
                await ProjectService(session).delete_project("user-a", project_id)
                return "deleted"
            except Exception as error:
                return error

    async def delete_resource() -> object:
        async with database.session_factory() as session:
            await queue.put(await session.scalar(text("SELECT pg_backend_pid()")))
            try:
                await ResourceService(session).delete("user-a", resource_id)
                return "deleted"
            except Exception as error:
                return error

    try:
        deleting_project = asyncio.create_task(delete_project(), name="project-delete")
        await asyncio.wait_for(held.wait(), timeout=5)
        deleting_resource = asyncio.create_task(delete_resource())
        await _wait_blocked(database.session_factory, await queue.get())
        release.set()
        assert await asyncio.wait_for(deleting_project, timeout=10) == "deleted"
        assert await asyncio.wait_for(deleting_resource, timeout=10) == "deleted"
        assert await _count(database, ResourceRow) == 0
        assert await _count(database, ResourceProjectRow) == 0
        async with database.session_factory() as session:
            project_activities = await session.scalar(
                select(func.count())
                .select_from(ActivityRow)
                .where(
                    ActivityRow.kind == "project",
                    ActivityRow.related_id == project_id,
                    ActivityRow.title == "删除了项目「项目 A」",
                )
            )
            resource_activities = await session.scalar(
                select(func.count())
                .select_from(ActivityRow)
                .where(
                    ActivityRow.kind == "resource",
                    ActivityRow.related_id == resource_id,
                    ActivityRow.title == "删除了资源「线性代数讲义」",
                )
            )
        assert project_activities == 1
        assert resource_activities == 1
    finally:
        release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_update_to_unlinked_project_after_current_project_deleted(
    postgres_database_url: str,
) -> None:
    database = create_database(postgres_database_url)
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
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_update_retries_after_current_project_disappears(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    project_a = await _project(database, "项目 A")
    project_b = await _project(database, "项目 B")
    resource_id = await _resource(database, (project_a,))
    held, release = asyncio.Event(), asyncio.Event()
    lock_calls = {"count": 0}
    original = ResourceService._lock_link_set

    async def paused(self, *args, **kwargs):
        lock_calls["count"] += 1
        if lock_calls["count"] == 1:
            held.set()
            await release.wait()
        return await original(self, *args, **kwargs)

    monkeypatch.setattr(ResourceService, "_lock_link_set", paused)

    async def update() -> object:
        async with database.session_factory() as session:
            try:
                await ResourceService(session).update(
                    "user-a", resource_id, ResourcePatch(project_ids=(project_b,))
                )
                return "ok"
            except Exception as error:
                return error

    try:
        updating = asyncio.create_task(update())
        await asyncio.wait_for(held.wait(), timeout=5)
        # The update has read A as its current link and is paused before it
        # takes A's project lock. Delete A from another connection and commit.
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_a)
        assert not updating.done()
        release.set()
        assert await asyncio.wait_for(updating, timeout=15) == "ok"
        assert lock_calls["count"] >= 2, "update must retry after A's lock failed"
        assert await _links(database, resource_id) == {project_b}
        assert await _count(database, ResourceProjectRow) == 1
    finally:
        release.set()
        await database.dispose()
