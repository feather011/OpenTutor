"""会话令牌的签发与校验工具。

对应 openspec changes/authentication-foundation 的 design.md D4：

* 令牌是 `secrets.token_urlsafe(32)` 签发的 43 字符随机串（256 位熵）；
* 库里只存 `sha256(token)` 的十六进制摘要——读库拿到的是不可直接使用的值；
* 服务端校验时对来令牌做一次 SHA-256 比对，不需要可逆加密，也不需要签名密钥，
  所以"撤销会话"就是删行，不存在密钥轮换问题。

过期判定与时间偏移都走 `app.core.time`，保证与业务时间同一口径（带时区的 UTC）。
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta

from app.core.time import ensure_utc, utc_now

__all__ = [
    "SESSION_TOKEN_BYTES",
    "expiry_from_now",
    "hash_token",
    "is_expired",
    "issue_token",
]

#: 32 字节 = 256 位熵；URL-safe base64 编码后是 43 个字符。
SESSION_TOKEN_BYTES = 32


def issue_token() -> str:
    """签发一个新的会话令牌。每次调用都返回不同的值。"""
    return secrets.token_urlsafe(SESSION_TOKEN_BYTES)


def hash_token(token: str) -> str:
    """令牌 → 入库摘要（SHA-256 十六进制，64 字符）。"""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def expiry_from_now(ttl_seconds: int, *, now: datetime | None = None) -> datetime:
    """按"从现在起的绝对有效期"计算过期时刻。不做滑动续期。"""
    if ttl_seconds < 1:
        raise ValueError(f"会话有效期必须是正整数秒，收到 {ttl_seconds}")
    moment = ensure_utc(now) if now is not None else utc_now()
    return moment + timedelta(seconds=ttl_seconds)


def is_expired(expires_at: datetime, *, now: datetime | None = None) -> bool:
    """会话是否已过期。

    SQLite 读回的时间是 naive 的，按 UTC 解释——这一点由 `ensure_utc` 统一处理，
    否则本地时区偏移会让过期判定整体提前或延后。
    """
    moment = ensure_utc(now) if now is not None else utc_now()
    return ensure_utc(expires_at) <= moment
