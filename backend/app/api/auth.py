"""认证端点。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/auth/login` | 凭据换会话 Cookie |
| `POST` | `/api/auth/logout` | 撤销当前会话并清除 Cookie |
| `GET` | `/api/auth/me` | 报告当前会话对应的账号 |

三条**都不走**业务身份依赖：登录端点按定义没有身份，登出与"当前是谁"要能回答
"这个会话还有效吗"，而不是被身份依赖提前拒绝成 401。

令牌只通过 httpOnly Cookie 下发，**不出现**在任何响应体里；Cookie 带与服务端会话
一致的 `Max-Age` 与 `Expires`，否则浏览器会把它当会话 Cookie，关掉浏览器就丢。
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AuthenticationRequired
from app.db.session import get_session
from app.domain.auth import AuthService
from app.schemas.auth import AccountResponse, LoginRequest

__all__ = ["create_auth_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def create_auth_router(settings: Settings) -> APIRouter:
    """按运行时配置构造认证路由（Cookie 名、有效期、Secure 都来自配置）。"""
    router = APIRouter(prefix="/auth", tags=["auth"])
    cookie_name = settings.auth_cookie_name
    ttl_seconds = settings.auth_session_ttl_seconds

    @router.post("/login", response_model=AccountResponse)
    async def login(
        payload: LoginRequest,
        response: Response,
        session: SessionDep,
    ) -> AccountResponse:
        """校验凭据，建立服务端会话，把令牌放进 httpOnly Cookie。

        凭据错误返回 401 `invalid_credentials`；响应体只有账号信息，**不含令牌**。
        """
        service = AuthService(session)
        account = await service.authenticate(
            payload.username,
            payload.password,
            iterations=settings.auth_pbkdf2_iterations,
        )
        token = await service.create_session(account.user_id, ttl_seconds=ttl_seconds)
        response.set_cookie(
            cookie_name,
            token,
            max_age=ttl_seconds,
            expires=ttl_seconds,
            path="/",
            httponly=True,
            samesite="lax",
            secure=settings.auth_cookie_secure,
        )
        return AccountResponse(user_id=account.user_id, username=account.username)

    @router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
    async def logout(request: Request, response: Response, session: SessionDep) -> Response:
        """撤销服务端会话记录并清除 Cookie。

        没有会话时同样返回 204（幂等登出）：调用方不需要知道"本来就没人登录"。
        """
        token = request.cookies.get(cookie_name)
        if token:
            await AuthService(session).revoke_session(token)
        response.status_code = status.HTTP_204_NO_CONTENT
        response.delete_cookie(cookie_name, path="/")
        return response

    @router.get("/me", response_model=AccountResponse)
    async def me(request: Request, session: SessionDep) -> AccountResponse:
        """报告当前会话对应的账号；没有有效会话时 401。"""
        token = request.cookies.get(cookie_name)
        if token:
            account = await AuthService(session).resolve_account(token)
            if account is not None:
                return AccountResponse(user_id=account.user_id, username=account.username)
        raise AuthenticationRequired("缺少有效会话：请先登录")

    return router
