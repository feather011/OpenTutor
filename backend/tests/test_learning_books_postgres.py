"""PostgreSQL-only migration checks for learning books.

Requires ``OT_TEST_POSTGRES_URL`` and creates a disposable database per test.
This is directed migration/constraint coverage, not a full PostgreSQL run.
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


@pytest.fixture
def postgres_database(
    make_alembic_config: Callable[[str], Config],
) -> Iterator[tuple[str, Config]]:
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
        yield target_url, make_alembic_config(alembic_url)
    finally:
        asyncio.run(sql(f'DROP DATABASE "{name}" WITH (FORCE)'))


async def _execute(url: str, statement: str, *params: object) -> None:
    connection = await asyncpg.connect(url)
    try:
        await connection.execute(statement, *params)
    finally:
        await connection.close()


async def _scalar(url: str, statement: str, *params: object):
    connection = await asyncpg.connect(url)
    try:
        return await connection.fetchval(statement, *params)
    finally:
        await connection.close()


async def _version(url: str) -> str:
    return str(await _scalar(url, "SELECT version_num FROM ot_alembic_version"))


async def _book(url: str, book_id: str = "b-1") -> None:
    await _execute(
        url,
        "INSERT INTO learning_projects (id, user_id, name, goal, description, subject, status, "
        "created_at, updated_at) VALUES ('p-1', 'u-1', '项目', '', '', '', 'active', now(), now())",
    )
    await _execute(
        url,
        "INSERT INTO learning_books (id, user_id, project_id, goal, status, "
        "selected_resource_ids, outline_version, generation_epoch, created_at, updated_at) "
        "VALUES ($1, 'u-1', 'p-1', '目标', 'outline_draft', '[]', 1, 0, now(), now())",
        book_id,
    )


@pytest.mark.asyncio
async def test_learning_book_tables_and_constraints_on_postgres(
    postgres_database: tuple[str, Config],
) -> None:
    url, _ = postgres_database
    tables = set(
        await _scalar(
            url,
            "SELECT array_agg(table_name) FROM information_schema.tables "
            "WHERE table_schema='public'",
        )
    )
    for table in (
        "learning_books",
        "learning_book_chapters",
        "learning_book_generation_runs",
        "learning_book_chapter_previews",
    ):
        assert table in tables
    assert (
        await _scalar(
            url,
            "SELECT is_nullable FROM information_schema.columns "
            "WHERE table_name='mentor_exercise_drafts' AND column_name='book_chapter_id'",
        )
        == "YES"
    )

    await _book(url)
    with pytest.raises(asyncpg.UniqueViolationError):
        await _execute(
            url,
            "INSERT INTO learning_books (id, user_id, project_id, goal, status, "
            "selected_resource_ids, outline_version, generation_epoch, created_at, updated_at) "
            "VALUES ('b-2', 'u-1', 'p-1', '目标', 'outline_draft', '[]', 1, 0, now(), now())",
        )
    await _execute(
        url,
        "INSERT INTO learning_book_chapters (id, book_id, position, title, content, citations, "
        "status, version, created_at, updated_at) VALUES ('c-1', 'b-1', 0, '第一章', '', '[]', "
        "'outline', 1, now(), now())",
    )
    run_sql = (
        "INSERT INTO learning_book_generation_runs (id, user_id, book_id, chapter_id, kind, "
        "status, claim_token, lease_expires_at, request_fingerprint, client_request_id, "
        "base_outline_version, base_chapter_version, sources_snapshot, active_outline_book_id, "
        "active_chapter_id, created_at, updated_at) VALUES "
    )
    await _execute(
        url,
        run_sql
        + "('r-1', 'u-1', 'b-1', NULL, 'outline', 'running', 't-1', now() + interval '1 hour', "
        "'f-1', 'req-1', 1, NULL, '{}', 'b-1', NULL, now(), now())",
    )
    with pytest.raises(asyncpg.UniqueViolationError):
        await _execute(
            url,
            run_sql
            + "('r-2', 'u-1', 'b-1', NULL, 'outline', 'running', 't-2', now() + interval '1 hour', "
            "'f-2', 'req-2', 1, NULL, '{}', 'b-1', NULL, now(), now())",
        )
    with pytest.raises(asyncpg.UniqueViolationError):
        await _execute(
            url,
            run_sql
            + "('r-3', 'u-1', 'b-1', NULL, 'outline', 'running', 't-3', now() + interval '1 hour', "
            "'f-3', 'req-1', 1, NULL, '{}', NULL, NULL, now(), now())",
        )


@pytest.mark.asyncio
async def test_learning_book_downgrade_protection_on_postgres(
    postgres_database: tuple[str, Config],
) -> None:
    url, config = postgres_database
    await _book(url)
    with pytest.raises(RuntimeError):
        await asyncio.to_thread(command.downgrade, config, "-1")
    assert await _version(url) == "0038_learning_book_outline_stale"
    assert await _scalar(url, "SELECT COUNT(*) FROM learning_books") == 1


@pytest.mark.asyncio
async def test_learning_book_old_drafts_and_empty_downgrade_on_postgres(
    postgres_database: tuple[str, Config],
) -> None:
    url, config = postgres_database
    await _execute(
        url,
        "INSERT INTO mentor_exercise_drafts (id, user_id, project_id, resource_ids, payload, "
        "status, origin, created_at, updated_at) VALUES ('d-1', 'u-1', 'p-1', '[]', '{}', "
        "'pending', 'mentor', now(), now())",
    )
    assert (
        await _scalar(url, "SELECT book_chapter_id FROM mentor_exercise_drafts WHERE id='d-1'")
        is None
    )

    await asyncio.to_thread(command.downgrade, config, "-1")  # 0038 -> 0037
    await asyncio.to_thread(command.downgrade, config, "-1")  # 0037 -> 0036
    assert await _version(url) == "0036_mentor_teaching_mode"
    assert (
        await _scalar(
            url,
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_name='learning_books'",
        )
        == 0
    )
    assert (
        await _scalar(
            url,
            "SELECT COUNT(*) FROM information_schema.columns "
            "WHERE table_name='mentor_exercise_drafts' AND column_name='book_chapter_id'",
        )
        == 0
    )

    await asyncio.to_thread(command.upgrade, config, "head")
    assert await _version(url) == "0038_learning_book_outline_stale"


@pytest.mark.asyncio
async def test_downgrade_refuses_book_origin_draft_on_postgres(
    postgres_database: tuple[str, Config],
) -> None:
    url, config = postgres_database
    await _execute(
        url,
        "INSERT INTO mentor_exercise_drafts (id, user_id, project_id, resource_ids, payload, "
        "status, origin, created_at, updated_at) VALUES ('d-book', 'u-1', 'p-1', '[]', '{}', "
        "'pending', 'book', now(), now())",
    )
    await asyncio.to_thread(command.downgrade, config, "-1")  # 0038 -> 0037
    with pytest.raises(RuntimeError):
        await asyncio.to_thread(command.downgrade, config, "-1")
    assert await _version(url) == "0037_learning_books"
    row = await _scalar(
        url,
        "SELECT origin || ':' || COALESCE(book_chapter_id, '') FROM mentor_exercise_drafts "
        "WHERE id='d-book'",
    )
    assert row == "book:"


@pytest.mark.asyncio
async def test_downgrade_refuses_chapter_linked_draft_on_postgres(
    postgres_database: tuple[str, Config],
) -> None:
    url, config = postgres_database
    await _book(url)
    await _execute(
        url,
        "INSERT INTO learning_book_chapters (id, book_id, position, title, content, citations, "
        "status, version, created_at, updated_at) VALUES ('c-1', 'b-1', 0, '第一章', '', '[]', "
        "'outline', 1, now(), now())",
    )
    await _execute(
        url,
        "INSERT INTO mentor_exercise_drafts (id, user_id, project_id, resource_ids, payload, "
        "status, origin, book_chapter_id, created_at, updated_at) VALUES ('d-linked', 'u-1', "
        "'p-1', '[]', '{}', 'pending', 'mentor', 'c-1', now(), now())",
    )
    with pytest.raises(RuntimeError):
        await asyncio.to_thread(command.downgrade, config, "-1")
    assert await _version(url) == "0038_learning_book_outline_stale"
    row = await _scalar(
        url,
        "SELECT origin || ':' || book_chapter_id FROM mentor_exercise_drafts WHERE id='d-linked'",
    )
    assert row == "mentor:c-1"
    assert await _scalar(url, "SELECT COUNT(*) FROM learning_books") == 1
