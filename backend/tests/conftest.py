"""测试装置。

设计要点（spec：The test harness runs offline against an isolated database）：

* 全部用例离线执行：不访问网络，不依赖外部服务；
* 每个用例拿到**独立**的 SQLite 文件（`tmp_path`），互不干扰；
* 构造 `Settings` 时显式传入 `_env_file=None`，避免读到开发机上的 `.env`；
  环境变量仍然生效（init 参数优先级最高），所以环境覆盖行为仍可被测到；
* 整轮测试期间开发库文件不得被创建或修改（会话级断言）。
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.app import create_app
from app.core.config import DEFAULT_DATABASE_URL, Settings
from app.core.identity import IdentityResolver, build_identity_resolver
from app.db.session import Database, create_database

BACKEND_ROOT = Path(__file__).resolve().parents[1]
ALEMBIC_INI = BACKEND_ROOT / "alembic.ini"
ALEMBIC_DIR = BACKEND_ROOT / "alembic"

#: 仅供测试使用的临时表名。它不是业务表，用完即弃。
PROBE_TABLE = "db_probe"


def dev_database_path() -> Path:
    """开发库文件路径（相对 `backend/` 目录）。"""
    url = make_url(DEFAULT_DATABASE_URL)
    return BACKEND_ROOT / (url.database or "")


async def create_probe_table(engine: AsyncEngine) -> None:
    """建一张仅供测试使用的临时表。"""
    async with engine.begin() as connection:
        await connection.execute(
            text(
                f"CREATE TABLE IF NOT EXISTS {PROBE_TABLE} "
                "(id INTEGER PRIMARY KEY, value TEXT NOT NULL)"
            )
        )


@pytest.fixture(scope="session", autouse=True)
def dev_database_untouched() -> Iterator[None]:
    """整轮测试期间开发库文件不得被创建或修改。"""
    path = dev_database_path()
    before = (path.stat().st_mtime_ns, path.stat().st_size) if path.exists() else None
    yield
    if before is None:
        assert not path.exists(), f"测试期间不应创建开发数据库: {path}"
    else:
        assert path.exists(), f"测试期间开发数据库不应消失: {path}"
        assert (path.stat().st_mtime_ns, path.stat().st_size) == before, (
            f"测试期间不应修改开发数据库: {path}"
        )


@pytest.fixture
def database_path(tmp_path: Path) -> Path:
    """每个用例独立的 SQLite 文件路径（文件本身不创建）。"""
    return tmp_path / "opentutor-test.db"


@pytest.fixture
def database_url(database_path: Path) -> str:
    """指向独立数据库文件的连接串。"""
    return f"sqlite+aiosqlite:///{database_path.as_posix()}"


@pytest.fixture
def settings(database_url: str) -> Settings:
    """确定性配置：不受开发机 `.env` 影响。"""
    return Settings(
        _env_file=None,
        database_url=database_url,
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
    )


@pytest.fixture
async def database(database_url: str) -> AsyncIterator[Database]:
    """独立的数据库句柄（引擎 + 会话工厂）。"""
    handle = create_database(database_url)
    try:
        yield handle
    finally:
        await handle.dispose()


@pytest.fixture
async def session(database: Database) -> AsyncIterator[AsyncSession]:
    """独立会话。"""
    async with database.session_factory() as open_session:
        yield open_session


@pytest.fixture
async def probe_table(database: Database) -> str:
    """建好临时测试表，返回表名。"""
    await create_probe_table(database.engine)
    return PROBE_TABLE


@pytest.fixture
def make_alembic_config() -> Callable[[str], Config]:
    """构造指向 OpenTutor 自有迁移环境的 Alembic 配置。"""

    def factory(database_url: str) -> Config:
        config = Config(str(ALEMBIC_INI))
        config.set_main_option("script_location", str(ALEMBIC_DIR))
        # ConfigParser 用 `%` 做插值，字面量 `%` 需要转义。
        config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
        return config

    return factory


@pytest.fixture
def migrated_database_url(tmp_path: Path, make_alembic_config: Callable[[str], Config]) -> str:
    """已经执行过迁移的数据库连接串。"""
    path = tmp_path / "opentutor-migrated.db"
    url = f"sqlite+aiosqlite:///{path.as_posix()}"
    command.upgrade(make_alembic_config(url), "head")
    return url


@pytest.fixture
def header_identity_resolver() -> IdentityResolver:
    """业务 API 测试使用的**开发身份**解析器（`X-User-ID` 请求头）。

    默认身份模式是 `session`，它要求携带服务端会话；业务 API 的用例在一个个请求上
    声明"我是谁"远比逐个用例去登录要直接，因此这些用例显式装配 header 模式。
    session 模式自身的语义由 `tests/test_identity.py` 按模式单独覆盖，不靠这里兜。
    """
    return build_identity_resolver("header")


@pytest.fixture
def app(settings: Settings, header_identity_resolver: IdentityResolver) -> FastAPI:
    """被测根应用。"""
    return create_app(settings, identity_resolver=header_identity_resolver)


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    """HTTP 客户端（进入上下文以触发应用生命周期）。"""
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def migrated_settings(migrated_database_url: str) -> Settings:
    """指向**已迁移**数据库的确定性配置。

    业务表只能由迁移产生（spec：Schema changes happen only through migrations），
    因此涉及业务表的用例必须连一个跑过 `alembic upgrade head` 的库。
    """
    return Settings(
        _env_file=None,
        database_url=migrated_database_url,
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
    )


@pytest.fixture
def migrated_app(
    migrated_settings: Settings, header_identity_resolver: IdentityResolver
) -> FastAPI:
    """连接已迁移数据库的被测应用（开发身份解析器，见 `header_identity_resolver`）。"""
    return create_app(migrated_settings, identity_resolver=header_identity_resolver)


@pytest.fixture
def migrated_client(migrated_app: FastAPI) -> Iterator[TestClient]:
    """连接已迁移数据库的 HTTP 客户端。"""
    with TestClient(migrated_app) as test_client:
        yield test_client


@pytest.fixture
async def migrated_session(migrated_database_url: str) -> AsyncIterator[AsyncSession]:
    """连到已迁移数据库的会话。"""
    handle = create_database(migrated_database_url)
    try:
        async with handle.session_factory() as open_session:
            yield open_session
    finally:
        await handle.dispose()
