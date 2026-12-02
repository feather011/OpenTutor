"""Cookie 会话的跨站请求防护。

**当前设计（默认配置）**：CSRF 防护由三条性质共同构成，而不是一个 token：

1. 会话 Cookie 是 `SameSite=Lax`——跨站表单 POST 与跨站 `fetch` 都不会携带它；
2. 所有写操作都是非 GET（`POST` / `PATCH`），因此不存在"跨站图片标签就能触发"的路径；
3. 请求体一律是 JSON，跨站 `fetch` 设置 `Content-Type: application/json` 会触发预检，
   而本服务**没有**启用 CORS，预检不会通过；
4. 前后端同源（开发经 Vite 代理），不存在跨域 Cookie 场景。

**可选加固**：设置 `OT_AUTH_TRUSTED_ORIGINS`（逗号分隔）后，本中间件对**非安全方法**且
**携带 `Origin`** 的请求校验来源；不在白名单里的一律 403 `csrf_rejected`。留空时不做校验，
以保持本地开发（Vite 代理会保留浏览器的 `Origin`）不受影响。

**何时必须打开它**：前后端分域部署、启用 CORS、或新增 form / text 编码的写端点——
这三者任一成立，上面第 2–4 条就不再成立。
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import cast

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.errors import ErrorCode, error_body

__all__ = ["SAFE_METHODS", "OriginGuardMiddleware"]

#: 不改变服务端状态的方法，不需要来源校验。
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def _header(scope: Scope, name: bytes) -> str | None:
    headers = cast("list[tuple[bytes, bytes]]", scope.get("headers", []))
    for key, value in headers:
        if key.lower() == name:
            return value.decode("latin-1")
    return None


class OriginGuardMiddleware:
    """按 `Origin` 白名单拒绝跨站写请求。

    只在 `trusted_origins` 非空时启用；没有 `Origin` 的请求（curl、服务端客户端）
    放行——它们不携带浏览器 Cookie 的跨站语义。
    """

    def __init__(self, app: ASGIApp, *, trusted_origins: Sequence[str]) -> None:
        self.app = app
        self._trusted = frozenset(origin.rstrip("/") for origin in trusted_origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] != "http"
            or not self._trusted
            or scope.get("method", "GET") in SAFE_METHODS
        ):
            await self.app(scope, receive, send)
            return

        origin = _header(scope, b"origin")
        if origin is None or origin.rstrip("/") in self._trusted:
            await self.app(scope, receive, send)
            return

        response = JSONResponse(
            status_code=403,
            content=error_body(
                ErrorCode.CSRF_REJECTED,
                "请求来源不在受信列表中",
            ),
        )
        await response(scope, receive, send)
