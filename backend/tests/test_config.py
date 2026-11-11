"""配置管理测试。

对应 spec：Configuration is externalised with usable defaults
（配置外部化，且每项都有可用默认值）。
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import (
    DEFAULT_API_PREFIX,
    DEFAULT_DATABASE_URL,
    DEFAULT_HOST,
    DEFAULT_PORT,
    Settings,
)

ENV_KEYS = ("DATABASE_URL", "OT_DATABASE_URL", "OT_API_PREFIX", "OT_HOST", "OT_PORT")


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
    """配置模型只暴露公开的连接/监听参数，不含任何密钥字段。"""
    fields = set(Settings.model_fields)
    assert fields == {"database_url", "api_prefix", "host", "port"}
