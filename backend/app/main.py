"""ASGI 入口。

`uvicorn app.main:app` 或 `python -m app` 都从这里启动。

数据库引擎由根应用在启动时创建、关闭时释放；健康探针由根应用统一注册，
这里不需要额外装配。
"""

from __future__ import annotations

from app.core.app import create_app
from app.core.config import get_settings

settings = get_settings()

app = create_app(settings)
