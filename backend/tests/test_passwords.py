"""密码哈希工具。

对应 openspec changes/authentication-foundation 的 tasks 2.3 与 spec：

* Account passwords are stored only as salted one-way hashes

覆盖：存储值不是明文、同一密码两次哈希不同、正确密码能校验通过、错误密码不通过、
坏掉的存储值不抛错、配置非法迭代次数直接失败。
"""

from __future__ import annotations

import base64

import pytest

from app.core.passwords import (
    ALGORITHM,
    DEFAULT_ITERATIONS,
    SALT_BYTES,
    hash_password,
    verify_password,
    verify_password_against_dummy,
)

PASSWORD = "correct horse battery staple"
#: 测试用低迭代次数是**显式配置**；默认值 600000 是生产值，不受测试影响。
TEST_ITERATIONS = 1_000


def test_the_stored_value_is_not_the_plain_text() -> None:
    stored = hash_password(PASSWORD, iterations=TEST_ITERATIONS)

    assert stored != PASSWORD
    assert PASSWORD not in stored
    assert stored.startswith(f"{ALGORITHM}$")


def test_the_same_password_hashes_differently_each_time() -> None:
    first = hash_password(PASSWORD, iterations=TEST_ITERATIONS)
    second = hash_password(PASSWORD, iterations=TEST_ITERATIONS)

    assert first != second


def test_the_stored_value_carries_its_own_salt_and_iterations() -> None:
    stored = hash_password(PASSWORD, iterations=TEST_ITERATIONS)
    algorithm, iterations, salt_b64, hash_b64 = stored.split("$")

    assert algorithm == ALGORITHM
    assert int(iterations) == TEST_ITERATIONS
    assert len(salt_b64) > 0
    assert len(hash_b64) > 0


def test_the_correct_password_verifies() -> None:
    stored = hash_password(PASSWORD, iterations=TEST_ITERATIONS)

    assert verify_password(PASSWORD, stored) is True


def test_a_wrong_password_does_not_verify() -> None:
    stored = hash_password(PASSWORD, iterations=TEST_ITERATIONS)

    assert verify_password("wrong password", stored) is False


def test_a_different_salt_still_verifies_the_same_password() -> None:
    """salt 每账号独立，但校验时不依赖 salt 是否与本次生成的一致。"""
    first = hash_password(PASSWORD, iterations=TEST_ITERATIONS)
    second = hash_password(PASSWORD, iterations=TEST_ITERATIONS)

    assert verify_password(PASSWORD, first) is True
    assert verify_password(PASSWORD, second) is True


@pytest.mark.parametrize(
    "broken",
    [
        "",
        "plain-text",
        "pbkdf2_sha256$not-a-number$c2FsdA==$aGFzaA==",
        "pbkdf2_sha256$1000$***$***",
        "argon2id$1000$c2FsdA==$aGFzaA==",
        "pbkdf2_sha256$0$c2FsdA==$aGFzaA==",
    ],
)
def test_a_broken_stored_value_does_not_raise(broken: str) -> None:
    """坏掉的哈希不应该让登录端点 500，只应该校验失败。"""
    assert verify_password(PASSWORD, broken) is False


def test_an_invalid_iteration_count_is_rejected() -> None:
    with pytest.raises(ValueError):
        hash_password(PASSWORD, iterations=0)


def test_the_default_iteration_count_is_the_production_value() -> None:
    assert DEFAULT_ITERATIONS == 600_000


def test_the_salt_is_sixteen_bytes() -> None:
    """salt 长度写死在这里，防止"为了省事"被改成短值。"""
    stored = hash_password(PASSWORD, iterations=TEST_ITERATIONS)
    salt = base64.b64decode(stored.split("$")[2])

    assert len(salt) == SALT_BYTES == 16


def test_the_dummy_verification_always_fails_but_does_the_work() -> None:
    """账号不存在时走哑校验：恒失败，且不会因为"账号不存在"而提前返回。"""
    assert verify_password_against_dummy(PASSWORD, iterations=TEST_ITERATIONS) is False
