"""认证加固：会话生命周期、工作因子升级、部署告警、跨站来源校验。

对应审计编号：
* A1 —— 过期会话有清理机制（登录时顺带删，`expires_at` 有索引）
* A2 —— 非环回绑定 + 未开 Secure 时启动告警
* A3 —— 登录成功后把存储哈希升级到当前工作因子
* A4 —— 配置受信来源后，跨站写请求被 403 `csrf_rejected` 拒绝
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.app import create_app
from app.core.config import Settings
from app.core.errors import InvalidCredentials
from app.core.session_tokens import hash_token
from app.domain.accounts import AccountService
from app.domain.auth import AuthService
from app.models.session import SessionRow
from app.models.user import UserRow

LOW_ITERATIONS = 1_000
HIGH_ITERATIONS = 2_000
PASSWORD = "s3cret-password"


async def _provision(session: AsyncSession, username: str = "alice") -> str:
    await AccountService(session).provision(username, PASSWORD, iterations=LOW_ITERATIONS)
    user_id = await session.scalar(select(UserRow.id).where(UserRow.username == username))
    assert user_id is not None
    return str(user_id)


# ------------------------------------------------------------------ A1 清理


async def test_signing_in_purges_expired_sessions(migrated_session: AsyncSession) -> None:
    user_id = await _provision(migrated_session)
    past = datetime.now(UTC) - timedelta(days=1)
    fresh = datetime.now(UTC) + timedelta(days=1)
    expired_digest = "a" * 64
    alive_digest = "b" * 64
    migrated_session.add_all(
        [
            SessionRow(
                user_id=user_id,
                token_hash=expired_digest,
                created_at=past,
                expires_at=past,
            ),
            SessionRow(
                user_id=user_id,
                token_hash=alive_digest,
                created_at=datetime.now(UTC),
                expires_at=fresh,
            ),
        ]
    )
    await migrated_session.commit()

    await AuthService(migrated_session).create_session(user_id, ttl_seconds=3600)

    remaining = set((await migrated_session.scalars(select(SessionRow.token_hash))).all())
    assert expired_digest not in remaining, "过期会话应当被清理"
    assert alive_digest in remaining, "未过期的会话不能被误删"
    assert len(remaining) == 2, "清理后应留下原有效会话 + 本次签发的会话"


async def test_purge_expired_reports_the_number_removed(
    migrated_session: AsyncSession,
) -> None:
    user_id = await _provision(migrated_session)
    past = datetime.now(UTC) - timedelta(days=1)
    migrated_session.add_all(
        [
            SessionRow(
                user_id=user_id, token_hash=f"{index}" * 64, created_at=past, expires_at=past
            )
            for index in range(3)
        ]
    )
    await migrated_session.commit()

    removed = await AuthService(migrated_session).purge_expired()

    assert removed == 3


# ------------------------------------------------------ A3 工作因子升级


async def test_a_login_upgrades_the_stored_work_factor(
    migrated_session: AsyncSession,
) -> None:
    await _provision(migrated_session)

    await AuthService(migrated_session).authenticate("alice", PASSWORD, iterations=HIGH_ITERATIONS)

    stored = await migrated_session.scalar(
        select(UserRow.password_hash).where(UserRow.username == "alice")
    )
    assert stored is not None
    assert stored.startswith(f"pbkdf2_sha256${HIGH_ITERATIONS}$"), (
        "登录成功后应把存储哈希升级到当前配置的迭代次数"
    )


async def test_a_failed_login_does_not_upgrade_the_hash(
    migrated_session: AsyncSession,
) -> None:
    await _provision(migrated_session)

    with pytest.raises(InvalidCredentials):
        await AuthService(migrated_session).authenticate(
            "alice", "wrong-password", iterations=HIGH_ITERATIONS
        )

    stored = await migrated_session.scalar(
        select(UserRow.password_hash).where(UserRow.username == "alice")
    )
    assert stored is not None
    assert stored.startswith(f"pbkdf2_sha256${LOW_ITERATIONS}$")


# ---------------------------------------------------------- A2 部署告警


def test_a_non_loopback_binding_without_a_secure_cookie_warns(settings: Settings) -> None:
    exposed = settings.model_copy(update={"host": "0.0.0.0", "auth_cookie_secure": False})

    with patch.object(logging.getLogger("opentutor.app"), "warning") as warning:
        create_app(exposed)

    messages = [str(call.args[0]) for call in warning.call_args_list if call.args]
    assert any("OT_AUTH_COOKIE_SECURE" in message for message in messages)


def test_a_loopback_binding_does_not_warn(settings: Settings) -> None:
    with patch.object(logging.getLogger("opentutor.app"), "warning") as warning:
        create_app(settings)

    messages = [str(call.args[0]) for call in warning.call_args_list if call.args]
    assert not any("OT_AUTH_COOKIE_SECURE" in message for message in messages)


def test_a_secure_cookie_on_a_non_loopback_binding_does_not_warn(settings: Settings) -> None:
    safe = settings.model_copy(update={"host": "0.0.0.0", "auth_cookie_secure": True})

    with patch.object(logging.getLogger("opentutor.app"), "warning") as warning:
        create_app(safe)

    messages = [str(call.args[0]) for call in warning.call_args_list if call.args]
    assert not any("OT_AUTH_COOKIE_SECURE" in message for message in messages)


# ---------------------------------------------------------- A4 来源校验


@pytest.fixture
def guarded_app(settings: Settings) -> FastAPI:
    """配置了受信来源的应用；未配置时不启用中间件。"""
    return create_app(settings.model_copy(update={"auth_trusted_origins": "https://app.example"}))


def test_a_cross_site_write_is_rejected(guarded_app: FastAPI) -> None:
    with TestClient(guarded_app) as client:
        response = client.post("/api/auth/logout", headers={"Origin": "https://evil.example"})

    assert response.status_code == 403
    assert response.json()["code"] == "csrf_rejected"


def test_a_trusted_origin_passes_the_guard(guarded_app: FastAPI) -> None:
    with TestClient(guarded_app) as client:
        response = client.post("/api/auth/logout", headers={"Origin": "https://app.example"})

    # 无 Cookie 的登出是幂等 204：说明请求已经越过来源校验。
    assert response.status_code == 204


def test_a_request_without_origin_passes_the_guard(guarded_app: FastAPI) -> None:
    """curl / 服务端客户端不携带 Origin，不应被跨站防护误伤。"""
    with TestClient(guarded_app) as client:
        response = client.post("/api/auth/logout")

    assert response.status_code == 204


def test_safe_methods_are_not_guarded(guarded_app: FastAPI) -> None:
    with TestClient(guarded_app) as client:
        response = client.get("/api/health", headers={"Origin": "https://evil.example"})

    assert response.status_code == 200


def test_the_guard_is_off_when_no_trusted_origins_are_configured(settings: Settings) -> None:
    """默认配置不做来源校验，本地开发（Vite 代理保留 Origin）因此不受影响。"""
    with TestClient(create_app(settings)) as client:
        response = client.post("/api/auth/logout", headers={"Origin": "https://evil.example"})

    assert response.status_code == 204


def test_the_stored_session_digest_is_never_the_raw_token() -> None:
    """顺带锁住：会话表里存的是摘要，不是令牌本身。"""
    token = "some-raw-token"
    digest = hash_token(token)

    assert digest != token
    assert len(digest) == 64
