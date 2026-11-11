"""OpenTutor 自有的 Alembic 运行环境（design.md D2）。

与 AgentScope 的迁移环境完全独立：

* 使用 OpenTutor 自己的 `Base.metadata`（`app.db.base`）；
* 版本表是 `ot_alembic_version`，不是默认的 `alembic_version`；
* 连接串来自应用配置（`DATABASE_URL` / `OT_DATABASE_URL`），ini 里不硬编码地址或凭据。

导入 `app.models` 是为了让所有业务模型都注册进 `Base.metadata`；
本阶段还没有业务模型，该包是空占位。
"""

from __future__ import annotations

import asyncio
import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy.engine import URL, Connection, make_url

# 让 `alembic` 命令在 backend/ 之外被调用时也能找到 app 包。
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app.models  # noqa: F401  # 确保模型已注册到 Base.metadata
from app.core.config import get_settings
from app.db.base import Base
from app.db.session import create_database

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

#: OpenTutor 自己的迁移版本表，与 AgentScope 的 `alembic_version` 互不干扰。
ALEMBIC_VERSION_TABLE = "ot_alembic_version"


def _resolve_url() -> str:
    """迁移使用的连接串。

    优先级：alembic.ini 中的 `sqlalchemy.url`（测试可程序化覆盖）→ 应用配置。
    """
    configured = config.get_main_option("sqlalchemy.url")
    if configured:
        return configured
    return get_settings().database_url


# 统一的连接串来源：写回配置供 `async_engine_from_config` 使用。
# ConfigParser 用 `%` 做插值，因此字面量 `%` 要转义成 `%%`。
_configured_url = _resolve_url()
config.set_main_option("sqlalchemy.url", _configured_url.replace("%", "%%"))

MIGRATION_URL = make_url(config.get_main_option("sqlalchemy.url"))
MIGRATION_URL_STRING = config.get_main_option("sqlalchemy.url")


def _needs_batch_mode(url: URL) -> bool:
    """SQLite 需要 batch 模式：它的 `ALTER TABLE` 能力有限。"""
    return url.get_backend_name() == "sqlite"


def run_migrations_offline() -> None:
    """离线模式：只生成 SQL 脚本，不连接数据库。"""
    context.configure(
        url=MIGRATION_URL,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        version_table=ALEMBIC_VERSION_TABLE,
        render_as_batch=_needs_batch_mode(MIGRATION_URL),
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    """在同步连接上执行迁移。"""
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        version_table=ALEMBIC_VERSION_TABLE,
        render_as_batch=_needs_batch_mode(make_url(connection.engine.url)),
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """建立异步连接并执行迁移。

    引擎构造复用应用层的 `create_database`：连接串的处理（本地目录、连接池）
    只有一处实现，迁移与应用对同一个库的理解不会分叉。
    """
    database = create_database(MIGRATION_URL_STRING)
    try:
        async with database.engine.connect() as connection:
            await connection.run_sync(do_run_migrations)
    finally:
        await database.dispose()


def run_migrations_online() -> None:
    """在线模式入口。"""
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
