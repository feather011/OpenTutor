"""数据库健康探针。"""

from __future__ import annotations

from pathlib import Path

from app.db.health import (
    ALEMBIC_VERSION_TABLE,
    connectivity_status,
    database_probes,
    schema_status,
)
from app.db.session import Database, create_database


async def test_connectivity_is_ok_when_the_database_is_reachable(database: Database) -> None:
    status = await connectivity_status(database)
    assert status.name == "database"
    assert status.state == "ok"
    assert status.message is None


async def test_connectivity_is_unhealthy_when_the_database_is_unreachable(
    tmp_path: Path,
) -> None:
    """数据库文件无法打开：连接必然失败。

    用一个普通文件占住父目录，让 SQLite 打不开数据库文件——这是"库不可达"的
    真实形态（目录缺失会由数据库层自动补齐，不构成不可达）。
    """
    blocker = tmp_path / "not-a-directory"
    blocker.write_text("x", encoding="utf-8")
    url = f"sqlite+aiosqlite:///{(blocker / 'broken.db').as_posix()}"
    handle = create_database(url)
    try:
        status = await connectivity_status(handle)
    finally:
        await handle.dispose()
    assert status.name == "database"
    assert status.state == "unhealthy"
    assert "数据库不可达" in (status.message or "")


async def test_schema_is_unhealthy_before_migrations(database: Database) -> None:
    status = await schema_status(database)
    assert status.name == "database_schema"
    assert status.state == "unhealthy"
    assert ALEMBIC_VERSION_TABLE in (status.message or "")


async def test_schema_is_ok_after_migrations(migrated_database_url: str) -> None:
    handle = create_database(migrated_database_url)
    try:
        status = await schema_status(handle)
    finally:
        await handle.dispose()
    assert status.name == "database_schema"
    assert status.state == "ok"


async def test_probes_report_unavailable_before_the_app_starts() -> None:
    """应用尚未启动（没有引擎）时如实报告 unavailable，而不是假装正常。"""
    probes = database_probes(lambda: None)
    assert len(probes) == 2
    for probe in probes:
        status = await probe()
        assert status.state == "unavailable"
        assert "尚未启动" in (status.message or "")


async def test_probes_report_the_database_state_when_the_app_is_running(
    database: Database,
) -> None:
    probes = database_probes(lambda: database)
    names = [(await probe()).name for probe in probes]
    assert names == ["database", "database_schema"]
