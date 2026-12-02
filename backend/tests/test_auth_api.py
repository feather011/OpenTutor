"""认证端点。

对应 openspec changes/authentication-foundation 的 tasks 3.1 – 3.6 与 spec：

* A successful login establishes a server-side session
* Session tokens are persisted only as one-way hashes
* Logging out revokes the session on the server
* The current identity can be queried
* A session stays valid across a service restart
* Credential failures are reported distinctly from a missing identity

断言落在**可观测行为**上：Cookie 属性、响应体、后续请求的归属、跨账号 404。
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from app.core.app import create_app
from app.core.config import Settings
from app.core.passwords import verify_password_against_dummy
from app.core.session_tokens import hash_token
from app.db.session import create_database
from app.domain.accounts import AccountService
from app.models.session import SessionRow

PASSWORD = "s3cret-password"
TEST_ITERATIONS = 1_000
TTL_SECONDS = 3600


@pytest.fixture
def auth_settings(migrated_settings: Settings) -> Settings:
    """迁移好的库 + 显式低迭代次数 + 明确的会话有效期。"""
    return migrated_settings.model_copy(
        update={
            "auth_pbkdf2_iterations": TEST_ITERATIONS,
            "auth_session_ttl_seconds": TTL_SECONDS,
        }
    )


def _provision(settings: Settings, username: str, password: str = PASSWORD) -> None:
    """用领域服务直接开通账号（命令行的 I/O 由 test_accounts.py 覆盖）。"""

    async def run() -> None:
        database = create_database(settings.database_url)
        try:
            async with database.session_factory() as session:
                await AccountService(session).provision(
                    username, password, iterations=settings.auth_pbkdf2_iterations
                )
        finally:
            await database.dispose()

    asyncio.run(run())


@pytest.fixture
def auth_app(auth_settings: Settings) -> FastAPI:
    """默认身份模式（session）+ 真实会话查询。"""
    _provision(auth_settings, "alice")
    _provision(auth_settings, "bob")
    return create_app(auth_settings)


@pytest.fixture
def auth_client(auth_app: FastAPI) -> Iterator[TestClient]:
    with TestClient(auth_app) as client:
        yield client


def _login(client: TestClient, username: str, password: str = PASSWORD) -> dict[str, str]:
    response = client.post("/api/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    return cast("dict[str, str]", response.json())


# ------------------------------------------------------------------------ 登录


def test_login_issues_an_http_only_session_cookie(auth_client: TestClient) -> None:
    response = auth_client.post("/api/auth/login", json={"username": "alice", "password": PASSWORD})

    assert response.status_code == 200
    set_cookie = response.headers["set-cookie"]
    assert "HttpOnly" in set_cookie
    assert "SameSite=lax" in set_cookie
    assert "Path=/" in set_cookie
    # `Max-Age` 与服务端的绝对有效期一致；没有它浏览器会按会话 Cookie 处理。
    assert f"Max-Age={TTL_SECONDS}" in set_cookie
    # `Expires` 与 `Max-Age` 同步，老客户端也认这个字段。
    assert "expires=" in set_cookie.lower()


def test_login_returns_the_account_but_no_token(auth_client: TestClient) -> None:
    body = _login(auth_client, "alice")
    cookie_value = auth_client.cookies.get("opentutor_session")

    assert set(body) == {"userId", "username"}
    assert body["username"] == "alice"
    assert cookie_value is not None
    # 令牌只出现在 Cookie 里，绝不出现在响应体。
    assert cookie_value not in str(body)


def test_a_wrong_password_is_rejected_with_its_own_error_code(auth_client: TestClient) -> None:
    response = auth_client.post(
        "/api/auth/login", json={"username": "alice", "password": "wrong-password"}
    )

    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"
    assert "set-cookie" not in response.headers


def test_an_unknown_account_is_indistinguishable_from_a_wrong_password(
    auth_client: TestClient,
) -> None:
    unknown = auth_client.post("/api/auth/login", json={"username": "nobody", "password": PASSWORD})
    wrong = auth_client.post(
        "/api/auth/login", json={"username": "alice", "password": "wrong-password"}
    )

    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json() == wrong.json()


def test_a_successful_login_makes_business_endpoints_reachable(auth_client: TestClient) -> None:
    """登录前业务端点是 401，登录后同一个客户端能读自己的项目列表。"""
    assert auth_client.get("/api/projects").status_code == 401

    _login(auth_client, "alice")

    response = auth_client.get("/api/projects")
    assert response.status_code == 200
    assert response.json() == []


def test_the_unknown_account_path_still_verifies_a_password(
    auth_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """账号不存在时也走一次等价的 PBKDF2 校验——否则时间差就能枚举账号。"""
    seen: list[int] = []
    original = verify_password_against_dummy

    def spy(password: str, *, iterations: int = 600_000) -> bool:
        seen.append(iterations)
        return original(password, iterations=iterations)

    # 登录端点通过 `app.domain.auth` 的模块命名空间调用它；patch 那里而不是源模块。
    monkeypatch.setattr("app.domain.auth.verify_password_against_dummy", spy)

    auth_client.post("/api/auth/login", json={"username": "nobody", "password": PASSWORD})

    assert seen == [TEST_ITERATIONS]


def test_the_sign_in_endpoint_does_not_require_a_session(auth_client: TestClient) -> None:
    """登录端点按定义没有身份，不应被身份依赖提前拒绝。"""
    response = auth_client.post("/api/auth/login", json={"username": "alice", "password": PASSWORD})

    assert response.status_code == 200


def test_the_health_endpoint_does_not_require_a_session(auth_client: TestClient) -> None:
    """健康端点不承载身份，匿名可访问。"""
    response = auth_client.get("/api/health")

    assert response.status_code == 200
    assert "status" in response.json()


# ------------------------------------------------------------------------ 登出


def test_logout_revokes_the_session_on_the_server(auth_client: TestClient) -> None:
    _login(auth_client, "alice")
    token = auth_client.cookies.get("opentutor_session")
    assert token
    assert auth_client.get("/api/auth/me").status_code == 200

    logout = auth_client.post("/api/auth/logout")
    assert logout.status_code == 204

    # 客户端把旧令牌塞回来也没用：服务端已经删掉这条会话。
    auth_client.cookies.set("opentutor_session", token)
    assert auth_client.get("/api/auth/me").status_code == 401


def test_logging_out_one_session_keeps_the_other(auth_app: FastAPI) -> None:
    with TestClient(auth_app) as first, TestClient(auth_app) as second:
        _login(first, "alice")
        _login(second, "alice")

        first.post("/api/auth/logout")

        assert first.get("/api/auth/me").status_code == 401
        assert second.get("/api/auth/me").status_code == 200


# ---------------------------------------------------------------- 当前身份查询


def test_me_reports_the_current_account(auth_client: TestClient) -> None:
    _login(auth_client, "alice")

    response = auth_client.get("/api/auth/me")

    assert response.status_code == 200
    body = response.json()
    assert body["username"] == "alice"
    assert body["userId"]


def test_me_requires_a_session(auth_client: TestClient) -> None:
    response = auth_client.get("/api/auth/me")

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"


# -------------------------------------------------------------------- 会话持久化


def test_a_session_survives_an_application_restart(auth_settings: Settings) -> None:
    """会话记录在库里，不在进程内存：重建应用实例后同一凭证仍然有效。"""
    _provision(auth_settings, "alice")
    first_app = create_app(auth_settings)
    with TestClient(first_app) as first:
        _login(first, "alice")
        token = first.cookies.get("opentutor_session")
    assert token

    second_app = create_app(auth_settings)
    with TestClient(second_app) as second:
        second.cookies.set("opentutor_session", token)
        response = second.get("/api/auth/me")

    assert response.status_code == 200
    assert response.json()["username"] == "alice"


# ---------------------------------------------------------------- 会话安全回归


def _session_token_hashes(database_url: str) -> list[str]:
    """直接读库：`sessions` 表里实际保存的令牌摘要。"""

    async def read() -> list[str]:
        database = create_database(database_url)
        try:
            async with database.session_factory() as session:
                result = await session.execute(select(SessionRow.token_hash))
                return list(result.scalars())
        finally:
            await database.dispose()

    return asyncio.run(read())


def _expire_all_sessions(database_url: str) -> None:
    """把库里所有会话的过期时间推到过去（模拟 TTL 到期）。"""

    async def expire() -> None:
        database = create_database(database_url)
        try:
            async with database.session_factory() as session:
                await session.execute(
                    update(SessionRow).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
                )
                await session.commit()
        finally:
            await database.dispose()

    asyncio.run(expire())


def test_the_stored_session_row_holds_only_the_digest(
    auth_settings: Settings, auth_client: TestClient
) -> None:
    """库里存的是令牌摘要，不是令牌本身——这条接线必须有集成测试锁定。"""
    _login(auth_client, "alice")
    token = auth_client.cookies.get("opentutor_session")
    assert token

    stored = _session_token_hashes(auth_settings.database_url)

    assert stored == [hash_token(token)]
    assert token not in stored


def test_an_expired_session_cannot_authenticate(
    auth_settings: Settings, auth_client: TestClient
) -> None:
    """TTL 到期后，`/me` 与业务端点都必须拒绝同一个凭证。"""
    _login(auth_client, "alice")
    assert auth_client.get("/api/auth/me").status_code == 200

    _expire_all_sessions(auth_settings.database_url)

    assert auth_client.get("/api/auth/me").status_code == 401
    assert auth_client.get("/api/projects").status_code == 401


def test_another_account_cannot_update_someone_elses_project(auth_app: FastAPI) -> None:
    """更新路径同样按 404 处理，且目标项目保持原值。"""
    with TestClient(auth_app) as alice, TestClient(auth_app) as bob:
        _login(alice, "alice")
        created = alice.post("/api/projects", json={"name": "alice 的项目"})
        assert created.status_code == 201
        project_id = created.json()["id"]

        _login(bob, "bob")
        stolen = bob.patch(f"/api/projects/{project_id}", json={"name": "被改掉的名字"})

        assert stolen.status_code == 404
        # 目标没有被改动：alice 读回来仍是原名。
        assert alice.get(f"/api/projects/{project_id}").json()["name"] == "alice 的项目"


# ---------------------------------------------------------------- 越权与错误契约


def test_another_account_cannot_read_someone_elses_project(auth_app: FastAPI) -> None:
    """跨账号访问仍按 404（不引入 403），且响应体不含项目名。"""
    with TestClient(auth_app) as alice, TestClient(auth_app) as bob:
        _login(alice, "alice")
        created = alice.post("/api/projects", json={"name": "alice 的私密项目"})
        assert created.status_code == 201

        _login(bob, "bob")
        stolen = bob.get(f"/api/projects/{created.json()['id']}")

    assert stolen.status_code == 404
    assert "alice 的私密项目" not in stolen.text


def test_the_www_authenticate_header_only_accompanies_a_401(auth_client: TestClient) -> None:
    missing_identity = auth_client.get("/api/projects")
    assert missing_identity.status_code == 401
    assert "www-authenticate" in missing_identity.headers

    _login(auth_client, "alice")
    not_found = auth_client.get("/api/projects/does-not-exist")
    assert not_found.status_code == 404
    assert "www-authenticate" not in not_found.headers

    invalid_body = auth_client.post("/api/projects", json={"name": ""})
    assert invalid_body.status_code == 422
    assert "www-authenticate" not in invalid_body.headers


def test_the_error_body_shape_is_unchanged(auth_client: TestClient) -> None:
    response = auth_client.post(
        "/api/auth/login", json={"username": "alice", "password": "wrong-password"}
    )

    body = response.json()
    assert set(body) == {"code", "message"}
    assert "status" not in body
