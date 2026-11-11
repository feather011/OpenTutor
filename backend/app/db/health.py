"""数据库健康探针。

与 `app.core.health` 的分工：core 只定义"组件状态 + 探针注册表"这一通用契约，
数据库相关的探测实现在这里。探测只使用 SQLAlchemy 的通用能力（`SELECT 1`
与 SQLAlchemy Inspector），不出现按后端分支的判断，因此同一份代码对 SQLite
与 PostgreSQL 都成立。

两个组件分开报告：

* `database` —— 数据库是否可达；
* `database_schema` —— OpenTutor 自己的迁移是否已应用（版本表是否就位）。
"""

from __future__ import annotations

from collections.abc import Callable

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection

from app.core.health import ComponentStatus, Probe
from app.db.session import Database

__all__ = [
    "ALEMBIC_VERSION_TABLE",
    "connectivity_status",
    "database_probes",
    "schema_status",
]

#: OpenTutor 自己的迁移版本表（design.md D2），与 AgentScope 的 `alembic_version` 无关。
ALEMBIC_VERSION_TABLE = "ot_alembic_version"


def _table_names(connection: Connection) -> list[str]:
    """同步连接上读取表名（Inspector 只提供同步接口）。"""
    return inspect(connection).get_table_names()


async def connectivity_status(database: Database) -> ComponentStatus:
    """探测数据库是否可达：执行一次 `SELECT 1`。"""
    try:
        async with database.engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    except Exception as exc:
        return ComponentStatus("database", "unhealthy", f"数据库不可达: {exc}")
    return ComponentStatus("database", "ok")


async def schema_status(database: Database) -> ComponentStatus:
    """探测迁移状态：OpenTutor 自己的版本表是否已经建立。"""
    try:
        async with database.engine.connect() as connection:
            tables = await connection.run_sync(_table_names)
    except Exception as exc:
        return ComponentStatus("database_schema", "unhealthy", f"无法读取数据库结构: {exc}")
    if ALEMBIC_VERSION_TABLE not in tables:
        return ComponentStatus(
            "database_schema",
            "unhealthy",
            f"尚未执行数据库迁移（缺少版本表 {ALEMBIC_VERSION_TABLE}），"
            "请运行 alembic upgrade head",
        )
    return ComponentStatus("database_schema", "ok")


def database_probes(resolve: Callable[[], Database | None]) -> list[Probe]:
    """构造数据库相关的组件探针。

    `resolve` 在探针执行时才取数据库句柄，因此探针可以在应用启动之前注册；
    应用尚未启动（还没有引擎）时如实报告 `unavailable`，而不是假装正常。
    """

    async def connectivity() -> ComponentStatus:
        handle = resolve()
        if handle is None:
            return ComponentStatus("database", "unavailable", "应用尚未启动，数据库引擎未创建")
        return await connectivity_status(handle)

    async def schema() -> ComponentStatus:
        handle = resolve()
        if handle is None:
            return ComponentStatus(
                "database_schema", "unavailable", "应用尚未启动，数据库引擎未创建"
            )
        return await schema_status(handle)

    return [connectivity, schema]
