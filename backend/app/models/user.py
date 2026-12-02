"""账号的持久化模型。

对应 openspec changes/authentication-foundation 的 design.md D10：

* `users.id` 是 UUID4 字符串，与 `learning_projects.user_id` 的列型（`String(100)`）
  兼容——后者存的就是这里的 `id`；
* `username` 唯一：账号由运维侧一次性命令开通，同名重复开通是**幂等报告**而不是第二条记录；
* `password_hash` 只存带盐的单向哈希（`app.core.passwords`），**永不存明文**。

账号只能由 provisioning 命令创建，没有自助注册端点。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = ["UserRow"]

USERNAME_MAX_LENGTH = 100
PASSWORD_HASH_MAX_LENGTH = 255


class UserRow(Base):
    """`users` 表的一行。"""

    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("username", name="uq_users_username"),)

    #: UUID4 字符串主键，对齐 BF D5；也是 `learning_projects.user_id` 的取值来源。
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    username: Mapped[str] = mapped_column(String(USERNAME_MAX_LENGTH), nullable=False)
    #: `pbkdf2_sha256$<iterations>$<salt_b64>$<hash_b64>`，见 `app.core.passwords`。
    password_hash: Mapped[str] = mapped_column(String(PASSWORD_HASH_MAX_LENGTH), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
