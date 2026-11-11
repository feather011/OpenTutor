"""用户身份解析。

设计依据（design.md D3）：身份解析必须集中在**一个**依赖入口，将来换成真实登录
（JWT / 会话）时只替换这一个实现，业务处理代码零改动。

当前阶段沿用 AgentScope 的临时方案：从 `X-User-ID` 请求头取用户标识。

两条硬约束：

1. 身份不能为空——缺失或空白一律拒绝；
2. **不允许**用任何默认固定用户 ID 兜底，否则用户隔离会形同虚设。
"""

from __future__ import annotations

from fastapi import Request

from app.core.errors import AuthenticationRequired

__all__ = ["USER_ID_HEADER", "get_current_user_id"]

USER_ID_HEADER = "X-User-ID"


async def get_current_user_id(request: Request) -> str:
    """FastAPI 依赖：解析当前请求的用户标识。

    缺失身份时抛 `AuthenticationRequired`，由统一异常处理器转成 401。
    由于依赖在路由处理函数之前解析，业务处理函数不会被执行。
    """
    raw = request.headers.get(USER_ID_HEADER)
    if raw is None:
        raise AuthenticationRequired(f"缺少用户身份：请通过 {USER_ID_HEADER} 请求头提供用户标识")
    user_id = raw.strip()
    if not user_id:
        raise AuthenticationRequired(f"{USER_ID_HEADER} 请求头不能为空")
    return user_id
