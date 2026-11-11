"""数据库引擎、会话工厂与会话依赖。"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import Database, create_database

BACKEND_ROOT = Path(__file__).resolve().parents[1]
APP_DIR = BACKEND_ROOT / "app"

#: 应用代码里不允许出现的方言名（tasks.md 2.1：不做按方言分支的判断）。
DIALECT_TOKENS = {
    "sqlite",
    "sqlite+aiosqlite",
    "aiosqlite",
    "postgresql",
    "postgresql+asyncpg",
    "asyncpg",
    "postgres",
    "mysql",
    "mariadb",
}

POSTGRESQL_URL = "postgresql+asyncpg://opentutor:secret@127.0.0.1:5432/opentutor"


async def test_engine_is_created_for_the_sqlite_url(database: Database) -> None:
    """SQLite：异步引擎正常构造。"""
    assert database.engine.url.get_backend_name() == "sqlite"
    assert database.engine.dialect.is_async is True
    assert database.is_disposed is False


async def test_engine_can_connect_and_execute_a_statement(database: Database) -> None:
    async with database.engine.connect() as connection:
        result = await connection.execute(text("SELECT 1"))
    assert result.scalar_one() == 1


async def test_engine_is_created_for_the_postgresql_url() -> None:
    """PostgreSQL：只验证连接串与驱动配置，不建立连接。

    本机没有可用的 PostgreSQL 服务，这里**不**声称通过了真实 PostgreSQL 测试：
    引擎构造不触发建连，构造成功即证明连接串与异步驱动匹配。
    """
    handle = create_database(POSTGRESQL_URL)
    connections: list[object] = []

    @event.listens_for(handle.engine.sync_engine, "connect")
    def _on_connect(dbapi_connection: object, connection_record: object) -> None:
        connections.append(dbapi_connection)

    try:
        assert handle.engine.url.get_backend_name() == "postgresql"
        assert handle.engine.dialect.driver == "asyncpg"
        assert handle.engine.dialect.is_async is True
        # 没有连接被建立：驱动连接回调一次都没有触发。
        assert connections == []
    finally:
        await handle.dispose()


def test_asyncpg_driver_is_installed() -> None:
    """PostgreSQL 异步驱动确实可用（配置层面的前提）。"""
    import asyncpg

    assert asyncpg.__version__


def test_settings_accept_the_postgresql_url() -> None:
    from app.core.config import Settings

    settings = Settings(_env_file=None, database_url=POSTGRESQL_URL)
    assert settings.database_url == POSTGRESQL_URL


async def test_session_factory_creates_a_session(database: Database) -> None:
    session = database.session_factory()
    try:
        assert isinstance(session, AsyncSession)
    finally:
        await session.close()


async def test_session_releases_its_connection_when_closed(database: Database) -> None:
    """会话结束后底层连接被归还并关闭（连接不跨会话复用）。"""
    closed: list[object] = []

    @event.listens_for(database.engine.pool, "close")
    def _on_close(dbapi_connection: object, connection_record: object) -> None:
        closed.append(dbapi_connection)

    async with database.session_factory() as session:
        await session.execute(text("SELECT 1"))
    assert closed, "会话结束后底层连接应当被关闭"


async def test_session_starts_a_transaction_and_ends_it(database: Database) -> None:
    async with database.session_factory() as session:
        assert session.in_transaction() is False
        await session.execute(text("SELECT 1"))
        assert session.in_transaction() is True
    assert session.in_transaction() is False


async def test_commit_persists_the_write(database: Database, probe_table: str) -> None:
    async with database.session_factory() as session:
        await session.execute(
            text(f"INSERT INTO {probe_table} (value) VALUES (:value)"), {"value": "kept"}
        )
        await session.commit()

    async with database.session_factory() as session:
        result = await session.execute(text(f"SELECT value FROM {probe_table}"))
    assert result.scalars().all() == ["kept"]


async def test_rollback_discards_the_write(database: Database, probe_table: str) -> None:
    session = database.session_factory()
    try:
        await session.execute(
            text(f"INSERT INTO {probe_table} (value) VALUES (:value)"), {"value": "dropped"}
        )
        await session.rollback()
    finally:
        await session.close()

    async with database.session_factory() as session:
        result = await session.execute(text(f"SELECT value FROM {probe_table}"))
    assert result.scalars().all() == []


async def test_session_scope_commits_on_success(database: Database, probe_table: str) -> None:
    async with database.session_scope() as session:
        await session.execute(
            text(f"INSERT INTO {probe_table} (value) VALUES (:value)"), {"value": "committed"}
        )

    async with database.session_factory() as session:
        result = await session.execute(text(f"SELECT value FROM {probe_table}"))
    assert result.scalars().all() == ["committed"]


async def test_session_scope_rolls_back_on_error(database: Database, probe_table: str) -> None:
    with pytest.raises(RuntimeError, match="boom"):
        async with database.session_scope() as session:
            await session.execute(
                text(f"INSERT INTO {probe_table} (value) VALUES (:value)"), {"value": "rolled-back"}
            )
            raise RuntimeError("boom")

    async with database.session_factory() as session:
        result = await session.execute(text(f"SELECT value FROM {probe_table}"))
    assert result.scalars().all() == []


async def test_dispose_is_idempotent(database_url: str) -> None:
    handle = create_database(database_url)
    await handle.dispose()
    assert handle.is_disposed is True
    await handle.dispose()
    assert handle.is_disposed is True


def test_memory_database_uses_a_shared_connection() -> None:
    """内存库必须整进程共用，否则每次连接都是一个空库。"""
    handle = create_database("sqlite+aiosqlite:///:memory:")
    assert handle.engine.pool.__class__.__name__ == "StaticPool"


def test_file_database_does_not_reuse_connections(database_url: str) -> None:
    """文件库不跨会话复用连接，避免异步连接跨事件循环复用。"""
    handle = create_database(database_url)
    assert handle.engine.pool.__class__.__name__ == "NullPool"


def test_network_url_without_database_name_is_rejected() -> None:
    with pytest.raises(ValueError, match="缺少数据库名"):
        create_database("postgresql+asyncpg://user@127.0.0.1:5432/")


def test_missing_local_directory_is_created(tmp_path: Path) -> None:
    """文件数据库的父目录不存在时自动创建，默认连接串才能零配置启动。"""
    target = tmp_path / "nested" / "dir" / "opentutor.db"
    create_database(f"sqlite+aiosqlite:///{target.as_posix()}")
    assert target.parent.is_dir()
    assert not target.exists(), "创建目录不应顺带创建数据库文件"


def test_network_database_does_not_create_local_directories(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """网络数据库的库名不是本地路径，不应该被当成目录创建。"""
    monkeypatch.chdir(tmp_path)
    create_database(POSTGRESQL_URL)
    assert list(tmp_path.iterdir()) == []


def test_application_code_does_not_branch_on_the_database_dialect() -> None:
    """应用代码里不应出现"当前是哪种数据库"的判断（tasks.md 2.1）。"""
    violations: list[str] = []
    for path in sorted(APP_DIR.rglob("*.py")):
        relative = path.relative_to(BACKEND_ROOT)
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Attribute) and node.attr == "get_backend_name":
                violations.append(f"{relative}:{node.lineno} 调用 get_backend_name()")
            if isinstance(node, ast.Attribute) and node.attr == "dialect":
                violations.append(f"{relative}:{node.lineno} 访问 dialect")
            if isinstance(node, ast.Compare):
                operands = [node.left, *node.comparators]
                for operand in operands:
                    if (
                        isinstance(operand, ast.Constant)
                        and isinstance(operand.value, str)
                        and operand.value.lower() in DIALECT_TOKENS
                    ):
                        violations.append(f"{relative}:{node.lineno} 比较数据库方言名")
    assert violations == [], "应用代码不应按方言分支：" + "; ".join(violations)
