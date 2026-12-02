"""登录会话的持久化模型。

对应 openspec changes/authentication-foundation 的 design.md D4 / D5 / D10：

* 表里只存令牌的 **SHA-256 摘要**，不存令牌本身——读库拿到的是不可直接使用的值；
* 会话带**绝对过期时间**，不做滑动过期，也不做刷新令牌轮换；
* 登出就是删除这一行，因此撤销不需要任何黑名单或签名密钥。

会话持久化在库里而不是进程内存：服务重启后已签发的会话仍然有效。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = ["SessionRow"]

TOKEN_HASH_LENGTH = 64  # sha256 十六进制摘要


class SessionRow(Base):
    """`sessions` 表的一行。"""

    __tablename__ = "sessions"
    __table_args__ = (
        Index("ix_sessions_token_hash", "token_hash", unique=True),
        Index("ix_sessions_user_id", "user_id"),
        # 过期清理按 `expires_at` 范围删；没有这条索引，清理会退化成全表扫。
        Index("ix_sessions_expires_at", "expires_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", name="fk_sessions_user_id_users", ondelete="CASCADE"),
        nullable=False,
    )
    #: `sha256(token)` 的十六进制摘要；唯一索引让"按令牌查会话"是一次索引命中。
    token_hash: Mapped[str] = mapped_column(String(TOKEN_HASH_LENGTH), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    #: 绝对过期时间（UTC）。到期即失效，不做续期。
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
