"""统一错误响应契约。

所有业务错误都收敛成同一种响应体：

```json
{ "code": "not_found", "message": "LearningProject 不存在" }
```

`code` 供程序判断，`message` 供人阅读；可选的 `details` 承载额外结构化信息
（例如字段级校验错误）。

HTTP 状态码按错误种类区分，调用方不需要解析 message 就能判断失败原因：

| code | 状态码 | 含义 |
| --- | --- | --- |
| `authentication_required` | 401 | 缺少或无法识别用户身份 |
| `invalid_credentials` | 401 | 提交的账号或密码不正确 |
| `csrf_rejected` | 403 | 写请求的来源不在受信列表（仅配置受信来源时出现） |
| `not_found` | 404 | 资源不存在（或不属于当前用户） |
| `invalid_input` | 422 | 请求体/查询参数不满足约束 |
| `conflict` | 409 | 目标当前状态不允许该操作（例如重复提交已完成的评估） |
| `method_not_allowed` | 405 | 路由存在但方法不匹配 |
| `internal_error` | 500 | 未预期的服务端错误 |

`authentication_required` 与 `invalid_credentials` 都是 401，但**产品动作不同**：前者是
"你还没登录，去登录页"，后者是"密码错了，就地重试"。客户端按 `code` 分流，不靠 message。

`WWW-Authenticate` 只挂在 **401** 上：404 / 422 / 500 一律不带，否则客户端与监控看到
422 却带着认证质询会误判。

对应 spec：Business errors use one response contract。
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

__all__ = [
    "AUTH_CHALLENGE",
    "ApiError",
    "AuthenticationRequired",
    "Conflict",
    "ErrorCode",
    "InvalidCredentials",
    "InvalidInput",
    "ResourceNotFound",
    "error_body",
    "register_exception_handlers",
]

logger = logging.getLogger("opentutor.api")

#: 401 响应携带的认证质询。会话认证不是已注册的 HTTP 认证方案，因此用自定义 scheme。
AUTH_CHALLENGE = 'Session realm="opentutor"'


class ErrorCode:
    """错误码常量。"""

    AUTHENTICATION_REQUIRED = "authentication_required"
    INVALID_CREDENTIALS = "invalid_credentials"
    CSRF_REJECTED = "csrf_rejected"
    NOT_FOUND = "not_found"
    INVALID_INPUT = "invalid_input"
    CONFLICT = "conflict"
    METHOD_NOT_ALLOWED = "method_not_allowed"
    HTTP_ERROR = "http_error"
    INTERNAL_ERROR = "internal_error"


class ApiError(Exception):
    """所有业务错误的基类。

    业务代码只抛这些异常，不直接构造 HTTP 响应——这样业务规则与传输层解耦。
    """

    status_code: int = 500
    code: str = ErrorCode.INTERNAL_ERROR

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        status_code: int | None = None,
        details: Any = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        if code is not None:
            self.code = code
        if status_code is not None:
            self.status_code = status_code
        self.details = details


class AuthenticationRequired(ApiError):
    """请求没有可用的用户身份。"""

    status_code = 401
    code = ErrorCode.AUTHENTICATION_REQUIRED


class InvalidCredentials(ApiError):
    """提交的账号或密码不正确。

    与 `AuthenticationRequired` 同为 401，但产品动作不同：这是"密码错了，就地重试"，
    而不是"你还没登录"。文案对"账号不存在"与"密码错误"完全一致，避免账号枚举。
    """

    status_code = 401
    code = ErrorCode.INVALID_CREDENTIALS


class ResourceNotFound(ApiError):
    """目标资源不存在，或不属于当前用户。"""

    status_code = 404
    code = ErrorCode.NOT_FOUND


class InvalidInput(ApiError):
    """请求内容不满足接口约束。"""

    status_code = 422
    code = ErrorCode.INVALID_INPUT


class Conflict(ApiError):
    """目标当前状态不允许该操作。

    典型场景：向已提交的评估重复提交，或编辑已完成的评估。它不同于 422——
    请求本身没写错，错的是"现在不能这么做"。
    """

    status_code = 409
    code = ErrorCode.CONFLICT


def error_body(code: str, message: str, details: Any = None) -> dict[str, Any]:
    """构造统一错误响应体。"""
    body: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        body["details"] = details
    return body


#: 校验错误里只保留定位问题所必需的三项。
#:
#: `input` 会原样回显请求体——登录请求里就有明文密码；而且非 JSON 请求体
#: （form / text）时它是 `bytes`，`json.dumps` 序列化失败会把 422 变成 500。
#: `ctx` 可能含无法序列化的异常对象，`url` 是 pydantic 的文档链接，都不需要。
_KEPT_VALIDATION_KEYS = ("type", "loc", "msg")


def _sanitize_validation_errors(errors: Sequence[Any]) -> list[dict[str, Any]]:
    """把 pydantic 的校验错误压平成可 JSON 序列化的结构。

    只保留 `type` / `loc` / `msg`：丢弃 `input`（回显原始请求体，可能含密码）
    与 `ctx`（可能带无法序列化的异常对象）。`loc` 元组转成列表。
    """
    sanitized: list[dict[str, Any]] = []
    for error in errors:
        source = dict(error)
        entry: dict[str, Any] = {key: source[key] for key in _KEPT_VALIDATION_KEYS if key in source}
        loc = entry.get("loc")
        if isinstance(loc, tuple):
            entry["loc"] = list(loc)
        sanitized.append(entry)
    return sanitized


def _auth_challenge_headers(status_code: int) -> dict[str, str] | None:
    """401 才带 `WWW-Authenticate`；其余状态码一律不带。"""
    if status_code == 401:
        return {"WWW-Authenticate": AUTH_CHALLENGE}
    return None


def register_exception_handlers(app: FastAPI) -> None:
    """把所有异常出口收敛到同一个响应契约。"""

    @app.exception_handler(ApiError)
    async def _handle_api_error(_request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, ApiError)
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(exc.code, exc.message, exc.details),
            headers=_auth_challenge_headers(exc.status_code),
        )

    @app.exception_handler(RequestValidationError)
    async def _handle_validation_error(_request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, RequestValidationError)
        return JSONResponse(
            status_code=422,
            content=error_body(
                ErrorCode.INVALID_INPUT,
                "请求参数不满足接口约束",
                {"errors": _sanitize_validation_errors(exc.errors())},
            ),
        )

    @app.exception_handler(StarletteHTTPException)
    async def _handle_http_error(_request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, StarletteHTTPException)
        code = {
            401: ErrorCode.AUTHENTICATION_REQUIRED,
            404: ErrorCode.NOT_FOUND,
            405: ErrorCode.METHOD_NOT_ALLOWED,
            422: ErrorCode.INVALID_INPUT,
        }.get(exc.status_code, ErrorCode.HTTP_ERROR)
        detail = exc.detail if isinstance(exc.detail, str) else "请求无法处理"
        headers = dict(getattr(exc, "headers", None) or {})
        if exc.status_code == 401:
            headers.setdefault("WWW-Authenticate", AUTH_CHALLENGE)
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(code, detail),
            headers=headers or None,
        )

    @app.exception_handler(Exception)
    async def _handle_unexpected_error(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("未预期的服务端错误", exc_info=exc)
        return JSONResponse(
            status_code=500,
            content=error_body(ErrorCode.INTERNAL_ERROR, "服务端内部错误"),
        )
