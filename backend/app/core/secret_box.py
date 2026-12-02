"""Authenticated encryption for mentor provider credentials.

The envelope is stored as one base64 JSON string. The encryption key comes from
server configuration only; a missing or malformed key is a hard failure for the
mentor feature. No plaintext fallback exists.
"""

from __future__ import annotations

import base64
import binascii
import json
import os
from dataclasses import dataclass
from typing import Any

__all__ = ["EncryptedSecret", "SecretBox", "SecretBoxError", "secret_box_from_config"]

FORMAT_VERSION = 1
_NONCE_BYTES = 12
_KEY_BYTES = 32


class SecretBoxError(Exception):
    """Base64/key/ciphertext failure. Never includes the plaintext."""


@dataclass(frozen=True)
class EncryptedSecret:
    token: str
    format_version: int
    key_version: int


class SecretBox:
    """AES-256-GCM envelope bound to an AAD string."""

    def __init__(self, key: bytes, *, key_version: int = 1) -> None:
        if len(key) != _KEY_BYTES:
            raise SecretBoxError("凭据加密密钥必须是 32 字节")
        try:
            from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        except ImportError as exc:
            raise SecretBoxError("缺少 cryptography 依赖") from exc
        self._cipher = AESGCM(key)
        self._key_version = key_version

    @classmethod
    def from_base64(cls, value: str, *, key_version: int = 1) -> SecretBox:
        try:
            key = base64.b64decode(value, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise SecretBoxError("凭据加密密钥不是合法的 base64") from exc
        return cls(key, key_version=key_version)

    @property
    def key_version(self) -> int:
        return self._key_version

    def encrypt(self, payload: dict[str, Any], *, aad: str) -> EncryptedSecret:
        """Encrypt a JSON object. The AAD is supplied by the credential service."""
        nonce = os.urandom(_NONCE_BYTES)
        plaintext = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        ciphertext = self._cipher.encrypt(nonce, plaintext, aad.encode("utf-8"))
        envelope = {
            "v": FORMAT_VERSION,
            "nonce": base64.b64encode(nonce).decode("ascii"),
            "ciphertext": base64.b64encode(ciphertext).decode("ascii"),
        }
        token = base64.b64encode(
            json.dumps(envelope, separators=(",", ":")).encode("utf-8")
        ).decode("ascii")
        return EncryptedSecret(
            token=token, format_version=FORMAT_VERSION, key_version=self._key_version
        )

    def decrypt(self, token: str, *, aad: str, format_version: int | None = None) -> dict[str, Any]:
        """Decrypt and parse an envelope. Any mismatch is a generic failure."""
        try:
            envelope = json.loads(base64.b64decode(token, validate=True))
            version = int(envelope["v"])
            if format_version is not None and version != format_version:
                raise SecretBoxError("凭据信封版本不匹配")
            nonce = base64.b64decode(envelope["nonce"], validate=True)
            ciphertext = base64.b64decode(envelope["ciphertext"], validate=True)
            plaintext = self._cipher.decrypt(nonce, ciphertext, aad.encode("utf-8"))
            parsed = json.loads(plaintext)
        except SecretBoxError:
            raise
        except (KeyError, TypeError, ValueError, binascii.Error, json.JSONDecodeError) as exc:
            raise SecretBoxError("凭据密文无法解密") from exc
        except Exception as exc:  # cryptography raises InvalidTag, a plain Exception
            raise SecretBoxError("凭据密文无法解密") from exc
        if not isinstance(parsed, dict):
            raise SecretBoxError("凭据明文不是对象")
        return parsed


def secret_box_from_config(encoded_key: str, *, key_version: int = 1) -> SecretBox:
    """Construct from Settings; a missing key is always a failure here."""
    if not encoded_key:
        raise SecretBoxError("缺少 OT_MENTOR_CREDENTIAL_KEY")
    return SecretBox.from_base64(encoded_key, key_version=key_version)
