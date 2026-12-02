"""身份解析器的可注入性。

对应 openspec changes/authentication-foundation 的 tasks 1.2 / 1.2b：

* `create_app(..., identity_resolver=...)` 与 `probes` / `sub_apps` / `database_factory`
  同构；
* **路由实际使用的就是注入的解析器**，而不只是参数被接受——FastAPI 的路由依赖在装饰期
  固定，所以 projects 路由必须是按解析器构造的工厂函数；
* 断言落在**不触碰响应契约**的可观测量上：跨身份 404 + 直接查库看到的 `user_id`。
  `ProjectResponse` 没有 `user_id` 字段，而"领域层/服务层/响应模型零改动"是本组的硬约束，
  所以这里不去动响应体。
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import IdentityResolver
from app.db.session import create_database
from app.models.learning_project import LearningProjectRow

STUB_A = "user-a"
STUB_B = "user-b"


def _fixed_identity(user_id: str) -> IdentityResolver:
    """替身解析器：无论请求内容如何，一律返回固定身份。"""

    async def resolve() -> str:
        return user_id

    return resolve


@pytest.fixture
def clients(migrated_settings: Settings) -> Iterator[tuple[TestClient, TestClient]]:
    """两个使用不同替身解析器的应用，连同一个已迁移数据库。"""
    app_a = create_app(migrated_settings, identity_resolver=_fixed_identity(STUB_A))
    app_b = create_app(migrated_settings, identity_resolver=_fixed_identity(STUB_B))
    with TestClient(app_a) as client_a, TestClient(app_b) as client_b:
        yield client_a, client_b


async def _stored_owners(database_url: str) -> list[str]:
    """直接读库：项目行上实际落盘的用户标识。"""
    database = create_database(database_url)
    try:
        async with database.session_factory() as session:
            result = await session.execute(select(LearningProjectRow.user_id))
            return list(result.scalars())
    finally:
        await database.dispose()


def test_the_injected_resolver_is_what_the_route_actually_uses(
    clients: tuple[TestClient, TestClient], migrated_settings: Settings
) -> None:
    """替身 A 建的项目，替身 B 看不到（404），且库里记的是替身 A 的身份。

    这条用例同时排掉两种"假通过"：
    - 只把参数接住、路由仍用模块级默认依赖 → 两个 client 会是同一个身份；
    - 身份只进了日志/上下文、没进数据层 → 库里看不到 `STUB_A`。
    """
    client_a, client_b = clients

    created = client_a.post("/api/projects", json={"name": "替身 A 的项目"})
    assert created.status_code == 201, created.text
    project_id = created.json()["id"]

    stolen = client_b.get(f"/api/projects/{project_id}")
    assert stolen.status_code == 404

    assert asyncio.run(_stored_owners(migrated_settings.database_url)) == [STUB_A]


def test_each_identity_only_lists_its_own_projects(
    clients: tuple[TestClient, TestClient],
) -> None:
    """列表也按注入的身份隔离，不是"谁都能看到全部"。"""
    client_a, client_b = clients

    assert client_a.post("/api/projects", json={"name": "只属于 A"}).status_code == 201

    assert [item["name"] for item in client_a.get("/api/projects").json()] == ["只属于 A"]
    assert client_b.get("/api/projects").json() == []


def test_the_resolver_is_constructed_per_application(migrated_settings: Settings) -> None:
    """解析器是装配层的一次传参：同一份配置可以构造出两个不同身份的应用。"""
    app_a = create_app(migrated_settings, identity_resolver=_fixed_identity(STUB_A))
    app_b = create_app(migrated_settings, identity_resolver=_fixed_identity(STUB_B))

    assert app_a.state.identity_resolver is not app_b.state.identity_resolver
