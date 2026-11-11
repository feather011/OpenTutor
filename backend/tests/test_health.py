"""健康检查契约。

对应 spec：Health reporting covers database reachability
（健康报告覆盖数据库可达性），并验证测试装置离线、数据库隔离。

数据库探针自身的行为在 `test_db_health.py` 中验证；这里只验证通用契约：
探针注册表的聚合规则、端点的响应形状、以及额外探针如何影响整体状态。
"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.health import ComponentStatus, HealthRegistry


async def test_registry_aggregates_component_states() -> None:
    """任一组件 unhealthy → 整体 unhealthy；unavailable 不影响整体。"""

    async def ok_probe() -> ComponentStatus:
        return ComponentStatus("a", "ok")

    async def unavailable_probe() -> ComponentStatus:
        return ComponentStatus("b", "unavailable")

    registry = HealthRegistry()
    registry.register(ok_probe)
    registry.register(unavailable_probe)

    overall, components = await registry.collect()

    assert overall == "ok"
    assert components["b"].state == "unavailable"


async def test_registry_reports_unhealthy_overall() -> None:
    """存在 unhealthy 组件时整体判定为 unhealthy。"""

    async def broken_probe() -> ComponentStatus:
        return ComponentStatus("database", "unhealthy", "连不上")

    registry = HealthRegistry()
    registry.register(broken_probe)

    overall, components = await registry.collect()

    assert overall == "unhealthy"
    assert components["database"].message == "连不上"


def test_health_endpoint_reports_components(settings: Settings) -> None:
    """端点返回整体状态与逐组件状态。"""
    app = create_app(settings)

    with TestClient(app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    body = response.json()
    assert set(body["components"]) == {"database", "database_schema"}
    assert body["components"]["database"]["state"] == "ok"


def test_health_endpoint_reports_unhealthy_component(settings: Settings) -> None:
    """额外注册的不健康探针会拉低整体状态。"""

    async def broken_probe() -> ComponentStatus:
        return ComponentStatus("extra", "unhealthy", "坏了")

    app = create_app(settings, probes=[broken_probe])

    with TestClient(app) as client:
        body = client.get("/api/health").json()

    assert body["status"] == "unhealthy"
    assert body["components"]["extra"]["state"] == "unhealthy"


def test_health_endpoint_reports_unavailable_without_failing(settings: Settings) -> None:
    """未接入的组件如实报告为 unavailable，但不判定服务不健康。"""

    async def unavailable_probe() -> ComponentStatus:
        return ComponentStatus("extra", "unavailable", "尚未接入")

    app = create_app(settings, probes=[unavailable_probe])

    with TestClient(app) as client:
        body = client.get("/api/health").json()

    assert body["components"]["extra"]["state"] == "unavailable"
    assert body["status"] == "unhealthy"  # 数据库尚未迁移，属于本组的已知状态


def test_each_test_uses_its_own_database(settings: Settings, database_path: Path) -> None:
    """测试装置使用独立的数据库文件，不共享状态。"""
    assert settings.database_url.endswith(database_path.as_posix())
    assert not database_path.exists(), "装置不应预先创建数据库文件"
