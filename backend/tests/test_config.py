"""配置管理测试。

对应 spec：Configuration is externalised with usable defaults
（配置外部化，且每项都有可用默认值）。
"""

from __future__ import annotations

from typing import Any

import pytest
from pydantic import ValidationError

from app.core.config import (
    DEFAULT_API_PREFIX,
    DEFAULT_DATABASE_URL,
    DEFAULT_HOST,
    DEFAULT_PORT,
    Settings,
)

ENV_KEYS = (
    "DATABASE_URL",
    "OT_DATABASE_URL",
    "OT_API_PREFIX",
    "OT_HOST",
    "OT_PORT",
    "OT_AUTH_MODE",
    "OT_AUTH_SESSION_TTL_SECONDS",
    "OT_AUTH_PBKDF2_ITERATIONS",
    "OT_AUTH_COOKIE_NAME",
    "OT_AUTH_COOKIE_SECURE",
)


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """清掉环境变量，保证默认值用例可重复。"""
    for key in ENV_KEYS:
        monkeypatch.delenv(key, raising=False)


def test_defaults_are_usable() -> None:
    """零配置时能拿到一套可用的默认值。"""
    settings = Settings(_env_file=None)

    assert settings.database_url == DEFAULT_DATABASE_URL
    assert settings.api_prefix == DEFAULT_API_PREFIX == "/api"
    assert settings.host == DEFAULT_HOST == "127.0.0.1"
    assert settings.port == DEFAULT_PORT == 8020


def test_environment_overrides_are_applied(monkeypatch: pytest.MonkeyPatch) -> None:
    """环境变量可以覆盖默认值。"""
    monkeypatch.setenv("OT_API_PREFIX", "backend")
    monkeypatch.setenv("OT_HOST", "0.0.0.0")
    monkeypatch.setenv("OT_PORT", "9000")
    monkeypatch.setenv("DATABASE_URL", "sqlite+aiosqlite:///./var/other.db")

    settings = Settings(_env_file=None)

    assert settings.api_prefix == "/backend"
    assert settings.host == "0.0.0.0"
    assert settings.port == 9000
    assert settings.database_url == "sqlite+aiosqlite:///./var/other.db"


def test_api_prefix_is_normalized(monkeypatch: pytest.MonkeyPatch) -> None:
    """前缀补前导斜杠、去尾部斜杠。"""
    monkeypatch.setenv("OT_API_PREFIX", "api/v1/")
    assert Settings(_env_file=None).api_prefix == "/api/v1"


def test_api_prefix_cannot_be_root() -> None:
    """'/' 不是合法的业务前缀。"""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, api_prefix="/")


@pytest.mark.parametrize("value", ["", "   "])
def test_api_prefix_cannot_be_blank(value: str) -> None:
    """空白前缀非法。"""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, api_prefix=value)


@pytest.mark.parametrize("value", ["", "   ", "not-a-url", "://missing-driver"])
def test_invalid_database_url_is_rejected(value: str) -> None:
    """非法连接串在构造时就报错，不静默回落默认值。"""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, database_url=value)


@pytest.mark.parametrize("value", [0, -1, 65536])
def test_port_out_of_range_is_rejected(value: int) -> None:
    """端口必须落在 1..65535。"""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, port=value)


def test_settings_do_not_embed_secrets() -> None:
    """配置模型只暴露公开的连接/监听/模式参数，不含任何密钥字段。

    字段集合随能力增加而扩展（`auth_mode` 来自身份层改造），但每一项都必须是可公开的
    配置值；任何明文凭据或密钥都不允许出现在这里。
    """
    fields = set(Settings.model_fields)
    assert fields == {
        "database_url",
        "api_prefix",
        "host",
        "port",
        "auth_mode",
        "auth_session_ttl_seconds",
        "auth_pbkdf2_iterations",
        "auth_cookie_name",
        "auth_cookie_secure",
        "auth_trusted_origins",
        "mentor_enabled",
        "mentor_credential_key",
        "mentor_max_message_chars",
        "mentor_history_message_limit",
        "mentor_history_char_limit",
        "mentor_heartbeat_seconds",
        "mentor_run_stale_seconds",
        "mentor_stale_sweep_seconds",
        "mentor_cancel_timeout_seconds",
        "mentor_fake_runtime",
    }
    # The encryption key is the one secret-bearing setting; Pydantic masks it.
    from pydantic import SecretStr

    default = Settings(_env_file=None, mentor_credential_key="not-the-real-key")
    assert isinstance(default.mentor_credential_key, SecretStr)
    assert "**********" in repr(default.mentor_credential_key)
    assert "not-the-real-key" not in repr(default.mentor_credential_key)


# ------------------------------------------------------------------ 身份与鉴权配置


def test_auth_defaults_are_usable() -> None:
    """零配置启动：身份相关的每一项都有可用默认值。"""
    settings = Settings(_env_file=None)

    assert settings.auth_mode == "session"
    assert settings.auth_session_ttl_seconds == 7 * 24 * 60 * 60
    assert settings.auth_pbkdf2_iterations == 600_000
    assert settings.auth_cookie_name == "opentutor_session"
    assert settings.auth_cookie_secure is False
    assert settings.auth_trusted_origins == ""
    assert settings.trusted_origins == ()


def test_trusted_origins_are_parsed_from_a_comma_separated_list() -> None:
    settings = Settings(
        _env_file=None,
        auth_trusted_origins=" https://app.example , https://admin.example/ ",
    )

    assert settings.trusted_origins == ("https://app.example", "https://admin.example")


def test_auth_is_configured_from_the_documented_environment_variables(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OT_AUTH_MODE", "header")
    monkeypatch.setenv("OT_AUTH_SESSION_TTL_SECONDS", "60")
    monkeypatch.setenv("OT_AUTH_PBKDF2_ITERATIONS", "1000")
    monkeypatch.setenv("OT_AUTH_COOKIE_NAME", "ot_session")
    monkeypatch.setenv("OT_AUTH_COOKIE_SECURE", "true")

    settings = Settings(_env_file=None)

    assert settings.auth_mode == "header"
    assert settings.auth_session_ttl_seconds == 60
    assert settings.auth_pbkdf2_iterations == 1000
    assert settings.auth_cookie_name == "ot_session"
    assert settings.auth_cookie_secure is True


@pytest.mark.parametrize(
    ("field", "env_name", "value"),
    [
        ("auth_mode", "OT_AUTH_MODE", "jwt"),
        ("auth_session_ttl_seconds", "OT_AUTH_SESSION_TTL_SECONDS", 0),
        ("auth_pbkdf2_iterations", "OT_AUTH_PBKDF2_ITERATIONS", 0),
        ("auth_cookie_name", "OT_AUTH_COOKIE_NAME", ""),
        ("auth_cookie_name", "OT_AUTH_COOKIE_NAME", "bad name"),
    ],
)
def test_an_invalid_auth_setting_fails_at_startup(field: str, env_name: str, value: object) -> None:
    """非法值在构造时直接失败，并指出**是哪一项**——不静默回落。"""
    overrides: Any = {field: value}
    with pytest.raises(ValidationError) as excinfo:
        Settings(_env_file=None, **overrides)

    assert env_name in str(excinfo.value)


def test_auth_mode_is_case_insensitive_in_value() -> None:
    """环境变量名匹配大小写不敏感，取值也归一化——`HEADER` 与 `header` 等价。"""
    assert Settings(_env_file=None, auth_mode="HEADER").auth_mode == "header"
