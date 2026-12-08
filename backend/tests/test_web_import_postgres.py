"""PostgreSQL-only directed regressions for web preview concurrency.

These tests are skipped unless ``OT_TEST_POSTGRES_URL`` points at an isolated
PostgreSQL admin database. Each test creates and drops its own database and
verifies the real server version/database before running.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Callable, Iterator
from datetime import timedelta
from uuid import uuid4

import asyncpg
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import func, select, text, update

from app.core.errors import ApiError
from app.core.time import ensure_utc, utc_now
from app.db.session import create_database
from app.domain import web_import
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceService
from app.domain.web_import import ConfirmResult, WebImportService, WebPreview
from app.models.activity import ActivityRow
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow
from app.models.web_import import (
    ResourceWebSnapshotRow,
    WebImportCandidateRow,
    WebPreviewQuotaRow,
)
from tests.public_dns_double import public_web_dns
from tests.test_web_import_service import _preview_candidate, make_connection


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
        for _ in range(100):
            blocked = await monitor.scalar(
                text("SELECT cardinality(pg_blocking_pids(:pid)) > 0"), {"pid": pid}
            )
            if blocked:
                return
            await asyncio.sleep(0.02)
    raise AssertionError(f"connection {pid} did not wait on a lock")


@pytest.mark.asyncio
async def test_duplicate_confirm_after_project_delete_replays_on_postgres(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(postgres_database_url)
    first_held, first_release = asyncio.Event(), asyncio.Event()
    original_create = ResourceService.create_without_commit

    async def paused_create(self, user_id, draft):
        first_held.set()
        await first_release.wait()
        return await original_create(self, user_id, draft)

    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="pg confirm delete")
            )
        with public_web_dns(monkeypatch):
            preview = await _preview_candidate(database, project_id=project.id)
        monkeypatch.setattr(ResourceService, "create_without_commit", paused_create)

        async def first_confirm() -> object:
            async with database.session_factory() as session:
                return await WebImportService(session).confirm_candidate("user-a", preview.id)

        async def delete_project(queue: asyncio.Queue[int]) -> None:
            async with database.session_factory() as session:
                await queue.put(await session.scalar(text("SELECT pg_backend_pid()")))
                await ProjectService(session).delete_project("user-a", project.id)

        async def second_confirm(queue: asyncio.Queue[int]) -> object:
            async with database.session_factory() as session:
                await queue.put(await session.scalar(text("SELECT pg_backend_pid()")))
                try:
                    return await WebImportService(session).confirm_candidate("user-a", preview.id)
                except ApiError as error:
                    return error

        first = asyncio.create_task(first_confirm())
        await asyncio.wait_for(first_held.wait(), timeout=5)
        delete_queue: asyncio.Queue[int] = asyncio.Queue()
        delete = asyncio.create_task(delete_project(delete_queue))
        await _wait_blocked(database.session_factory, await delete_queue.get())
        second_queue: asyncio.Queue[int] = asyncio.Queue()
        second = asyncio.create_task(second_confirm(second_queue))
        await _wait_blocked(database.session_factory, await second_queue.get())
        first_release.set()
        first_result, _, second_result = await asyncio.wait_for(
            asyncio.gather(first, delete, second), timeout=15
        )
        assert isinstance(first_result, ConfirmResult) and first_result.created
        assert isinstance(second_result, ConfirmResult), (
            f"duplicate returned {getattr(second_result, 'code', second_result)}"
        )
        assert second_result.resource.id == first_result.resource.id
        async with database.session_factory() as session:
            assert (
                await session.scalar(
                    select(WebImportCandidateRow.status).where(
                        WebImportCandidateRow.id == preview.id
                    )
                )
                == "confirmed"
            )
            assert await session.scalar(select(func.count()).select_from(ResourceRow)) == 1
            assert (
                await session.scalar(select(func.count()).select_from(ResourceWebSnapshotRow)) == 1
            )
            assert await session.scalar(select(func.count()).select_from(ResourceProjectRow)) == 0
            resource_activity = await session.scalar(
                select(ActivityRow).where(ActivityRow.kind == "resource")
            )
            assert resource_activity is not None
            assert resource_activity.project_id == project.id
    finally:
        first_release.set()
        await database.dispose()


@pytest.mark.asyncio
async def test_quota_wait_crossing_expiry_rechecks_on_postgres(
    postgres_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(web_import, "MAX_PENDING_PREVIEWS", 1)
    database = create_database(postgres_database_url)
    try:
        with public_web_dns(monkeypatch):
            old = await _preview_candidate(database)
        async with database.session_factory() as session:
            await session.execute(
                update(WebImportCandidateRow)
                .where(WebImportCandidateRow.id == old.id)
                .values(expires_at=utc_now() + timedelta(seconds=2))
            )
            await session.commit()

        holder = database.session_factory()
        holder_session = await holder.__aenter__()
        try:
            await holder_session.execute(
                update(WebPreviewQuotaRow)
                .where(WebPreviewQuotaRow.user_id == "user-a")
                .values(touched_at=utc_now())
            )
            queue: asyncio.Queue[int] = asyncio.Queue()

            async def preview() -> object:
                async with database.session_factory() as session:
                    await queue.put(await session.scalar(text("SELECT pg_backend_pid()")))
                    try:
                        return await WebImportService(
                            session,
                            connection_factory=make_connection(),  # type: ignore[arg-type]
                        ).preview("user-a", "https://example.org/article")
                    except ApiError as error:
                        return error

            with public_web_dns(monkeypatch):
                task = asyncio.create_task(preview())
                await _wait_blocked(database.session_factory, await queue.get())
                await asyncio.sleep(2.2)
                assert not task.done()
                await holder_session.commit()
                result = await asyncio.wait_for(task, timeout=10)
        finally:
            await holder.__aexit__(None, None, None)

        assert isinstance(result, WebPreview), (
            f"new preview rejected after expiry: {getattr(result, 'code', result)}"
        )
        assert result.id != old.id
        assert result.expires_at > utc_now()
        async with database.session_factory() as session:
            old_row = await session.scalar(
                select(WebImportCandidateRow).where(WebImportCandidateRow.id == old.id)
            )
            assert old_row is not None
            assert old_row.expires_at is not None
            assert ensure_utc(old_row.expires_at) < utc_now()
    finally:
        await database.dispose()
