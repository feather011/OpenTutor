"""身份解析测试。

对应 spec：Request identity is resolved in exactly one place
（身份解析集中在唯一入口），以及 design.md D3/D4：

* 身份缺失或为空一律拒绝；
* 不允许用默认固定用户 ID 兜底。
"""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import USER_ID_HEADER, get_current_user_id


@pytest.fixture
def identity_app(settings: Settings) -> tuple[FastAPI, list[str]]:
    """带一个受身份保护的测试路由的应用，并记录处理函数是否被调用。"""
    app = create_app(settings)
    calls: list[str] = []

    @app.get("/api/whoami")
    async def whoami(user_id: str = Depends(get_current_user_id)) -> dict[str, str]:
        calls.append(user_id)
        return {"user_id": user_id}

    return app, calls


@pytest.fixture
def identity_client(identity_app: tuple[FastAPI, list[str]]) -> Iterator[TestClient]:
    app, _ = identity_app
    with TestClient(app) as client:
        yield client


def test_header_provides_the_identity(
    identity_client: TestClient,
    identity_app: tuple[FastAPI, list[str]],
) -> None:
    """带身份头时正常放行，并把身份传给处理函数。"""
    _, calls = identity_app

    response = identity_client.get("/api/whoami", headers={USER_ID_HEADER: "user-a"})

    assert response.status_code == 200
    assert response.json() == {"user_id": "user-a"}
    assert calls == ["user-a"]


def test_identity_is_trimmed(
    identity_client: TestClient,
    identity_app: tuple[FastAPI, list[str]],
) -> None:
    """身份值两端空白会被去掉。"""
    _, calls = identity_app

    response = identity_client.get("/api/whoami", headers={USER_ID_HEADER: "  user-b  "})

    assert response.status_code == 200
    assert calls == ["user-b"]


def test_missing_header_is_rejected(
    identity_client: TestClient,
    identity_app: tuple[FastAPI, list[str]],
) -> None:
    """缺少身份头 → 401，且处理函数不会执行。"""
    _, calls = identity_app

    response = identity_client.get("/api/whoami")

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"
    assert calls == []


def test_blank_header_is_rejected(
    identity_client: TestClient,
    identity_app: tuple[FastAPI, list[str]],
) -> None:
    """空白身份头 → 401，且处理函数不会执行。"""
    _, calls = identity_app

    response = identity_client.get("/api/whoami", headers={USER_ID_HEADER: "   "})

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"
    assert calls == []


def test_identity_is_never_defaulted(
    identity_client: TestClient,
    identity_app: tuple[FastAPI, list[str]],
) -> None:
    """没有隐式默认用户：匿名请求永远拿不到 200。"""
    _, calls = identity_app

    assert identity_client.get("/api/whoami").status_code == 401
    assert identity_client.get("/api/whoami", headers={USER_ID_HEADER: ""}).status_code == 401
    assert calls == []
