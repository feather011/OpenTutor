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

import asyncio
import logging
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from starlette.types import ASGIApp

from app.api.activities import create_activities_router
from app.api.assessments import create_assessments_router
from app.api.auth import create_auth_router
from app.api.health import router as health_router
from app.api.knowledge import create_knowledge_router
from app.api.learning_books import create_learning_books_router
from app.api.learning_path import create_learning_path_router
from app.api.mentor import create_mentor_router
from app.api.plan import create_plan_router
from app.api.practice import create_practice_router
from app.api.projects import create_projects_router
from app.api.question_bank import create_question_bank_router, create_review_router
from app.api.resources import create_resources_router
from app.api.tasks import create_tasks_router
from app.core.config import Settings, get_settings
from app.core.csrf import OriginGuardMiddleware
from app.core.errors import register_exception_handlers
from app.core.health import HealthRegistry, Probe
from app.core.identity import IdentityResolver, SessionReader, build_identity_resolver
from app.core.secret_box import secret_box_from_config
from app.db.health import database_probes
from app.db.session import DatabaseFactory, create_database
from app.domain.auth import AuthService
from app.domain.learning_book_chapters import ChapterPreviewService
from app.domain.learning_book_outline import LearningBookOutlineService
from app.domain.learning_book_practice import LearningBookPracticeService
from app.domain.learning_path_generation_service import LearningPathGenerationService
from app.domain.mentor import MentorRunRegistry, MentorService
from app.domain.mentor_credentials import MentorCredentialService
from app.domain.public_connection import ConnectionFactory, open_public_connection

__all__ = ["create_app"]

logger = logging.getLogger("opentutor.app")

API_TITLE = "OpenTutor Backend"
API_DESCRIPTION = (
    "OpenTutor 学习领域的业务后端。不依赖 AgentScope，Agent Runtime 将来以子应用形式挂载。\n\n"
    "**认证方式**：默认使用服务端会话，会话令牌由 `POST /api/auth/login` 下发的 httpOnly "
    "Cookie 承载；业务请求必须携带有效会话。`X-User-ID` 请求头是**显式开启的开发开关**"
    "（`OT_AUTH_MODE=header`），默认配置下不被接受。"
)


def create_app(
    settings: Settings | None = None,
    *,
    probes: Sequence[Probe] = (),
    sub_apps: Sequence[tuple[str, ASGIApp]] = (),
    database_factory: DatabaseFactory = create_database,
    identity_resolver: IdentityResolver | None = None,
    mentor_runtime: object | None = None,
    web_connection_factory: ConnectionFactory = open_public_connection,
) -> FastAPI:
    """构造根应用。

    参数:
        settings: 运行时配置；缺省时读取进程级配置单例。
        probes: 额外的健康检查组件探针。
        sub_apps: 预留的子应用挂载点（路径前缀, ASGI 应用）。本阶段不使用。
        database_factory: 数据库句柄工厂，缺省用 `create_database`。
            测试可以注入替身来隔离数据库。
        identity_resolver: 身份解析依赖，缺省按 `OT_AUTH_MODE` 构造。
            注入替身即可替换整个认证机制，业务处理代码无需改动。
    """
    resolved = settings if settings is not None else get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        """应用生命周期：创建数据库、mentor 服务与周期恢复任务。"""
        database = database_factory(resolved.database_url)
        app.state.database = database
        app.state.mentor_service = None
        app.state.learning_path_generator = None
        app.state.learning_book_outline = None
        app.state.learning_book_chapters = None
        app.state.learning_book_practice = None
        sweep_task: asyncio.Task[None] | None = None
        try:
            if resolved.mentor_enabled:
                runtime: Any = mentor_runtime
                if runtime is None:
                    if resolved.mentor_fake_runtime:
                        from app.mentor.fake_runtime import FakeMentorRuntime

                        logger.warning(
                            "OT_MENTOR_FAKE_RUNTIME=true：导师使用确定性假 Runtime，不调用模型。"
                        )
                        runtime = FakeMentorRuntime()
                    else:
                        try:
                            from app.mentor.agentscope_runtime import AgentScopeRuntime
                        except ImportError:
                            logger.exception(
                                "Mentor is enabled but AgentScope is not installed; "
                                "mentor endpoints will report mentor_runtime_unavailable."
                            )
                            runtime = None
                        else:
                            runtime = AgentScopeRuntime()
                if runtime is not None:
                    box = secret_box_from_config(resolved.mentor_credential_key.get_secret_value())
                    credentials = MentorCredentialService(
                        database.session_factory,
                        box,
                        validator=runtime.validate_credential,
                    )
                    registry = MentorRunRegistry()
                    service = MentorService(
                        database.session_factory, resolved, runtime, credentials, registry
                    )
                    app.state.mentor_service = service
                    app.state.learning_path_generator = LearningPathGenerationService(
                        database.session_factory, runtime, credentials
                    )
                    app.state.learning_book_outline = LearningBookOutlineService(
                        database.session_factory, runtime, credentials
                    )
                    app.state.learning_book_chapters = ChapterPreviewService(
                        database.session_factory, runtime, credentials
                    )
                    app.state.learning_book_practice = LearningBookPracticeService(
                        database.session_factory, runtime, credentials, service
                    )
                    await service.recover_stale_runs()

                    async def sweep() -> None:
                        while True:
                            await asyncio.sleep(resolved.mentor_stale_sweep_seconds)
                            try:
                                await service.recover_stale_runs()
                            except Exception:
                                logger.exception("Mentor stale-run sweep failed")

                    sweep_task = asyncio.create_task(sweep())
            yield
        finally:
            if sweep_task is not None:
                sweep_task.cancel()
                try:
                    await sweep_task
                except asyncio.CancelledError:
                    pass
            app.state.mentor_service = None
            app.state.learning_path_generator = None
            app.state.learning_book_outline = None
            app.state.learning_book_chapters = None
            app.state.learning_book_practice = None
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

    if resolved.trusted_origins:
        # 只有显式配置白名单时才启用跨站来源校验；留空保持本地开发的既有行为。
        app.add_middleware(OriginGuardMiddleware, trusted_origins=resolved.trusted_origins)

    registry = HealthRegistry()
    for probe in probes:
        registry.register(probe)
    # 数据库探针在启动之前注册，探针执行时才取引擎：应用尚未启动时如实报告
    # `unavailable`，而不是假装正常。
    for probe in database_probes(lambda: getattr(app.state, "database", None)):
        registry.register(probe)
    app.state.health_registry = registry
    app.state.settings = resolved

    resolver = (
        identity_resolver
        if identity_resolver is not None
        else build_identity_resolver(
            resolved.auth_mode,
            session_reader=_session_reader(app),
            cookie_name=resolved.auth_cookie_name,
        )
    )
    app.state.identity_resolver = resolver

    if resolved.auth_mode == "header":
        # 开发开关被显式打开时必须在日志里响一声：这个模式下没有鉴权，
        # 任何人都能凭一个请求头选择自己的身份。
        logger.warning(
            "OT_AUTH_MODE=header：当前使用开发身份请求头 X-User-ID，没有服务端鉴权。"
            "该配置只用于本地开发，不要部署到可被他人访问的环境。"
        )

    if not resolved.auth_cookie_secure and not _is_loopback(resolved.host):
        # 绑定到非环回地址却关闭 Secure：7 天有效的会话令牌会以明文上网。
        logger.warning(
            "OT_AUTH_COOKIE_SECURE=false 且监听地址 %s 不是环回：会话 Cookie 会以明文传输。"
            "生产环境必须启用 HTTPS，并把 OT_AUTH_COOKIE_SECURE 设为 true。",
            resolved.host,
        )

    app.include_router(health_router, prefix=resolved.api_prefix)
    app.include_router(create_auth_router(resolved), prefix=resolved.api_prefix)

    async def before_project_delete(user_id: str, project_id: str) -> None:
        service = getattr(app.state, "mentor_service", None)
        if service is not None:
            await service.begin_project_deletion(user_id, project_id)

    async def after_project_delete(user_id: str, project_id: str, success: bool) -> None:
        del user_id, success
        service = getattr(app.state, "mentor_service", None)
        if service is not None:
            try:
                await service.finish_project_deletion(project_id)
            except Exception:
                logger.exception("Failed to clear mentor project-deletion guard")

    app.include_router(
        create_projects_router(
            resolver,
            before_delete=before_project_delete,
            after_delete=after_project_delete,
        ),
        prefix=resolved.api_prefix,
    )
    app.include_router(
        create_resources_router(resolver, web_connection_factory=web_connection_factory),
        prefix=resolved.api_prefix,
    )
    app.include_router(create_practice_router(resolver), prefix=resolved.api_prefix)
    app.include_router(create_tasks_router(resolver), prefix=resolved.api_prefix)
    app.include_router(create_knowledge_router(resolver), prefix=resolved.api_prefix)
    app.include_router(create_learning_path_router(resolver), prefix=resolved.api_prefix)
    app.include_router(create_assessments_router(resolver), prefix=resolved.api_prefix)
    app.include_router(create_activities_router(resolver), prefix=resolved.api_prefix)
    app.include_router(create_plan_router(resolver), prefix=resolved.api_prefix)
    app.include_router(create_question_bank_router(resolver), prefix=resolved.api_prefix)
    app.include_router(create_review_router(resolver), prefix=resolved.api_prefix)
    if resolved.mentor_enabled:
        app.include_router(create_mentor_router(resolver), prefix=resolved.api_prefix)
        app.include_router(create_learning_books_router(resolver), prefix=resolved.api_prefix)

    for prefix, sub_app in sub_apps:
        app.mount(prefix, sub_app)

    return app


def _is_loopback(host: str) -> bool:
    """监听地址是否只在本机可达。"""
    return host.strip().lower() in {"127.0.0.1", "::1", "localhost"}


def _session_reader(app: FastAPI) -> SessionReader:
    """把会话令牌换成账号标识的查询，供身份解析层使用。

    查询走应用级数据库句柄，**每请求一个工作单元**：会话记录是持久化的，
    所以服务重启后已签发的会话仍然有效。应用尚未启动时（没有引擎）一律视为无会话。
    """

    async def read(token: str) -> str | None:
        database = getattr(app.state, "database", None)
        if database is None:
            return None
        async with database.session_factory() as session:
            return await AuthService(session).resolve_user_id(token)

    return read
