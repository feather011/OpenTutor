"""运行时配置。

设计依据（openspec/changes/backend-foundation/design.md D2 / D6 / D12）：

* 配置全部来自环境变量，每一项都有可用默认值，使开发环境可以零配置启动；
* 非法值在构造时直接报错，不静默回落到默认值（spec：Configuration is externalised
  with usable defaults）；
* 配置里不存放任何密钥，也不硬编码与具体环境相关的路径。

`.env` 只用于本地开发，且被仓库根 `.gitignore` 排除；模板见 `.env.example`。
"""

from __future__ import annotations

import re
from functools import lru_cache
from typing import Literal

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

__all__ = ["AUTH_MODES", "AuthMode", "Settings", "get_settings"]

DEFAULT_DATABASE_URL = "sqlite+aiosqlite:///./var/opentutor.db"
DEFAULT_API_PREFIX = "/api"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8020

#: 身份模式取值。`session` 是默认的鉴权方式；`header` 是显式开启的开发开关。
AuthMode = Literal["session", "header"]
AUTH_MODES: tuple[AuthMode, ...] = ("session", "header")
DEFAULT_AUTH_MODE: AuthMode = "session"

#: 会话默认有效期：7 天（绝对过期，不滑动续期）。
DEFAULT_AUTH_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7
#: 与 `app.core.passwords.DEFAULT_ITERATIONS` 同值；测试用低值必须显式配置。
DEFAULT_AUTH_PBKDF2_ITERATIONS = 600_000
DEFAULT_AUTH_COOKIE_NAME = "opentutor_session"
#: 本地 HTTP 开发不能用 `Secure`，因此默认关；生产环境应显式打开。
DEFAULT_AUTH_COOKIE_SECURE = False

#: Cookie 名只允许 RFC 6265 的 token 字符。
_COOKIE_NAME_PATTERN = re.compile(r"[A-Za-z0-9!#$%&'*+\-.^_`|~]+")


class Settings(BaseSettings):
    """后端运行时配置。

    环境变量名：

    | 变量 | 默认值 | 说明 |
    | --- | --- | --- |
    | `DATABASE_URL` / `OT_DATABASE_URL` | `sqlite+aiosqlite:///./var/opentutor.db` | 数据库连接串 |
    | `OT_API_PREFIX` | `/api` | 业务路由前缀 |
    | `OT_HOST` | `127.0.0.1` | 开发服务器监听地址 |
    | `OT_PORT` | `8020` | 开发服务器监听端口 |
    | `OT_AUTH_MODE` | `session` | 身份模式：`session`（默认，登录态）或 `header`（开发开关） |
    | `OT_AUTH_SESSION_TTL_SECONDS` | `604800` | 会话绝对有效期（秒，默认 7 天），不做滑动续期 |
    | `OT_AUTH_PBKDF2_ITERATIONS` | `600000` | 密码哈希迭代次数；测试用低值须**显式**配置 |
    | `OT_AUTH_COOKIE_NAME` | `opentutor_session` | 承载会话令牌的 Cookie 名 |
    | `OT_AUTH_COOKIE_SECURE` | `false` | Cookie 是否带 `Secure`；本地 HTTP 开发需要关 |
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
    auth_mode: AuthMode = Field(
        default=DEFAULT_AUTH_MODE,
        validation_alias=AliasChoices("OT_AUTH_MODE"),
    )
    auth_session_ttl_seconds: int = Field(
        default=DEFAULT_AUTH_SESSION_TTL_SECONDS,
        validation_alias=AliasChoices("OT_AUTH_SESSION_TTL_SECONDS"),
    )
    auth_pbkdf2_iterations: int = Field(
        default=DEFAULT_AUTH_PBKDF2_ITERATIONS,
        validation_alias=AliasChoices("OT_AUTH_PBKDF2_ITERATIONS"),
    )
    auth_cookie_name: str = Field(
        default=DEFAULT_AUTH_COOKIE_NAME,
        validation_alias=AliasChoices("OT_AUTH_COOKIE_NAME"),
    )
    auth_cookie_secure: bool = Field(
        default=DEFAULT_AUTH_COOKIE_SECURE,
        validation_alias=AliasChoices("OT_AUTH_COOKIE_SECURE"),
    )
    #: CSRF：允许携带会话 Cookie 的额外来源，逗号分隔。留空 = 不做 Origin 校验。
    auth_trusted_origins: str = Field(
        default="",
        validation_alias=AliasChoices("OT_AUTH_TRUSTED_ORIGINS"),
    )

    #: AI 导师总开关。关闭时 mentor 路由不注册，避免本地缺省环境被模型依赖阻塞。
    mentor_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices("OT_MENTOR_ENABLED"),
    )
    #: 凭据加密密钥（base64 32 字节）。启用 mentor 时必填，缺失/非法启动失败。
    mentor_credential_key: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices("OT_MENTOR_CREDENTIAL_KEY"),
    )
    mentor_max_message_chars: int = Field(
        default=8000,
        ge=1,
        validation_alias=AliasChoices("OT_MENTOR_MAX_MESSAGE_CHARS"),
    )
    mentor_history_message_limit: int = Field(
        default=20,
        ge=1,
        validation_alias=AliasChoices("OT_MENTOR_HISTORY_MESSAGE_LIMIT"),
    )
    mentor_history_char_limit: int = Field(
        default=12000,
        ge=1,
        validation_alias=AliasChoices("OT_MENTOR_HISTORY_CHAR_LIMIT"),
    )
    mentor_heartbeat_seconds: int = Field(
        default=15,
        ge=1,
        validation_alias=AliasChoices("OT_MENTOR_HEARTBEAT_SECONDS"),
    )
    mentor_run_stale_seconds: int = Field(
        default=60,
        ge=1,
        validation_alias=AliasChoices("OT_MENTOR_RUN_STALE_SECONDS"),
    )
    mentor_stale_sweep_seconds: int = Field(
        default=30,
        ge=1,
        validation_alias=AliasChoices("OT_MENTOR_STALE_SWEEP_SECONDS"),
    )
    mentor_cancel_timeout_seconds: int = Field(
        default=5,
        ge=1,
        validation_alias=AliasChoices("OT_MENTOR_CANCEL_TIMEOUT_SECONDS"),
    )
    #: 仅开发/E2E：使用确定性假 Runtime，不调用模型。生产必须保持 false。
    mentor_fake_runtime: bool = Field(
        default=False,
        validation_alias=AliasChoices("OT_MENTOR_FAKE_RUNTIME"),
    )

    @property
    def trusted_origins(self) -> tuple[str, ...]:
        """解析后的受信来源（去空白、去尾部斜杠）。空元组表示不校验。"""
        return tuple(
            origin.strip().rstrip("/")
            for origin in self.auth_trusted_origins.split(",")
            if origin.strip()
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

    @field_validator("auth_mode", mode="before")
    @classmethod
    def _normalize_auth_mode(cls, value: object) -> object:
        """身份模式只接受两个确定取值，非法值在启动时直接失败并指出是哪一项。"""
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized not in AUTH_MODES:
                raise ValueError(f"OT_AUTH_MODE 只能是 {' 或 '.join(AUTH_MODES)}，收到 {value!r}")
            return normalized
        return value

    @field_validator("auth_session_ttl_seconds")
    @classmethod
    def _check_session_ttl(cls, value: int) -> int:
        """会话有效期必须是正整数秒：0 或负数会让刚签发的会话立即失效。"""
        if value < 1:
            raise ValueError(f"OT_AUTH_SESSION_TTL_SECONDS 必须是正整数秒，收到 {value}")
        return value

    @field_validator("auth_pbkdf2_iterations")
    @classmethod
    def _check_pbkdf2_iterations(cls, value: int) -> int:
        """迭代次数必须是正整数：0 会让 PBKDF2 退化成不加工作量的哈希。"""
        if value < 1:
            raise ValueError(f"OT_AUTH_PBKDF2_ITERATIONS 必须是正整数，收到 {value}")
        return value

    @field_validator("auth_cookie_name")
    @classmethod
    def _check_cookie_name(cls, value: str) -> str:
        """Cookie 名必须是合法的 RFC 6265 token，否则浏览器会静默丢弃这条 Cookie。"""
        name = value.strip()
        if not name:
            raise ValueError("OT_AUTH_COOKIE_NAME 不能为空")
        if not _COOKIE_NAME_PATTERN.fullmatch(name):
            raise ValueError(f"OT_AUTH_COOKIE_NAME 含非法字符: {value!r}")
        return name

    @model_validator(mode="after")
    def _validate_mentor(self) -> Settings:
        """Mentor 加密密钥与恢复阈值的 fail-closed 校验。"""
        if self.mentor_enabled:
            if not self.mentor_credential_key.get_secret_value():
                raise ValueError("OT_MENTOR_ENABLED=true 时必须配置 OT_MENTOR_CREDENTIAL_KEY")
            import base64
            import binascii

            try:
                raw = base64.b64decode(self.mentor_credential_key.get_secret_value(), validate=True)
            except (binascii.Error, ValueError) as exc:
                raise ValueError(
                    "OT_MENTOR_CREDENTIAL_KEY 必须是 base64 编码的 32 字节密钥"
                ) from exc
            if len(raw) != 32:
                raise ValueError("OT_MENTOR_CREDENTIAL_KEY 必须是 base64 编码的 32 字节密钥")
        minimum_stale = 2 * self.mentor_heartbeat_seconds + 15
        if self.mentor_run_stale_seconds < minimum_stale:
            raise ValueError(
                "OT_MENTOR_RUN_STALE_SECONDS 至少应为 2×OT_MENTOR_HEARTBEAT_SECONDS+15"
            )
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """进程级配置单例。

    只在启动路径上调用；测试请直接构造 `Settings(...)`，避免缓存影响用例。
    """
    return Settings()
