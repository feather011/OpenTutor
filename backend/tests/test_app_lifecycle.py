"""应用生命周期与数据库的衔接。

验证目标：

* 引擎在应用启动时创建一次、关闭时释放，不按请求创建；
* 健康端点如实报告数据库可达性与迁移状态；
* 请求级会话在处理器失败时回滚事务。
"""

from __future__ import annotations

from pathlib import Path
from typing import Annotated

import pytest  # noqa: F401  (保留给后续用例使用的导入位置)
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.app import create_app
from app.core.config import Settings
from app.db.session import Database, get_session


def _settings(database_url: str) -> Settings:
    return Settings(
        _env_file=None,
        database_url=database_url,
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
    )


def test_engine_is_created_on_startup_and_disposed_on_shutdown(settings: Settings) -> None:
    app = create_app(settings)
    assert not hasattr(app.state, "database")

    with TestClient(app) as client:
        database = app.state.database
        assert isinstance(database, Database)
        assert database.is_disposed is False
        assert client.get("/api/health").status_code == 200

    # 断言顺序有意义：mypy 在同一函数里收窄 `database.is_disposed` 这类属性表达式之后，
    # 会把后面的 `app.state.database is None` 误判为不可达。先判状态、后判释放。
    assert app.state.database is None
    assert database.is_disposed


def test_the_engine_is_shared_by_all_requests(settings: Settings) -> None:
    """同一个引擎服务所有请求：引擎不是按请求创建的。"""
    app = create_app(settings)
    with TestClient(app) as client:
        client.get("/api/health")
        first = app.state.database
        client.get("/api/health")
        assert app.state.database is first


def test_health_endpoint_reports_database_reachability(settings: Settings) -> None:
    """数据库可达，但尚未迁移：可达性正常，结构组件不健康。"""
    app = create_app(settings)
    with TestClient(app) as client:
        payload = client.get("/api/health").json()

    assert payload["status"] == "unhealthy"
    assert payload["components"]["database"]["state"] == "ok"
    assert payload["components"]["database_schema"]["state"] == "unhealthy"


def test_health_endpoint_is_ok_after_migrations(migrated_database_url: str) -> None:
    app = create_app(_settings(migrated_database_url))
    with TestClient(app) as client:
        payload = client.get("/api/health").json()

    assert payload["status"] == "ok"
    assert payload["components"]["database"]["state"] == "ok"
    assert payload["components"]["database_schema"]["state"] == "ok"


def test_health_endpoint_is_unhealthy_when_the_database_is_unreachable(
    tmp_path: Path,
) -> None:
    """数据库打不开时，健康端点如实报告不健康。"""
    blocker = tmp_path / "not-a-directory"
    blocker.write_text("x", encoding="utf-8")
    url = f"sqlite+aiosqlite:///{(blocker / 'broken.db').as_posix()}"
    app = create_app(_settings(url))
    with TestClient(app) as client:
        payload = client.get("/api/health").json()

    assert payload["status"] == "unhealthy"
    assert payload["components"]["database"]["state"] == "unhealthy"


async def test_session_dependency_rolls_back_when_the_handler_fails(
    settings: Settings,
    app: FastAPI,
    database: Database,
    probe_table: str,
) -> None:
    """处理器抛错 → 请求级会话回滚未提交的事务。"""

    @app.get("/_test/boom")
    async def boom(session: Annotated[AsyncSession, Depends(get_session)]) -> dict[str, str]:
        await session.execute(text(f"INSERT INTO {probe_table} (value) VALUES ('rolled-back')"))
        raise RuntimeError("boom")

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/_test/boom")

    assert response.status_code == 500
    assert response.json()["code"]

    async with database.session_factory() as session:
        result = await session.execute(text(f"SELECT value FROM {probe_table}"))
    assert result.scalars().all() == []


async def test_session_dependency_serves_the_application_engine(
    settings: Settings,
    app: FastAPI,
    database: Database,
) -> None:
    """请求级会话绑定的是应用级引擎，不是每请求新建的引擎。"""

    @app.get("/_test/session")
    async def probe(session: Annotated[AsyncSession, Depends(get_session)]) -> dict[str, bool]:
        await session.execute(text("SELECT 1"))
        return {"in_transaction": session.in_transaction()}

    with TestClient(app) as client:
        payload = client.get("/_test/session").json()

    assert payload == {"in_transaction": True}
    assert database.is_disposed is False
