"""Alembic 迁移环境。

验证目标（tasks.md 2.3 / 2.4 / 3.1 的迁移部分）：

* 空库上 `upgrade head` 与 `downgrade base` 往返成功；
* 版本表是 OpenTutor 自己的 `ot_alembic_version`，与 AgentScope 的 `alembic_version` 无关；
* 迁移可以重复执行，重复执行不产生额外变更；
* 基线迁移不创建任何业务表；业务表由 `0002_learning_projects` 创建。
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

VERSION_TABLE = "ot_alembic_version"


def _database_url(path: Path) -> str:
    return f"sqlite+aiosqlite:///{path.as_posix()}"


def _tables(path: Path) -> set[str]:
    with sqlite3.connect(path) as connection:
        rows = connection.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return {row[0] for row in rows}


def _version_rows(path: Path) -> list[str]:
    with sqlite3.connect(path) as connection:
        rows = connection.execute(f"SELECT version_num FROM {VERSION_TABLE}").fetchall()
    return [row[0] for row in rows]


def test_migration_history_starts_from_the_baseline(
    make_alembic_config: Callable[[str], Config],
) -> None:
    """迁移历史从基线开始，业务表由后续版本新增。"""
    script = ScriptDirectory.from_config(make_alembic_config("sqlite+aiosqlite:///:memory:"))
    assert script.get_base() == "0001_baseline"
    assert script.get_heads() == ["0002_learning_projects"]


def test_upgrade_head_creates_the_opentutor_version_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "upgrade.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert VERSION_TABLE in tables
    # 不使用 Alembic 的默认版本表名，避免与 AgentScope Storage 混淆。
    assert "alembic_version" not in tables
    assert _version_rows(path) == ["0002_learning_projects"]


def test_downgrade_base_returns_to_the_empty_state(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "downgrade.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    command.downgrade(config, "base")

    assert _version_rows(path) == []


def test_migrations_are_repeatable(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """重复执行 `upgrade head` 不产生额外变更；downgrade 后还能再次升级。"""
    path = tmp_path / "repeat.db"
    config = make_alembic_config(_database_url(path))

    command.upgrade(config, "head")
    first = _version_rows(path)
    assert first == ["0002_learning_projects"]

    command.upgrade(config, "head")
    assert _version_rows(path) == first

    command.downgrade(config, "base")
    command.upgrade(config, "head")
    assert _version_rows(path) == first


def test_baseline_migration_creates_no_business_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """基线迁移只建立版本表，不创建任何业务表。"""
    path = tmp_path / "baseline.db"
    command.upgrade(make_alembic_config(_database_url(path)), "0001_baseline")

    tables = _tables(path)
    assert "learning_projects" not in tables
    assert tables - {"sqlite_sequence"} == {VERSION_TABLE}


def test_upgrade_head_creates_the_learning_projects_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """第 3 组之后，最新版本会创建 `learning_projects`。"""
    path = tmp_path / "business-table.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert "learning_projects" in tables
    assert VERSION_TABLE in tables


def test_learning_projects_table_has_the_expected_columns(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """迁移产生的列集合与 ORM 模型一致。"""
    path = tmp_path / "business-columns.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    with sqlite3.connect(path) as connection:
        rows = connection.execute("PRAGMA table_info(learning_projects)").fetchall()
    columns = {row[1] for row in rows}
    not_null = {row[1] for row in rows if row[3] == 1}

    assert columns == {
        "id",
        "name",
        "goal",
        "description",
        "subject",
        "status",
        "user_id",
        "created_at",
        "updated_at",
    }
    # 归属用户必须非空。
    assert "user_id" in not_null


def test_downgrade_removes_the_learning_projects_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """回滚到基线后业务表消失，版本表仍在。"""
    path = tmp_path / "downgrade-business.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    command.downgrade(config, "0001_baseline")

    tables = _tables(path)
    assert "learning_projects" not in tables
    assert VERSION_TABLE in tables
    assert _version_rows(path) == ["0001_baseline"]


def test_upgrade_head_is_idempotent_on_an_already_migrated_database(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "idempotent.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    before = _tables(path)

    command.upgrade(config, "head")

    assert _tables(path) == before
