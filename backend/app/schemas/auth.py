"""认证端点的 HTTP 契约。

字段名与前端一致：`userId` / `username`。

登录请求**不**对用户名或密码加形状约束：空用户名与超长用户名都按"凭据不正确"
处理（401 `invalid_credentials`），而不是 422——登录端点不该用参数校验错误
区分"这个账号名格式不对"与"这个账号不存在"，那会把账号规则泄露给调用方。
"""

from __future__ import annotations

from app.schemas.base import Schema

__all__ = ["AccountResponse", "LoginRequest"]


class LoginRequest(Schema):
    """登录请求。"""

    username: str
    password: str


class AccountResponse(Schema):
    """当前账号。`user_id` 序列化为 `userId`。"""

    user_id: str
    username: str
