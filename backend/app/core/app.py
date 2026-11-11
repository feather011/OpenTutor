"""根应用工厂。

设计依据（design.md D1）：OpenTutor 拥有自己的根应用，全部业务路由直接注册在它上面；
AgentScope 的 `create_app()` 不接受调用方自定义路由，所以业务路由没有别的落点。

本阶段**不挂载** Agent Runtime 子应用（spec：The Agent Runtime is not mounted in this
phase）。但根应用为将来预留了结构：`create_app(sub_apps=...)` 接受 `(前缀, ASGI 应用)`
序列，将来 AgentScope 应用可以作为子应用挂进来，业务代码不需要改动。

健康探针同样通过参数注入：根应用不关心"有哪些组件参与健康判定"，那是探针注册表的职责。

数据库生命周期由根应用负责（design.md D6）：引擎在应用启动时创建一次、关闭时释放，
绝不按请求创建；启动不会隐式建表或改表，表结构只由 Alembic 迁移产生。
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager

from fastapi import FastAPI
from starlette.types import ASGIApp

from app.api.health import router as health_router
from app.api.projects import router as projects_router
from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.core.health import HealthRegistry, Probe
from app.db.health import database_probes
from app.db.session import DatabaseFactory, create_database

__all__ = ["create_app"]

API_TITLE = "OpenTutor Backend"
API_DESCRIPTION = (
    "OpenTutor 学习领域的业务后端。不依赖 AgentScope，Agent Runtime 将来以子应用形式挂载。"
)


def create_app(
    settings: Settings | None = None,
    *,
    probes: Sequence[Probe] = (),
    sub_apps: Sequence[tuple[str, ASGIApp]] = (),
    database_factory: DatabaseFactory = create_database,
) -> FastAPI:
    """构造根应用。

    参数:
        settings: 运行时配置；缺省时读取进程级配置单例。
        probes: 额外的健康检查组件探针。
        sub_apps: 预留的子应用挂载点（路径前缀, ASGI 应用）。本阶段不使用。
        database_factory: 数据库句柄工厂，缺省用 `create_database`。
            测试可以注入替身来隔离数据库。
    """
    resolved = settings if settings is not None else get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        """应用生命周期：启动时创建数据库引擎，关闭时释放。"""
        database = database_factory(resolved.database_url)
        app.state.database = database
        try:
            yield
        finally:
            try:
                await database.dispose()
            finally:
                app.state.database = None

    app = FastAPI(
        title=API_TITLE,
        description=API_DESCRIPTION,
        version="0.1.0",
        docs_url="/docs",
        openapi_url="/openapi.json",
        lifespan=lifespan,
    )

    register_exception_handlers(app)

    registry = HealthRegistry()
    for probe in probes:
        registry.register(probe)
    # 数据库探针在启动之前注册，探针执行时才取引擎：应用尚未启动时如实报告
    # `unavailable`，而不是假装正常。
    for probe in database_probes(lambda: getattr(app.state, "database", None)):
        registry.register(probe)
    app.state.health_registry = registry
    app.state.settings = resolved

    app.include_router(health_router, prefix=resolved.api_prefix)
    app.include_router(projects_router, prefix=resolved.api_prefix)

    for prefix, sub_app in sub_apps:
        app.mount(prefix, sub_app)

    return app
