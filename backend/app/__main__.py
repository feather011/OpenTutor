"""开发服务器启动入口：`python -m app`。"""

from __future__ import annotations

import uvicorn

from app.core.config import get_settings


def main() -> None:
    """用配置里的 host/port 启动开发服务器。"""
    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        log_level="info",
    )


if __name__ == "__main__":
    main()
