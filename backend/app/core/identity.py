"""用户身份解析。

设计依据（openspec/changes/authentication-foundation/design.md D6 / D7 / D9）：

* 身份解析集中在**一个**依赖入口。换认证机制是装配层的一次传参，业务处理代码零改动。
* 默认身份模式是 `session`：身份必须来自**服务端能验证的会话凭证**（httpOnly Cookie）。
* `header` 模式是**显式开启的开发开关**：`X-User-ID` 是唯一身份来源，同一请求携带的
  会话凭证**不被采纳**（否则浏览器里残留的旧 Cookie 会让开发头"选择不了身份"）。
* 解析出的身份在使用前必须先过形状校验（长度与字符集）——校验作用于解析点产出的
  **每一个**身份，包括会话身份，以免将来新增别的身份来源时漏掉这一层。

两条硬约束（BF D3，本组保留）：

1. 身份不能为空——缺失或空白一律拒绝；
2. **不允许**用任何默认固定用户 ID 兜底，否则用户隔离会形同虚设。

解析顺序是"**先解析、后校验**"：拿不到身份时直接 401，不会因为请求里带了非法的
`X-User-ID` 而先报 422。这样"我带了头但没生效"永远不会伪装成"参数格式不对"。
"""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable
from typing import Annotated, Literal

from fastapi import Header, Request

from app.core.errors import AuthenticationRequired, InvalidInput

__all__ = [
    "SESSION_COOKIE_NAME",
    "USER_ID_HEADER",
    "USER_ID_MAX_LENGTH",
    "IdentityMode",
    "IdentityResolver",
    "SessionReader",
    "build_identity_resolver",
    "get_current_user_id",
    "validate_user_id",
]

#: 开发身份请求头。默认身份模式下它不是身份来源，见 `build_identity_resolver`。
USER_ID_HEADER = "X-User-ID"

#: 会话 Cookie 的默认名。第 2 组的配置项会覆盖它。
SESSION_COOKIE_NAME = "opentutor_session"

#: 与 `learning_projects.user_id` 的 `String(100)` 对齐。
USER_ID_MAX_LENGTH = 100

#: 会话身份是 UUID4 字符串，天然满足；这条约束的实际风险面是开发头传入的自由文本。
_USER_ID_PATTERN = re.compile(r"[A-Za-z0-9._-]+")

#: 身份模式。`session` 为默认；`header` 是显式开启的开发开关。
IdentityMode = Literal["session", "header"]

#: 会话查询：给定会话令牌，返回其绑定的用户标识；令牌无效/过期/撤销时返回 `None`。
#: 第 1 组装配成"恒无会话"，第 3 组换成真实的会话表查询。
SessionReader = Callable[[str], Awaitable[str | None]]

#: FastAPI 依赖函数：解析并校验当前请求的用户标识。
IdentityResolver = Callable[..., Awaitable[str]]

#: `X-User-ID` 出现在 OpenAPI 里的说明文字，按身份模式区分。
_HEADER_NOTE_HEADER_MODE = (
    "开发身份开关。当前服务运行在 header 身份模式下，本请求头是**唯一**身份来源；"
    "同一请求携带的会话凭证不会被采纳。"
)
_HEADER_NOTE_SESSION_MODE = (
    "开发身份开关，在默认身份模式下**不被接受**。此处声明只为让调用方看到该开关的存在；"
    "默认身份模式请先登录并携带会话 Cookie。"
)


def validate_user_id(user_id: str) -> str:
    """校验解析出的身份形状。

    超长在 SQLite 上会宽松通过、在 PostgreSQL 上抛数据库异常变成 500，因此前置消掉。
    """
    if len(user_id) > USER_ID_MAX_LENGTH:
        raise InvalidInput(f"用户标识不能超过 {USER_ID_MAX_LENGTH} 个字符")
    if not _USER_ID_PATTERN.fullmatch(user_id):
        raise InvalidInput("用户标识只能包含字母、数字、点、下划线与连字符")
    return user_id


def _header_value(x_user_id: str | None) -> str:
    """从开发身份头取出非空身份；缺失或空白一律拒绝。"""
    if x_user_id is None:
        raise AuthenticationRequired(f"缺少用户身份：请通过 {USER_ID_HEADER} 请求头提供用户标识")
    user_id = x_user_id.strip()
    if not user_id:
        raise AuthenticationRequired(f"{USER_ID_HEADER} 请求头不能为空")
    return user_id


async def get_current_user_id(
    x_user_id: Annotated[
        str | None,
        Header(alias=USER_ID_HEADER, description=_HEADER_NOTE_HEADER_MODE),
    ] = None,
) -> str:
    """开发身份模式的解析器：从 `X-User-ID` 请求头取用户标识。

    缺失或空白时抛 `AuthenticationRequired`（401），由统一异常处理器转成响应。
    依赖在路由处理函数之前解析，因此业务处理函数不会被执行。

    取到非空身份之后再校验形状——顺序与 session 模式一致：先解析、后校验。
    """
    return validate_user_id(_header_value(x_user_id))


def build_identity_resolver(
    mode: IdentityMode,
    *,
    session_reader: SessionReader | None = None,
    cookie_name: str = SESSION_COOKIE_NAME,
) -> IdentityResolver:
    """按身份模式构造解析器。

    参数:
        mode: `session`（默认）或 `header`（显式开启的开发开关）。
        session_reader: `session` 模式下用来把会话令牌换成用户标识。缺省视为
            "本安装尚无可用会话"，即任何请求都会被拒绝——第 1 组的状态；
            第 3 组接入会话表后传入真实查询。
        cookie_name: 承载会话令牌的 Cookie 名。

    返回:
        可直接作为 FastAPI 依赖使用的异步函数。
    """
    if mode == "header":
        return get_current_user_id

    async def resolve_from_session(
        request: Request,
        x_user_id: Annotated[
            str | None,
            Header(alias=USER_ID_HEADER, description=_HEADER_NOTE_SESSION_MODE),
        ] = None,
    ) -> str:
        token = request.cookies.get(cookie_name)
        if token and session_reader is not None:
            user_id = await session_reader(token)
            if user_id is not None:
                # 会话优先：同一请求里的 `X-User-ID` 被忽略，永远不能覆盖已验证身份。
                return validate_user_id(user_id)

        # 没有有效会话。这里**明确拒绝**而不是静默忽略 `X-User-ID`：
        # 静默忽略会让调用方以为自己在用某个身份，实际上后端在用另一个（或在拒绝它）。
        if x_user_id is not None:
            raise AuthenticationRequired(
                f"缺少有效会话：{USER_ID_HEADER} 请求头在默认身份模式下不被接受，请先登录"
            )
        raise AuthenticationRequired("缺少有效会话：请先登录")

    return resolve_from_session
