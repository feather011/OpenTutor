"""密码哈希。

对应 openspec changes/authentication-foundation 的 design.md D3：

* 算法是 PBKDF2-HMAC-SHA256，存储格式
  `pbkdf2_sha256$<iterations>$<salt_b64>$<hash_b64>`；
* 每个账号一枚 16 字节随机 salt，因此同一密码两次哈希得到不同的存储值；
* 迭代次数默认 600000，可由 `OT_AUTH_PBKDF2_ITERATIONS` 覆盖——测试套件用低值是
  **显式配置**，默认值始终是生产值。

只用标准库：本仓没有装 `argon2` / `bcrypt` / `passlib`，引入它们要动依赖清单与
部署环境，而本组只有预置账号、单机内部使用，PBKDF2 的默认迭代次数已经够。

明文密码**不落库、不进日志**，本模块只负责"密码 → 存储值"与"密码 + 存储值 → 是否匹配"。
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import secrets

__all__ = [
    "ALGORITHM",
    "DEFAULT_ITERATIONS",
    "SALT_BYTES",
    "hash_password",
    "needs_rehash",
    "verify_password",
    "verify_password_against_dummy",
]

ALGORITHM = "pbkdf2_sha256"
SALT_BYTES = 16
DEFAULT_ITERATIONS = 600_000

#: 哑值校验使用的固定 salt。它不对应任何真实账号，只用于让"账号不存在"与"密码错误"
#: 付出同样的计算代价，消除时间侧信道。
_DUMMY_SALT = b"\x00" * SALT_BYTES


def _encode(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def _derive(password: str, salt: bytes, iterations: int, length: int) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations, dklen=length)


def hash_password(password: str, *, iterations: int = DEFAULT_ITERATIONS) -> str:
    """把明文密码哈希成可入库的存储值。

    每次调用都生成新的随机 salt，因此同一个密码的两次哈希结果不同。
    """
    if iterations < 1:
        raise ValueError(f"迭代次数必须是正整数，收到 {iterations}")
    salt = secrets.token_bytes(SALT_BYTES)
    derived = _derive(password, salt, iterations, length=32)
    return f"{ALGORITHM}${iterations}${_encode(salt)}${_encode(derived)}"


def verify_password(password: str, stored: str) -> bool:
    """校验明文密码是否与存储值匹配。

    存储值格式非法时返回 `False` 而不是抛错：一个坏掉的哈希不应该让登录端点 500。
    比较用 `hmac.compare_digest`，避免按字节提前返回带来的时序差异。
    """
    try:
        algorithm, iterations_text, salt_b64, hash_b64 = stored.split("$")
    except ValueError:
        return False
    if algorithm != ALGORITHM:
        return False
    try:
        iterations = int(iterations_text)
        salt = base64.b64decode(salt_b64, validate=True)
        expected = base64.b64decode(hash_b64, validate=True)
    except (ValueError, binascii.Error):
        return False
    if iterations < 1 or not salt or not expected:
        return False
    actual = _derive(password, salt, iterations, length=len(expected))
    return hmac.compare_digest(actual, expected)


def verify_password_against_dummy(password: str, *, iterations: int = DEFAULT_ITERATIONS) -> bool:
    """对固定哑值做一次与真实校验等价的 PBKDF2 计算，并恒返回 `False`。

    登录端点在此账号不存在时调用它：否则"账号不存在"会比"密码错误"快几十到几百毫秒，
    调用方据此就能枚举出哪些账号存在。这里不再拼接一个假存储值再解析一遍——那会算两次，
    代价是真实校验的两倍，反而成了反向的侧信道。
    """
    _derive(password, _DUMMY_SALT, iterations, length=32)
    return False


def needs_rehash(stored: str, *, iterations: int = DEFAULT_ITERATIONS) -> bool:
    """存储值的算法或迭代次数是否与当前配置不同。

    用途：登录成功后把老参数下的哈希**原地升级**到当前工作因子。这样做同时修掉
    审计 A3 指出的时间侧信道——只要账号登录过一次，它的存储迭代次数就等于配置值，
    与"账号不存在"时哑校验使用的参数一致。

    存储值格式非法时返回 `True`：下次登录会重建它。
    """
    try:
        algorithm, iterations_text = stored.split("$")[:2]
    except ValueError:
        return True
    if algorithm != ALGORITHM:
        return True
    try:
        return int(iterations_text) != iterations
    except ValueError:
        return True
