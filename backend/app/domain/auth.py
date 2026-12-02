"""认证业务规则。

对应 openspec changes/authentication-foundation 的 design.md D1 / D4 / D5 / D8：

* 凭据校验、会话签发、会话撤销、会话解析都在这里，**不在路由层**；
* 凭据错误与身份缺失用**不同错误码**，但提示文案对"账号不存在"与"密码错误"完全一致；
* 账号不存在时也做一次等价的 PBKDF2 计算，消除时间侧信道；
* 会话只存令牌摘要，撤销就是删行。

路由层只负责 HTTP 形状（Cookie、状态码），业务规则在本模块。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, cast

from sqlalchemy import CursorResult, delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidCredentials
from app.core.passwords import (
    DEFAULT_ITERATIONS,
    hash_password,
    needs_rehash,
    verify_password,
    verify_password_against_dummy,
)
from app.core.session_tokens import expiry_from_now, hash_token, is_expired, issue_token
from app.core.time import ensure_utc, utc_now
from app.models.session import SessionRow
from app.models.user import UserRow

__all__ = ["CREDENTIAL_FAILURE_MESSAGE", "Account", "AuthService"]

#: 凭据失败的唯一文案。账号不存在与密码错误必须给出**逐字相同**的响应，
#: 否则调用方可以据此枚举账号。
CREDENTIAL_FAILURE_MESSAGE = "账号或密码不正确"


@dataclass(frozen=True)
class Account:
    """一个已认证的账号。"""

    user_id: str
    username: str


class AuthService:
    """登录、登出与会话解析。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def authenticate(
        self,
        username: str,
        password: str,
        *,
        iterations: int = DEFAULT_ITERATIONS,
    ) -> Account:
        """校验凭据。失败时抛 `InvalidCredentials`（401 `invalid_credentials`）。

        账号不存在与密码错误走**同一条**失败路径：同样的错误码、同样的文案，
        并且都付出一次 PBKDF2 计算——少了这一步，"账号不存在"会比"密码错误"快，
        调用方据此就能枚举出哪些账号存在。

        校验成功后如果存储值的迭代次数与当前配置不同，**原地升级**到配置值。
        这样老账号只要登录过一次，"账号存在"与"账号不存在"两条路径的工作因子就一致，
        审计 A3 指出的时间侧信道也随之收敛。
        """
        name = username.strip()
        user = await self._find_user(name) if name else None
        if user is None:
            verify_password_against_dummy(password, iterations=iterations)
            raise InvalidCredentials(CREDENTIAL_FAILURE_MESSAGE)
        if not verify_password(password, user.password_hash):
            raise InvalidCredentials(CREDENTIAL_FAILURE_MESSAGE)

        if needs_rehash(user.password_hash, iterations=iterations):
            user.password_hash = hash_password(password, iterations=iterations)
            await self._session.commit()

        return Account(user_id=user.id, username=user.username)

    async def create_session(self, user_id: str, *, ttl_seconds: int) -> str:
        """为账号签发一个会话，返回**明文令牌**（只用于放进 httpOnly Cookie）。

        签发前顺带清理已过期的会话记录（审计 A1）：过期行不会因为"没人删"而无限堆积。
        清理走 `expires_at` 索引，正常情况下删 0 行，成本可以忽略。
        """
        await self._purge_expired_rows()
        token = issue_token()
        now = utc_now()
        self._session.add(
            SessionRow(
                user_id=user_id,
                token_hash=hash_token(token),
                created_at=now,
                expires_at=expiry_from_now(ttl_seconds, now=now),
            )
        )
        await self._session.commit()
        return token

    async def revoke_session(self, token: str) -> None:
        """撤销令牌对应的会话。同一账号的其它会话不受影响。"""
        await self._session.execute(
            delete(SessionRow).where(SessionRow.token_hash == hash_token(token))
        )
        await self._session.commit()

    async def purge_expired(self, *, now: datetime | None = None) -> int:
        """删除所有已过期的会话，返回删除行数。

        签发会话时会自动调用（见 `create_session`）；这个方法留给运维脚本或测试
        显式清理。走 `expires_at` 索引。
        """
        removed = await self._purge_expired_rows(now=now)
        await self._session.commit()
        return removed

    async def _purge_expired_rows(self, *, now: datetime | None = None) -> int:
        """执行清理但不提交——事务边界由调用方决定。"""
        moment = ensure_utc(now) if now is not None else utc_now()
        result = await self._session.execute(
            delete(SessionRow).where(SessionRow.expires_at <= moment)
        )
        # `AsyncSession.execute` 对 DML 返回带 `rowcount` 的 CursorResult。
        return int(cast("CursorResult[Any]", result).rowcount or 0)

    async def resolve_account(self, token: str) -> Account | None:
        """令牌 → 账号；令牌未知、已过期或已撤销时返回 `None`。"""
        result = await self._session.execute(
            select(SessionRow, UserRow)
            .join(UserRow, UserRow.id == SessionRow.user_id)
            .where(SessionRow.token_hash == hash_token(token))
        )
        row = result.first()
        if row is None:
            return None
        session_row, user = row
        if is_expired(session_row.expires_at):
            return None
        return Account(user_id=user.id, username=user.username)

    async def resolve_user_id(self, token: str) -> str | None:
        """身份解析层用的窄接口：只关心"这个令牌属于谁"。"""
        account = await self.resolve_account(token)
        return account.user_id if account is not None else None

    async def _find_user(self, username: str) -> UserRow | None:
        result = await self._session.execute(select(UserRow).where(UserRow.username == username))
        return result.scalar_one_or_none()
