"""异步引擎、会话工厂与会话依赖。

设计依据（design.md D6）：SQLite（开发）与 PostgreSQL（生产）只通过连接串切换，
不引入方言抽象层——应用代码里没有"当前是哪种数据库"的判断，模型定义、查询语句
与事务语义在两种后端上完全一致。

连接池策略
----------
统一使用 `NullPool`：每次借出连接都新建一条、用完立即关闭。
异步驱动的连接与事件循环绑定，一旦被连接池复用，另一个事件循环再取到这条连接
就会触发"future 关联到另一个事件循环"之类的错误。测试装置的每个用例、应用生命周期
各自使用独立的事件循环，因此当前阶段不做连接复用是最稳的选择。
代价是生产环境没有连接复用；后续若要引入连接池，应作为独立变更处理。

唯一的形态分支是"内存数据库"：`sqlite+aiosqlite:///:memory:` 若按 `NullPool` 处理，
每次连接都是一个全新的空库，读写会得到"表不存在"。因此内存库改用 `StaticPool`，
让整进程共用同一个内存库。这个判断只看连接串指向的目标，不看驱动名。

生命周期
--------
引擎属于应用，不属于请求：应用启动时创建一次，关闭时释放。
会话属于工作单元：请求级会话由 `get_session` 依赖管理，业务代码也可以用
`Database.session_scope()` 显式圈定一个工作单元。
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Request
from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool, StaticPool

__all__ = ["Database", "create_database", "get_session"]

DatabaseFactory = Callable[[str], "Database"]


class Database:
    """应用级数据库句柄：持有引擎与会话工厂。"""

    def __init__(self, engine: AsyncEngine) -> None:
        self.engine = engine
        self.session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
            engine,
            class_=AsyncSession,
            # 提交后不失效对象，避免提交之后在会话外访问属性触发异步懒加载。
            expire_on_commit=False,
        )
        self._disposed = False

    @property
    def is_disposed(self) -> bool:
        """引擎是否已释放。"""
        return self._disposed

    async def dispose(self) -> None:
        """释放引擎。重复调用是安全的。"""
        if self._disposed:
            return
        await self.engine.dispose()
        self._disposed = True

    @asynccontextmanager
    async def session_scope(self) -> AsyncIterator[AsyncSession]:
        """工作单元：正常结束提交，出错回滚，无论如何都关闭会话。"""
        session = self.session_factory()
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


def _targets_memory_database(url: URL) -> bool:
    """连接串是否指向进程内的内存库。

    判据只依赖连接串的目标，不依赖驱动名：

    * 数据库名为 `:memory:` 或为空 → 内存库；
    * 查询串带 `mode=memory` → 内存库；
    * 其余 → 文件或网络数据库。
    """
    database = url.database or ""
    if database in {":memory:", ""}:
        return True
    mode = url.query.get("mode", "")
    if isinstance(mode, tuple):
        mode = mode[0] if mode else ""
    return mode.lower() == "memory"


def _ensure_local_directory(url: URL) -> None:
    """本地文件型数据库：确保父目录存在。

    文件数据库的父目录必须已经存在，否则第一次连接就会报
    "unable to open database file"——默认连接串 `sqlite+aiosqlite:///./var/opentutor.db`
    依赖这一点才能在全新检出后零配置启动。

    判据只依赖连接串的目标：带主机名的是网络数据库（没有本地目录），
    内存库也不需要目录。这里不判断数据库方言。
    """
    if url.host or _targets_memory_database(url):
        return
    database = url.database or ""
    if not database:
        return
    path = Path(database)
    if not path.is_absolute():
        path = Path.cwd() / path
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
    except OSError:
        # 建目录只是便利措施：失败不阻断启动，后续连接会如实报出不可达。
        pass


def create_database(database_url: str, *, echo: bool = False) -> Database:
    """按连接串创建应用级数据库句柄。

    这里只构造引擎，不建立连接、不创建任何表：建连发生在第一次真正使用引擎时，
    表结构只由 Alembic 迁移产生（spec：Starting the application SHALL NOT
    implicitly create or alter database schema）。
    """
    url = make_url(database_url)
    if url.host and not url.database:
        raise ValueError(f"连接串缺少数据库名: {database_url!r}")

    _ensure_local_directory(url)

    if _targets_memory_database(url):
        engine = create_async_engine(url, echo=echo, poolclass=StaticPool)
    else:
        engine = create_async_engine(url, echo=echo, poolclass=NullPool)
    return Database(engine)


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """请求级会话依赖。

    事务边界由业务层显式控制：需要落库的写操作调用 `await session.commit()`，
    由业务层决定"一次业务写入是一个事务"；处理器抛错时本依赖回滚未提交的事务，
    并保证会话一定关闭。
    """
    database: Database = request.app.state.database
    session = database.session_factory()
    try:
        yield session
    except Exception:
        await session.rollback()
        raise
    finally:
        await session.close()
