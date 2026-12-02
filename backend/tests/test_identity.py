"""身份解析测试。

对应 openspec changes/authentication-foundation 的第 1 组：

* `backend-service-baseline`：Request identity is resolved in exactly one place
* `backend-service-baseline`：A resolved identity is validated before business processing
* `authentication`：The development identity header is disabled by default
* `authentication`：The development identity header never overrides a verified session

两条硬约束（BF D3）在本组仍然成立：身份缺失或空白一律拒绝；不允许任何默认兜底用户。

**顺序约定**：先解析、后校验。拿不到身份时直接 401，不会因为请求里带了非法的
`X-User-ID` 而先报 422——"我带了头但没生效"绝不伪装成"参数格式不对"。
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from typing import Any
from unittest.mock import patch

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import (
    SESSION_COOKIE_NAME,
    USER_ID_HEADER,
    IdentityResolver,
    build_identity_resolver,
    get_current_user_id,
)

SESSION_TOKEN = "session-token-a"
SESSION_USER = "user-session"
OTHER_USER = "user-other"


def _reader(mapping: dict[str, str]) -> Callable[[str], Awaitable[str | None]]:
    """会话查询替身：令牌 → 用户标识。"""

    async def read(token: str) -> str | None:
        return mapping.get(token)

    return read


def _app_with(settings: Settings, resolver: IdentityResolver) -> tuple[FastAPI, list[str]]:
    """带一个受身份保护探测路由的应用，并记录处理函数是否被调用。"""
    app = create_app(settings, identity_resolver=resolver)
    calls: list[str] = []

    @app.get("/api/whoami")
    async def whoami(user_id: str = Depends(resolver)) -> dict[str, str]:
        calls.append(user_id)
        return {"user_id": user_id}

    return app, calls


def _client(settings: Settings, resolver: IdentityResolver) -> tuple[TestClient, list[str]]:
    app, calls = _app_with(settings, resolver)
    return TestClient(app), calls


def _client_with_configured_resolver(settings: Settings) -> tuple[TestClient, list[str]]:
    """不注入解析器，完全由 `OT_AUTH_MODE` 驱动的装配。"""
    app = create_app(settings)
    resolver: IdentityResolver = app.state.identity_resolver
    calls: list[str] = []

    @app.get("/api/whoami")
    async def whoami(user_id: str = Depends(resolver)) -> dict[str, str]:
        calls.append(user_id)
        return {"user_id": user_id}

    return TestClient(app), calls


@pytest.fixture
def session_resolver() -> IdentityResolver:
    """默认身份模式，会话表里只有一条有效会话。"""
    return build_identity_resolver("session", session_reader=_reader({SESSION_TOKEN: SESSION_USER}))


@pytest.fixture
def header_resolver() -> IdentityResolver:
    """显式开启的开发身份模式。"""
    return build_identity_resolver("header")


# ----------------------------------------------------- 身份模式由配置驱动（OT_AUTH_MODE）


def test_the_configured_header_mode_is_applied(settings: Settings) -> None:
    """`auth_mode=header` 直接驱动装配，不需要在测试里手工构造解析器。"""
    client, calls = _client_with_configured_resolver(
        settings.model_copy(update={"auth_mode": "header"})
    )

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "user-a"})

    assert response.status_code == 200
    assert calls == ["user-a"]


def test_the_default_mode_is_session(settings: Settings) -> None:
    """不显式配置时是 `session`：只带开发头拿不到身份。"""
    assert settings.auth_mode == "session"
    client, calls = _client_with_configured_resolver(settings)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "user-a"})

    assert response.status_code == 401
    assert calls == []


# ------------------------------------------------------------ header 模式（开发开关）


def test_header_mode_passes_the_identity_to_the_handler(
    settings: Settings, header_resolver: IdentityResolver
) -> None:
    """开发身份模式下带身份头时放行，并把身份传给处理函数。"""
    client, calls = _client(settings, header_resolver)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "user-a"})

    assert response.status_code == 200
    assert response.json() == {"user_id": "user-a"}
    assert calls == ["user-a"]


def test_header_mode_trims_the_identity(
    settings: Settings, header_resolver: IdentityResolver
) -> None:
    """开发身份值两端空白会被去掉。"""
    client, calls = _client(settings, header_resolver)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "  user-b  "})

    assert response.status_code == 200
    assert calls == ["user-b"]


def test_header_mode_rejects_a_missing_header(
    settings: Settings, header_resolver: IdentityResolver
) -> None:
    """开发身份模式下缺少身份头 → 401，且处理函数不会执行。"""
    client, calls = _client(settings, header_resolver)

    response = client.get("/api/whoami")

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"
    assert calls == []


def test_header_mode_rejects_a_blank_header(
    settings: Settings, header_resolver: IdentityResolver
) -> None:
    """开发身份模式下空白身份头 → 401，且处理函数不会执行。"""
    client, calls = _client(settings, header_resolver)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "   "})

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"
    assert calls == []


def test_identity_is_never_defaulted(settings: Settings, header_resolver: IdentityResolver) -> None:
    """没有隐式默认用户：匿名请求永远拿不到 200。"""
    client, calls = _client(settings, header_resolver)

    assert client.get("/api/whoami").status_code == 401
    assert client.get("/api/whoami", headers={USER_ID_HEADER: ""}).status_code == 401
    assert calls == []


def test_the_default_resolver_is_the_development_header(
    settings: Settings,
) -> None:
    """`get_current_user_id` 仍是开发身份模式的解析实现（向后兼容的单一入口）。"""
    client, calls = _client(settings, get_current_user_id)

    assert client.get("/api/whoami", headers={USER_ID_HEADER: "user-c"}).json() == {
        "user_id": "user-c"
    }
    assert calls == ["user-c"]


# ------------------------------------------------------- session 模式（默认身份来源）


def test_session_mode_rejects_a_request_without_any_credential(
    settings: Settings, session_resolver: IdentityResolver
) -> None:
    """默认身份模式下不带任何凭证 → 401 `authentication_required`。"""
    client, calls = _client(settings, session_resolver)

    response = client.get("/api/whoami")

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"
    assert calls == []


def test_session_mode_attributes_the_request_to_the_session_account(
    settings: Settings, session_resolver: IdentityResolver
) -> None:
    """有效会话 → 按会话所属账号归属。"""
    client, calls = _client(settings, session_resolver)
    client.cookies.set(SESSION_COOKIE_NAME, SESSION_TOKEN)

    response = client.get("/api/whoami")

    assert response.status_code == 200
    assert response.json() == {"user_id": SESSION_USER}
    assert calls == [SESSION_USER]


def test_session_mode_ignores_the_header_when_a_session_is_valid(
    settings: Settings, session_resolver: IdentityResolver
) -> None:
    """会话 + 头指向另一用户 → 按会话用户归属，该头无法覆盖已验证身份。"""
    client, calls = _client(settings, session_resolver)
    client.cookies.set(SESSION_COOKIE_NAME, SESSION_TOKEN)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: OTHER_USER})

    assert response.status_code == 200
    assert calls == [SESSION_USER]


def test_session_mode_rejects_the_header_instead_of_ignoring_it(
    settings: Settings, session_resolver: IdentityResolver
) -> None:
    """无有效会话但带了开发身份头 → **401 拒绝**，而不是静默忽略。"""
    client, calls = _client(settings, session_resolver)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "user-a"})

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"
    assert USER_ID_HEADER in response.json()["message"]
    assert calls == []


def test_session_mode_rejects_an_unknown_session_token(
    settings: Settings, session_resolver: IdentityResolver
) -> None:
    """会话凭证匹配不到任何会话记录 → 401。"""
    client, calls = _client(settings, session_resolver)
    client.cookies.set(SESSION_COOKIE_NAME, "not-a-real-token")

    response = client.get("/api/whoami")

    assert response.status_code == 401
    assert calls == []


def test_the_default_session_wiring_has_no_sessions_yet(settings: Settings) -> None:
    """第 1 组的装配尚未接入会话表：默认模式下任何请求都会被拒绝。"""
    client, calls = _client(settings, build_identity_resolver("session"))
    client.cookies.set(SESSION_COOKIE_NAME, SESSION_TOKEN)

    assert client.get("/api/whoami").status_code == 401
    assert calls == []


# ------------------------------------------------- header 模式不采纳会话凭证


def test_header_mode_ignores_a_valid_session(
    settings: Settings, header_resolver: IdentityResolver
) -> None:
    """开发身份模式下头是唯一身份来源：同一请求携带的有效会话不被采纳。"""
    client, calls = _client(settings, header_resolver)
    client.cookies.set(SESSION_COOKIE_NAME, SESSION_TOKEN)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "user-a"})

    assert response.status_code == 200
    assert calls == ["user-a"]


# ------------------------------------------------------------------ 身份形状校验


def test_header_mode_rejects_an_over_long_identity(
    settings: Settings, header_resolver: IdentityResolver
) -> None:
    """开发身份超长 → 422 `invalid_input`，且处理函数不会执行。"""
    client, calls = _client(settings, header_resolver)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "a" * 101})

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"
    assert calls == []


def test_header_mode_rejects_an_identity_with_disallowed_characters(
    settings: Settings, header_resolver: IdentityResolver
) -> None:
    """开发身份含非法字符 → 422 `invalid_input`。"""
    client, calls = _client(settings, header_resolver)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "user a;drop"})

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"
    assert calls == []


def test_session_mode_validates_the_session_identity_too(settings: Settings) -> None:
    """形状校验作用于解析点产出的**每一个**身份，包括会话身份。"""
    resolver = build_identity_resolver(
        "session", session_reader=_reader({SESSION_TOKEN: "a" * 101})
    )
    client, calls = _client(settings, resolver)
    client.cookies.set(SESSION_COOKIE_NAME, SESSION_TOKEN)

    response = client.get("/api/whoami")

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"
    assert calls == []


def test_rejection_takes_precedence_over_shape_validation(
    settings: Settings, session_resolver: IdentityResolver
) -> None:
    """无会话 + 非法头 → 401（不是 422）：拒绝优先于校验。"""
    client, calls = _client(settings, session_resolver)

    response = client.get("/api/whoami", headers={USER_ID_HEADER: "a" * 200})

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"
    assert calls == []


# ------------------------------------------------------------------ OpenAPI 契约


def _projects_parameters(app: FastAPI) -> list[dict[str, Any]]:
    schema = app.openapi()
    path = schema["paths"]["/api/projects"]["get"]
    parameters: list[dict[str, Any]] = path.get("parameters", [])
    return parameters


def test_the_identity_header_appears_in_the_openapi_description(settings: Settings) -> None:
    """`X-User-ID` 以显式 Header 形参出现在 OpenAPI 里。"""
    app = create_app(settings)

    names = {parameter["name"] for parameter in _projects_parameters(app)}

    assert USER_ID_HEADER in names


def test_the_openapi_description_explains_the_authentication_contract(
    settings: Settings,
) -> None:
    """接口描述写明会话是默认认证方式、开发头是显式开关。"""
    app = create_app(settings)
    schema = app.openapi()

    description = schema["info"]["description"]
    assert "会话" in description
    assert "开发开关" in description

    header_parameter = next(
        parameter for parameter in _projects_parameters(app) if parameter["name"] == USER_ID_HEADER
    )
    assert "不被接受" in header_parameter["description"]


# ------------------------------------------------------------------ 启动告警


def test_header_mode_logs_a_startup_warning(settings: Settings) -> None:
    """开发开关被打开时必须在启动日志里响一声：这个模式下没有鉴权。"""
    header_settings = settings.model_copy(update={"auth_mode": "header"})

    with patch.object(logging.getLogger("opentutor.app"), "warning") as warning:
        create_app(header_settings)

    assert warning.called
    assert "OT_AUTH_MODE=header" in warning.call_args.args[0]


def test_session_mode_does_not_warn(settings: Settings) -> None:
    with patch.object(logging.getLogger("opentutor.app"), "warning") as warning:
        create_app(settings)

    assert not warning.called
