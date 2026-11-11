"""运行时配置。

设计依据（openspec/changes/backend-foundation/design.md D2 / D6 / D12）：

* 配置全部来自环境变量，每一项都有可用默认值，使开发环境可以零配置启动；
* 非法值在构造时直接报错，不静默回落到默认值（spec：Configuration is externalised
  with usable defaults）；
* 配置里不存放任何密钥，也不硬编码与具体环境相关的路径。

`.env` 只用于本地开发，且被仓库根 `.gitignore` 排除；模板见 `.env.example`。
"""

from __future__ import annotations

from functools import lru_cache

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

__all__ = ["Settings", "get_settings"]

DEFAULT_DATABASE_URL = "sqlite+aiosqlite:///./var/opentutor.db"
DEFAULT_API_PREFIX = "/api"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8020


class Settings(BaseSettings):
    """后端运行时配置。

    环境变量名：

    | 变量 | 默认值 | 说明 |
    | --- | --- | --- |
    | `DATABASE_URL` / `OT_DATABASE_URL` | `sqlite+aiosqlite:///./var/opentutor.db` | 数据库连接串 |
    | `OT_API_PREFIX` | `/api` | 业务路由前缀 |
    | `OT_HOST` | `127.0.0.1` | 开发服务器监听地址 |
    | `OT_PORT` | `8020` | 开发服务器监听端口 |
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
        populate_by_name=True,
    )

    database_url: str = Field(
        default=DEFAULT_DATABASE_URL,
        validation_alias=AliasChoices("DATABASE_URL", "OT_DATABASE_URL"),
    )
    api_prefix: str = Field(
        default=DEFAULT_API_PREFIX,
        validation_alias=AliasChoices(
            "OT_API_PREFIX",
        ),
    )
    host: str = Field(
        default=DEFAULT_HOST,
        validation_alias=AliasChoices(
            "OT_HOST",
        ),
    )
    port: int = Field(
        default=DEFAULT_PORT,
        validation_alias=AliasChoices(
            "OT_PORT",
        ),
    )

    @field_validator("database_url")
    @classmethod
    def _check_database_url(cls, value: str) -> str:
        """连接串必须是可解析的数据库 URL。

        这里只做 URL 解析校验，不建立连接、不创建引擎——连接由数据库层负责。
        """
        if not value.strip():
            raise ValueError("DATABASE_URL 不能为空")
        try:
            url = make_url(value)
        except Exception as exc:
            raise ValueError(f"DATABASE_URL 不是合法的数据库连接串: {value!r}") from exc
        if not url.drivername:
            raise ValueError(f"DATABASE_URL 缺少驱动名: {value!r}")
        return value

    @field_validator("api_prefix")
    @classmethod
    def _normalize_api_prefix(cls, value: str) -> str:
        """前缀统一成 `/xxx` 形式：补前导斜杠、去尾部斜杠。"""
        prefix = value.strip()
        if not prefix:
            raise ValueError("OT_API_PREFIX 不能为空")
        if not prefix.startswith("/"):
            prefix = "/" + prefix
        prefix = prefix.rstrip("/")
        if not prefix:
            raise ValueError("OT_API_PREFIX 不能是 '/'")
        return prefix

    @field_validator("port")
    @classmethod
    def _check_port(cls, value: int) -> int:
        if not 1 <= value <= 65535:
            raise ValueError(f"OT_PORT 必须在 1..65535 之间，收到 {value}")
        return value


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """进程级配置单例。

    只在启动路径上调用；测试请直接构造 `Settings(...)`，避免缓存影响用例。
    """
    return Settings()
