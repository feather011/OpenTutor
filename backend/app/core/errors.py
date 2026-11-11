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
| `not_found` | 404 | 资源不存在（或不属于当前用户） |
| `invalid_input` | 422 | 请求体/查询参数不满足约束 |
| `method_not_allowed` | 405 | 路由存在但方法不匹配 |
| `internal_error` | 500 | 未预期的服务端错误 |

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
    "ApiError",
    "AuthenticationRequired",
    "ErrorCode",
    "InvalidInput",
    "ResourceNotFound",
    "error_body",
    "register_exception_handlers",
]

logger = logging.getLogger("opentutor.api")


class ErrorCode:
    """错误码常量。"""

    AUTHENTICATION_REQUIRED = "authentication_required"
    NOT_FOUND = "not_found"
    INVALID_INPUT = "invalid_input"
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


class ResourceNotFound(ApiError):
    """目标资源不存在，或不属于当前用户。"""

    status_code = 404
    code = ErrorCode.NOT_FOUND


class InvalidInput(ApiError):
    """请求内容不满足接口约束。"""

    status_code = 422
    code = ErrorCode.INVALID_INPUT


def error_body(code: str, message: str, details: Any = None) -> dict[str, Any]:
    """构造统一错误响应体。"""
    body: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        body["details"] = details
    return body


def _sanitize_validation_errors(errors: Sequence[Any]) -> list[dict[str, Any]]:
    """把 pydantic 的校验错误压平成可 JSON 序列化的结构。

    `ctx` 里可能带 ValueError 实例，无法直接序列化，因此丢弃；`loc` 元组转成列表。
    """
    sanitized: list[dict[str, Any]] = []
    for error in errors:
        item = {key: value for key, value in dict(error).items() if key != "ctx"}
        loc = item.get("loc")
        if isinstance(loc, tuple):
            item["loc"] = list(loc)
        sanitized.append(item)
    return sanitized


def register_exception_handlers(app: FastAPI) -> None:
    """把所有异常出口收敛到同一个响应契约。"""

    @app.exception_handler(ApiError)
    async def _handle_api_error(_request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, ApiError)
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(exc.code, exc.message, exc.details),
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
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(code, detail),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def _handle_unexpected_error(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("未预期的服务端错误", exc_info=exc)
        return JSONResponse(
            status_code=500,
            content=error_body(ErrorCode.INTERNAL_ERROR, "服务端内部错误"),
        )
