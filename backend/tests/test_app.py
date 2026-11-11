"""根应用结构测试。

对应 spec：
* OpenTutor owns its own root application；
* The Agent Runtime is not mounted in this phase。
"""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.routing import Mount

from app.core.app import create_app
from app.core.config import Settings


def _openapi_paths(app: FastAPI) -> set[str]:
    """应用对外暴露的路径集合。"""
    return set(app.openapi()["paths"])


def test_business_routes_live_under_the_api_prefix(app: FastAPI) -> None:
    """业务路由统一挂在配置的前缀下。"""
    paths = _openapi_paths(app)

    assert "/api/health" in paths
    assert "/health" not in paths


def test_no_agent_runtime_is_mounted(app: FastAPI) -> None:
    """本阶段不挂载 Agent Runtime 子应用。"""
    mounts = [route for route in app.routes if isinstance(route, Mount)]

    assert mounts == []
    assert not any("agentscope" in path for path in _openapi_paths(app))


def test_sub_apps_extension_point_is_reserved(settings: Settings) -> None:
    """根应用为将来挂载 Agent Runtime 预留了结构（当前不启用）。"""
    sub_app = FastAPI()

    app = create_app(settings, sub_apps=[("/agent", sub_app)])
    mounts = [route for route in app.routes if isinstance(route, Mount)]

    assert len(mounts) == 1
    assert mounts[0].path == "/agent"


def test_settings_are_exposed_on_app_state(app: FastAPI, settings: Settings) -> None:
    """运行期组件可以从 app.state 拿到同一份配置。"""
    assert app.state.settings is settings


def test_docs_and_openapi_are_available(client: TestClient) -> None:
    """根应用自带 OpenAPI 文档。"""
    assert client.get("/openapi.json").status_code == 200
    assert client.get("/docs").status_code == 200
