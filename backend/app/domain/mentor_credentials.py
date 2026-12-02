"""Mentor provider credentials.

AgentScope's CredentialFactory validates credential shapes; this service owns
OpenTutor's encrypted persistence and per-account isolation. AgentScope app
storage is never used.

An account may keep several credentials (one per provider, or several for the
same provider). Exactly one row is ``is_active``; runs always use the active
row. The invariant is enforced here in a transaction — the database only has a
lookup index, no portable partial unique index.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import ApiError, InvalidInput, ResourceNotFound
from app.core.secret_box import FORMAT_VERSION, EncryptedSecret, SecretBox, SecretBoxError
from app.core.time import utc_now
from app.models.mentor import MentorCredentialRow

__all__ = [
    "CredentialMetadata",
    "CredentialPayload",
    "CredentialRequired",
    "CredentialUnavailable",
    "MentorCredentialService",
]

#: Bound the list so a settings page cannot grow without limit.
MAX_CREDENTIALS_PER_USER = 5


class CredentialUnavailable(ApiError):
    """The stored credential exists but cannot be used."""

    def __init__(self) -> None:
        super().__init__(
            "导师模型凭据暂时不可用，请重新配置。",
            code="mentor_credential_unavailable",
            status_code=503,
        )


class CredentialRequired(ApiError):
    """No credential is configured for the account."""

    def __init__(self) -> None:
        super().__init__(
            "还没有配置导师模型凭据。",
            code="mentor_credential_required",
            status_code=409,
        )


class CredentialNotFound(ResourceNotFound):
    """The credential does not exist or belongs to someone else."""

    def __init__(self) -> None:
        super().__init__("凭据不存在")


@dataclass(frozen=True)
class CredentialMetadata:
    id: str
    name: str
    provider: str
    model: str
    parameters: dict[str, Any]
    is_active: bool
    format_version: int
    key_version: int
    updated_at: datetime


@dataclass(frozen=True)
class CredentialPayload:
    credential: dict[str, Any]
    provider: str
    model: str
    parameters: dict[str, Any]


class MentorCredentialService:
    """Encrypted, named credentials with a single active row per account."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        secret_box: SecretBox,
        *,
        validator: Callable[[dict[str, Any]], None],
    ) -> None:
        self._session_factory = session_factory
        self._secret_box = secret_box
        self._validator = validator

    async def list(self, user_id: str) -> list[CredentialMetadata]:
        async with self._session_factory() as session:
            rows = await session.scalars(
                select(MentorCredentialRow)
                .where(MentorCredentialRow.user_id == user_id)
                .order_by(
                    MentorCredentialRow.is_active.desc(),
                    MentorCredentialRow.updated_at.desc(),
                )
            )
            return [self._metadata(row) for row in rows]

    async def create(
        self,
        user_id: str,
        credential: dict[str, Any],
        model: str,
        parameters: dict[str, Any] | None = None,
        name: str | None = None,
    ) -> CredentialMetadata:
        provider = self._validate(credential, model, parameters)
        params = dict(parameters or {})

        now = utc_now()
        async with self._session_factory() as session:
            count = await session.scalar(
                select(func.count())
                .select_from(MentorCredentialRow)
                .where(MentorCredentialRow.user_id == user_id)
            )
            if int(count or 0) >= MAX_CREDENTIALS_PER_USER:
                raise InvalidInput(f"最多只能保存 {MAX_CREDENTIALS_PER_USER} 个模型凭据")
            credential_id = str(uuid.uuid4())
            encrypted = self._encrypt(user_id, credential_id, provider, credential)
            row = MentorCredentialRow(
                id=credential_id,
                user_id=user_id,
                name=self._safe_name(name, provider),
                provider=provider,
                model=model.strip(),
                parameters=params,
                is_active=not count,
                secret_ciphertext=encrypted.token,
                format_version=FORMAT_VERSION,
                key_version=encrypted.key_version,
                created_at=now,
                updated_at=now,
            )
            session.add(row)
            await session.commit()
            return self._metadata(row)

    async def update(
        self,
        user_id: str,
        credential_id: str,
        credential: dict[str, Any],
        model: str,
        parameters: dict[str, Any] | None = None,
        name: str | None = None,
    ) -> CredentialMetadata:
        provider = self._validate(credential, model, parameters)
        params = dict(parameters or {})

        async with self._session_factory() as session:
            row = await self._owned(session, user_id, credential_id)
            encrypted = self._encrypt(user_id, row.id, provider, credential)
            row.name = self._safe_name(name, provider)
            row.provider = provider
            row.model = model.strip()
            row.parameters = params
            row.secret_ciphertext = encrypted.token
            row.format_version = FORMAT_VERSION
            row.key_version = encrypted.key_version
            row.updated_at = utc_now()
            await session.commit()
            return self._metadata(row)

    async def delete(self, user_id: str, credential_id: str) -> None:
        async with self._session_factory() as session:
            row = await self._owned(session, user_id, credential_id)
            was_active = row.is_active
            await session.delete(row)
            await session.flush()
            if was_active:
                replacement = await session.scalar(
                    select(MentorCredentialRow)
                    .where(MentorCredentialRow.user_id == user_id)
                    .order_by(MentorCredentialRow.updated_at.desc())
                    .limit(1)
                )
                if replacement is not None:
                    replacement.is_active = True
            await session.commit()

    async def activate(self, user_id: str, credential_id: str) -> CredentialMetadata:
        async with self._session_factory() as session:
            row = await self._owned(session, user_id, credential_id)
            await session.execute(
                update(MentorCredentialRow)
                .where(MentorCredentialRow.user_id == user_id)
                .values(is_active=False)
            )
            row.is_active = True
            await session.commit()
            return self._metadata(row)

    async def load(self, user_id: str) -> CredentialPayload:
        """Decrypt the active credential for a run. Any failure is a generic 503."""
        async with self._session_factory() as session:
            row = await session.scalar(
                select(MentorCredentialRow)
                .where(
                    MentorCredentialRow.user_id == user_id,
                    MentorCredentialRow.is_active.is_(True),
                )
                .order_by(MentorCredentialRow.updated_at.desc())
                .limit(1)
            )
            if row is None:
                raise CredentialRequired()
            aad = self._aad(
                user_id,
                row.id,
                row.provider,
                row.format_version,
                row.key_version,
            )
            try:
                credential = self._secret_box.decrypt(
                    row.secret_ciphertext,
                    aad=aad,
                    format_version=row.format_version,
                )
            except SecretBoxError as exc:
                raise CredentialUnavailable() from exc
            return CredentialPayload(
                credential=credential,
                provider=row.provider,
                model=row.model,
                parameters=dict(row.parameters or {}),
            )

    # ------------------------------------------------------------------ helpers

    def _validate(
        self,
        credential: dict[str, Any],
        model: str,
        parameters: dict[str, Any] | None,
    ) -> str:
        provider = credential.get("type") if isinstance(credential, dict) else None
        if not isinstance(provider, str) or not provider.strip():
            raise InvalidInput("凭据缺少 provider 类型")
        if len(provider) > 50:
            raise InvalidInput("Provider 类型过长")
        if not isinstance(model, str) or not model.strip():
            raise InvalidInput("模型名称不能为空")
        if len(model.strip()) > 100:
            raise InvalidInput("模型名称不能超过 100 个字符")
        if parameters is not None and not isinstance(parameters, dict):
            raise InvalidInput("模型参数必须是对象")
        # Adapter uses AgentScope CredentialFactory; it must not echo the secret.
        self._validator(credential)
        return provider

    @staticmethod
    def _safe_name(name: str | None, provider: str) -> str:
        value = (name or "").strip() or provider
        return value[:100]

    def _encrypt(
        self,
        user_id: str,
        credential_id: str,
        provider: str,
        credential: dict[str, Any],
    ) -> EncryptedSecret:
        aad = self._aad(
            user_id,
            credential_id,
            provider,
            FORMAT_VERSION,
            self._secret_box.key_version,
        )
        return self._secret_box.encrypt(credential, aad=aad)

    @staticmethod
    async def _owned(
        session: AsyncSession, user_id: str, credential_id: str
    ) -> MentorCredentialRow:
        row = await session.scalar(
            select(MentorCredentialRow).where(
                MentorCredentialRow.id == credential_id,
                MentorCredentialRow.user_id == user_id,
            )
        )
        if row is None:
            raise CredentialNotFound()
        return row

    @staticmethod
    def _metadata(row: MentorCredentialRow) -> CredentialMetadata:
        return CredentialMetadata(
            id=row.id,
            name=row.name or row.provider,
            provider=row.provider,
            model=row.model,
            parameters=dict(row.parameters or {}),
            is_active=row.is_active,
            format_version=row.format_version,
            key_version=row.key_version,
            updated_at=row.updated_at,
        )

    @staticmethod
    def _aad(
        user_id: str,
        credential_id: str,
        provider: str,
        format_version: int,
        key_version: int,
    ) -> str:
        return (
            f"mentor-credential|v{format_version}|{user_id}|{credential_id}|"
            f"{provider}|key{key_version}"
        )
