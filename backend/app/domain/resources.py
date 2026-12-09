"""学习资源的业务规则。

对应 openspec/changes/resource-domain 的 design.md D1–D6：

* 资源归属 `user_id`，由服务端填充；所有读写都带这个条件（越权即 404）；
* 与项目的关系存在 `resource_projects`，`projectIds` 是派生值；
* 更新时 `project_ids` **提供即全量替换**，不提供则保持不变；
* 关联的每个项目都必须属于同一账号，否则整体拒绝；
* 来源章节/页码只在提供时保存，绝不生成。

路由层只做 HTTP 形状，业务规则都在这里。
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from unicodedata import category as unicode_category

from sqlalchemy import delete, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload, undefer

from app.core.errors import ApiError, InvalidInput, ResourceNotFound
from app.core.time import next_updated_at, utc_now
from app.domain.activities import record_activity
from app.domain.knowledge import delete_node_links_for_resource
from app.models.learning_project import LearningProjectRow
from app.models.resource import (
    RESOURCE_SUMMARY_BASES,
    RESOURCE_TYPES,
    ResourceFileRow,
    ResourceRow,
)
from app.models.resource_project import ResourceProjectRow

__all__ = [
    "RESOURCE_SUMMARY_BASES",
    "RESOURCE_TYPES",
    "Resource",
    "ResourceDraft",
    "ResourceFile",
    "ResourceFileInfo",
    "ResourcePatch",
    "ResourceService",
    "ResourceWebSnapshotInfo",
]

TITLE_MAX_LENGTH = 200
CATEGORY_MAX_LENGTH = 100
SOURCE_NAME_MAX_LENGTH = 300
SOURCE_CHAPTER_MAX_LENGTH = 200
SOURCE_EXCERPT_MAX_LENGTH = 20_000
MODEL_SUMMARY_MAX_LENGTH = 20_000
MAX_RESOURCE_FILE_BYTES = 10 * 1024 * 1024
#: Bounded retries when a link set changes despite the resource row lock.
_LINK_RETRIES = 3


class _LinkRetry(Exception):
    """A link was added by a writer that did not hold the resource row lock."""


@dataclass(frozen=True)
class ResourceFileInfo:
    name: str
    size_bytes: int


@dataclass(frozen=True)
class ResourceFile:
    name: str
    content: bytes


@dataclass(frozen=True)
class ResourceWebSnapshotInfo:
    """Provenance metadata for a confirmed web snapshot; never its full text."""

    requested_url: str
    resolved_url: str
    fetched_at: datetime
    content_type: str
    charset: str
    extractor_version: str
    text_chars: int
    text_bytes: int
    truncated: bool
    truncation_reason: str | None


@dataclass(frozen=True)
class Resource:
    """一个学习资源及其派生出的项目关联。"""

    id: str
    user_id: str
    title: str
    type: str
    category: str
    source_name: str
    source_url: str | None
    source_chapter: str | None
    source_page: int | None
    model_summary: str
    source_excerpt: str | None
    summary_basis: str
    keywords: tuple[str, ...]
    project_ids: tuple[str, ...]
    created_at: datetime
    updated_at: datetime
    file: ResourceFileInfo | None = None
    web_snapshot: ResourceWebSnapshotInfo | None = None


@dataclass(frozen=True)
class ResourceDraft:
    """创建资源的输入。只有 `title` 是必填。"""

    title: str
    type: str = "document"
    category: str = ""
    source_name: str = ""
    source_url: str | None = None
    source_chapter: str | None = None
    source_page: int | None = None
    model_summary: str = ""
    source_excerpt: str | None = None
    summary_basis: str = "none"
    keywords: tuple[str, ...] = ()
    project_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class ResourcePatch:
    """更新资源的输入。`None` 表示"不修改"。

    `project_ids` 特殊：`None` 表示不修改关联，空元组表示**解除全部关联**。
    """

    title: str | None = None
    type: str | None = None
    category: str | None = None
    source_name: str | None = None
    source_url: str | None = None
    source_chapter: str | None = None
    source_page: int | None = None
    model_summary: str | None = None
    source_excerpt: str | None = None
    summary_basis: str | None = None
    keywords: tuple[str, ...] | None = None
    project_ids: tuple[str, ...] | None = None


def _require_text(value: str, field_name: str, max_length: int) -> str:
    text = value.strip()
    if not text:
        raise InvalidInput(f"{field_name}不能为空")
    if len(text) > max_length:
        raise InvalidInput(f"{field_name}不能超过 {max_length} 个字符")
    return text


def _optional_text(value: str | None, field_name: str, max_length: int) -> str | None:
    if value is None:
        return None
    text = value.strip()
    if not text:
        return None
    if len(text) > max_length:
        raise InvalidInput(f"{field_name}不能超过 {max_length} 个字符")
    return text


def _require_type(value: str) -> str:
    normalized = value.strip().lower()
    if normalized not in RESOURCE_TYPES:
        raise InvalidInput(f"资源类型只能是 {' / '.join(RESOURCE_TYPES)}")
    return normalized


def _require_summary_basis(value: str) -> str:
    normalized = value.strip().lower()
    if normalized not in RESOURCE_SUMMARY_BASES:
        raise InvalidInput(f"摘要来源只能是 {' / '.join(RESOURCE_SUMMARY_BASES)}")
    return normalized


def _require_page(value: int | None) -> int | None:
    if value is None:
        return None
    if value < 1:
        raise InvalidInput("页码必须是正整数")
    return value


def _normalize_keywords(values: Sequence[str]) -> tuple[str, ...]:
    seen: list[str] = []
    for raw in values:
        keyword = raw.strip()
        if keyword and keyword not in seen:
            seen.append(keyword)
    return tuple(seen)


def _unique(values: Sequence[str]) -> tuple[str, ...]:
    seen: list[str] = []
    for value in values:
        if value and value not in seen:
            seen.append(value)
    return tuple(seen)


class ResourceService:
    """资源 CRUD 与项目关联。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(
        self,
        user_id: str,
        *,
        project_id: str | None = None,
        category: str | None = None,
        resource_type: str | None = None,
        query: str | None = None,
    ) -> list[Resource]:
        """列出当前用户的资源，可按项目、分类、类型与文本过滤。"""
        statement = (
            select(ResourceRow)
            .options(selectinload(ResourceRow.file), selectinload(ResourceRow.snapshot))
            .where(ResourceRow.user_id == user_id)
        )

        if project_id:
            statement = statement.join(
                ResourceProjectRow, ResourceProjectRow.resource_id == ResourceRow.id
            ).where(ResourceProjectRow.project_id == project_id)

        if category:
            statement = statement.where(ResourceRow.category == category.strip())

        if resource_type:
            statement = statement.where(ResourceRow.type == _require_type(resource_type))

        text = (query or "").strip()
        if text:
            pattern = f"%{text}%"
            statement = statement.where(
                ResourceRow.title.ilike(pattern) | ResourceRow.source_name.ilike(pattern)
            )

        statement = statement.order_by(ResourceRow.updated_at.desc(), ResourceRow.id.desc())
        rows = list((await self._session.scalars(statement)).all())
        links = await self._project_ids_for([row.id for row in rows])
        return [self._to_resource(row, links.get(row.id, ())) for row in rows]

    async def get(self, user_id: str, resource_id: str) -> Resource:
        """取单个资源；不存在或不属于当前用户时抛 `ResourceNotFound`。"""
        row = await self._find_row(user_id, resource_id)
        links = await self._project_ids_for([row.id])
        return self._to_resource(row, links.get(row.id, ()))

    async def create(self, user_id: str, draft: ResourceDraft) -> Resource:
        """创建资源并建立项目关联（可为空）。公开入口自行提交。"""
        return await self._create(user_id, draft)

    async def create_without_commit(self, user_id: str, draft: ResourceDraft) -> Resource:
        """在调用方事务中创建资源；调用方负责 commit/rollback，本方法只 flush。"""
        return await self._create_without_commit(user_id, draft)

    async def import_file(
        self,
        user_id: str,
        *,
        filename: str,
        content: bytes,
        project_id: str | None = None,
    ) -> Resource:
        """导入文件并提交。公开入口保持原有事务边界。"""
        resource = await self.import_file_without_commit(
            user_id, filename=filename, content=content, project_id=project_id
        )
        await self._session.commit()
        return resource

    async def import_file_without_commit(
        self,
        user_id: str,
        *,
        filename: str,
        content: bytes,
        project_id: str | None = None,
    ) -> Resource:
        """导入候选文件字节但不提交；调用方拥有事务，本方法只 flush。"""
        name = _require_text(filename, "文件名", 255)
        if any(char in "/\\" or unicode_category(char) in {"Cc", "Cs"} for char in name):
            raise InvalidInput("文件名包含不支持的字符")
        stem, _, suffix = name.rpartition(".")
        suffix = suffix.lower()
        if not stem.strip() or suffix not in {"pdf", "txt", "md"}:
            raise InvalidInput("请选择 PDF、TXT 或 Markdown 文件")
        if not content:
            raise InvalidInput("文件为空，请选择包含内容的文件")
        if len(content) > MAX_RESOURCE_FILE_BYTES:
            raise InvalidInput("文件不能超过 10 MB")
        if suffix == "pdf":
            if not content.startswith(b"%PDF-"):
                raise InvalidInput("文件内容不是 PDF")
        else:
            try:
                text = content.decode("utf-8-sig")
            except UnicodeDecodeError as error:
                raise InvalidInput("文本文件需要使用 UTF-8 编码") from error
            if "\0" in text:
                raise InvalidInput("文件内容不是普通文本")

        draft = ResourceDraft(
            title=stem.strip()[:TITLE_MAX_LENGTH],
            type="document" if suffix == "pdf" else "note",
            source_name=name,
            project_ids=(project_id,) if project_id is not None else (),
        )
        return await self._create_without_commit(
            user_id,
            draft,
            file=ResourceFileRow(name=name, size_bytes=len(content), content=content),
        )

    async def get_file(self, user_id: str, resource_id: str) -> ResourceFile:
        file = await self._session.scalar(
            select(ResourceFileRow)
            .options(undefer(ResourceFileRow.content))
            .join(ResourceRow, ResourceRow.id == ResourceFileRow.resource_id)
            .where(ResourceFileRow.resource_id == resource_id, ResourceRow.user_id == user_id)
        )
        if file is None:
            raise ResourceNotFound("原文件不存在")
        return ResourceFile(file.name, file.content)

    async def _create(
        self,
        user_id: str,
        draft: ResourceDraft,
        *,
        file: ResourceFileRow | None = None,
    ) -> Resource:
        """公开创建路径：内部只 flush，随后由这里提交一次。"""
        resource = await self._create_without_commit(user_id, draft, file=file)
        await self._session.commit()
        return resource

    async def _create_without_commit(
        self,
        user_id: str,
        draft: ResourceDraft,
        *,
        file: ResourceFileRow | None = None,
    ) -> Resource:
        """创建资源、文件、项目关联和活动，但不提交。

        调用方必须使用同一个 Session 并在成功时 commit、失败时 rollback。
        与 commit 的区别：flush 只把 SQL 发给数据库，事务仍未结束。
        """
        title = _require_text(draft.title, "资源名称", TITLE_MAX_LENGTH)
        project_ids = _unique(draft.project_ids)
        await self._lock_projects(user_id, project_ids)
        await self._assert_projects_owned(user_id, project_ids)

        now = utc_now()
        row = ResourceRow(
            user_id=user_id,
            title=title,
            type=_require_type(draft.type),
            category=_optional_text(draft.category, "分类", CATEGORY_MAX_LENGTH) or "",
            source_name=_optional_text(draft.source_name, "来源名称", SOURCE_NAME_MAX_LENGTH) or "",
            source_url=_optional_text(draft.source_url, "来源链接", 2_000),
            source_chapter=_optional_text(draft.source_chapter, "章节", SOURCE_CHAPTER_MAX_LENGTH),
            source_page=_require_page(draft.source_page),
            model_summary=_optional_text(draft.model_summary, "摘要", MODEL_SUMMARY_MAX_LENGTH)
            or "",
            source_excerpt=_optional_text(
                draft.source_excerpt, "原文摘录", SOURCE_EXCERPT_MAX_LENGTH
            ),
            summary_basis=_require_summary_basis(draft.summary_basis),
            keywords=list(_normalize_keywords(draft.keywords)),
            created_at=now,
            updated_at=now,
            file=file,
            snapshot=None,
        )
        self._session.add(row)
        await self._session.flush()
        await self._replace_projects(row.id, project_ids)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="resource",
            title=f"添加了资源「{row.title}」",
            detail=f"类型：{row.type}" + (f" · 来源：{row.source_name}" if row.source_name else ""),
            project_id=project_ids[0] if project_ids else None,
            related_id=row.id,
        )
        return self._to_resource(row, project_ids)

    async def update(self, user_id: str, resource_id: str, patch: ResourcePatch) -> Resource:
        """Update a resource; link changes use the resource-row lock protocol."""
        for attempt in range(_LINK_RETRIES):
            try:
                return await self._update_once(user_id, resource_id, patch)
            except (_LinkRetry, OperationalError) as error:
                await self._session.rollback()
                if isinstance(error, OperationalError) and "locked" not in str(error).lower():
                    raise
                if attempt == _LINK_RETRIES - 1:
                    raise ApiError(
                        "资料关联正在变化，请重试。",
                        code="resource_links_busy",
                        status_code=409,
                    ) from None
                await asyncio.sleep(0.02 * (attempt + 1))
        raise AssertionError("unreachable")

    async def _update_once(self, user_id: str, resource_id: str, patch: ResourcePatch) -> Resource:
        """更新资源。

        `project_ids` 提供时**全量替换**关联；为 `None` 时保持原样。
        """
        row = (
            await self._lock_resource_row(user_id, resource_id)
            if patch.project_ids is not None
            else await self._find_row(user_id, resource_id)
        )
        current_links = tuple(sorted((await self._project_ids_for([row.id])).get(row.id, ())))
        before = (
            row.title,
            row.type,
            row.category,
            row.source_name,
            row.source_url,
            row.source_chapter,
            row.source_page,
            row.model_summary,
            row.source_excerpt,
            row.summary_basis,
            tuple(str(value) for value in (row.keywords or ())),
            current_links,
        )

        if patch.title is not None:
            row.title = _require_text(patch.title, "资源名称", TITLE_MAX_LENGTH)
        if patch.type is not None:
            row.type = _require_type(patch.type)
        if patch.category is not None:
            row.category = _optional_text(patch.category, "分类", CATEGORY_MAX_LENGTH) or ""
        if patch.source_name is not None:
            row.source_name = (
                _optional_text(patch.source_name, "来源名称", SOURCE_NAME_MAX_LENGTH) or ""
            )
        if patch.source_url is not None:
            row.source_url = _optional_text(patch.source_url, "来源链接", 2_000)
        if patch.source_chapter is not None:
            row.source_chapter = _optional_text(
                patch.source_chapter, "章节", SOURCE_CHAPTER_MAX_LENGTH
            )
        if patch.source_page is not None:
            row.source_page = _require_page(patch.source_page)
        if patch.model_summary is not None:
            row.model_summary = (
                _optional_text(patch.model_summary, "摘要", MODEL_SUMMARY_MAX_LENGTH) or ""
            )
        if patch.source_excerpt is not None:
            row.source_excerpt = _optional_text(
                patch.source_excerpt, "原文摘录", SOURCE_EXCERPT_MAX_LENGTH
            )
        if patch.summary_basis is not None:
            row.summary_basis = _require_summary_basis(patch.summary_basis)
        if patch.keywords is not None:
            row.keywords = list(_normalize_keywords(patch.keywords))

        if patch.project_ids is not None:
            project_ids = _unique(patch.project_ids)
            await self._lock_link_set(user_id, row.id, current_links, desired=project_ids)
            await self._assert_projects_owned(user_id, project_ids)
            await self._replace_projects(row.id, project_ids)

        row.updated_at = next_updated_at(row.updated_at)
        links = await self._project_ids_for([row.id])
        after = (
            row.title,
            row.type,
            row.category,
            row.source_name,
            row.source_url,
            row.source_chapter,
            row.source_page,
            row.model_summary,
            row.source_excerpt,
            row.summary_basis,
            tuple(str(value) for value in (row.keywords or ())),
            tuple(sorted(links.get(row.id, ()))),
        )
        if before != after:
            # 无变化的 PATCH 不写入活动：活动流记录的是"发生了什么"。
            await record_activity(
                self._session,
                user_id=user_id,
                kind="resource",
                title=f"更新了资源「{row.title}」",
                detail="资源信息或项目关联已更新",
                project_id=links.get(row.id, (None,))[0] if links.get(row.id) else None,
                related_id=row.id,
            )
        await self._session.commit()
        return self._to_resource(row, links.get(row.id, ()))

    async def delete(self, user_id: str, resource_id: str) -> None:
        """Hard-delete a resource; link changes use the resource-row lock protocol."""
        for attempt in range(_LINK_RETRIES):
            try:
                await self._delete_once(user_id, resource_id)
                return
            except (_LinkRetry, OperationalError) as error:
                await self._session.rollback()
                if isinstance(error, OperationalError) and "locked" not in str(error).lower():
                    raise
                if attempt == _LINK_RETRIES - 1:
                    raise ApiError(
                        "资料关联正在变化，请重试。",
                        code="resource_links_busy",
                        status_code=409,
                    ) from None
                await asyncio.sleep(0.02 * (attempt + 1))
        raise AssertionError("unreachable")

    async def _delete_once(self, user_id: str, resource_id: str) -> None:
        """Delete with the row lock held; link additions cannot interleave."""
        row = await self._lock_resource_row(user_id, resource_id)
        links = tuple(sorted((await self._project_ids_for([row.id])).get(row.id, ())))
        await self._lock_link_set(user_id, row.id, links)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="resource",
            title=f"删除了资源「{row.title}」",
            detail="资源已从资源库删除，项目关联同时解除",
            project_id=links[0] if links else None,
            related_id=row.id,
        )
        await self._session.execute(
            delete(ResourceProjectRow).where(ResourceProjectRow.resource_id == row.id)
        )
        # 知识节点引用这份资料的关系也要断开；节点本身不动。
        await delete_node_links_for_resource(self._session, row.id)
        await self._session.delete(row)
        await self._session.commit()

    # ------------------------------------------------------------------ 内部

    async def _lock_resource_row(self, user_id: str, resource_id: str) -> ResourceRow:
        """Take a write lock on the resource row on SQLite and PostgreSQL.

        A no-op UPDATE is used instead of ``FOR UPDATE`` so both dialects take
        the same path: PostgreSQL locks the row, SQLite takes the write
        transaction lock. All link additions/deletions for one resource must
        pass through this lock, including when it currently has no links.
        """
        result = await self._session.execute(
            update(ResourceRow)
            .where(ResourceRow.id == resource_id, ResourceRow.user_id == user_id)
            .values(updated_at=ResourceRow.updated_at)
        )
        if int(getattr(result, "rowcount", 0) or 0) != 1:
            raise ResourceNotFound("资源不存在")
        return await self._find_row(user_id, resource_id)

    async def _lock_link_set(
        self,
        user_id: str,
        resource_id: str,
        current: Sequence[str],
        *,
        desired: Sequence[str] = (),
    ) -> None:
        """Lock current + desired projects in one sorted acquisition.

        New links cannot appear after the resource row lock was taken. A link
        that survives while its project row is gone means the caller raced a
        project deletion before it committed; the whole transaction is retried.
        """
        union = set(current) | set(desired)
        if union:
            try:
                await self._lock_projects(user_id, tuple(sorted(union)))
            except ResourceNotFound:
                # A current link may belong to a project deleted concurrently;
                # that is retryable. A desired project that does not exist is a
                # real 404. Existence is about the project row, not about
                # whether the resource is already linked to it.
                if not await self._projects_exist(user_id, tuple(sorted(set(desired)))):
                    raise ResourceNotFound("项目不存在") from None
                raise _LinkRetry from None
        remaining = set((await self._project_ids_for([resource_id])).get(resource_id, ()))
        if remaining - union:
            raise _LinkRetry

    async def _projects_exist(self, user_id: str, project_ids: Sequence[str]) -> bool:
        if not project_ids:
            return True
        found = await self._session.scalars(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id.in_(project_ids),
                LearningProjectRow.user_id == user_id,
            )
        )
        return set(found) == set(project_ids)

    async def _find_row(self, user_id: str, resource_id: str) -> ResourceRow:
        result = await self._session.execute(
            select(ResourceRow)
            .options(selectinload(ResourceRow.file), selectinload(ResourceRow.snapshot))
            .where(ResourceRow.id == resource_id, ResourceRow.user_id == user_id)
        )
        row = result.scalar_one_or_none()
        if row is None:
            raise ResourceNotFound("资源不存在")
        return row

    async def _lock_projects(self, user_id: str, project_ids: Sequence[str]) -> None:
        """以稳定顺序锁定项目，和项目删除/路径应用共享 project → resource 锁序。"""
        for project_id in sorted(set(project_ids)):
            found = await self._session.scalar(
                select(LearningProjectRow.id)
                .where(
                    LearningProjectRow.id == project_id,
                    LearningProjectRow.user_id == user_id,
                )
                .with_for_update()
            )
            if found is None:
                raise ResourceNotFound("学习项目不存在")

    async def _assert_projects_owned(self, user_id: str, project_ids: Sequence[str]) -> None:
        """关联的项目必须全部属于当前用户，否则整体拒绝（404，不泄露项目是否存在）。"""
        if not project_ids:
            return
        found = await self._session.scalars(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id.in_(project_ids),
                LearningProjectRow.user_id == user_id,
            )
        )
        if set(found) != set(project_ids):
            raise ResourceNotFound("项目不存在")

    async def _replace_projects(self, resource_id: str, project_ids: Sequence[str]) -> None:
        await self._session.execute(
            delete(ResourceProjectRow).where(ResourceProjectRow.resource_id == resource_id)
        )
        for project_id in project_ids:
            self._session.add(ResourceProjectRow(resource_id=resource_id, project_id=project_id))
        await self._session.flush()

    async def _project_ids_for(self, resource_ids: Sequence[str]) -> dict[str, tuple[str, ...]]:
        if not resource_ids:
            return {}
        rows = await self._session.execute(
            select(ResourceProjectRow.resource_id, ResourceProjectRow.project_id).where(
                ResourceProjectRow.resource_id.in_(resource_ids)
            )
        )
        grouped: dict[str, list[str]] = defaultdict(list)
        for resource_id, project_id in rows.all():
            grouped[resource_id].append(project_id)
        return {resource_id: tuple(values) for resource_id, values in grouped.items()}

    @staticmethod
    def _to_resource(row: ResourceRow, project_ids: Sequence[str]) -> Resource:
        keywords = row.keywords if isinstance(row.keywords, list) else []
        snapshot = row.snapshot
        snapshot_info: ResourceWebSnapshotInfo | None = None
        if snapshot is not None:
            coverage = snapshot.coverage if isinstance(snapshot.coverage, dict) else {}
            text_chars = coverage.get("textChars")
            truncation_reason = coverage.get("truncationReason")
            snapshot_info = ResourceWebSnapshotInfo(
                requested_url=snapshot.requested_url,
                resolved_url=snapshot.resolved_url,
                fetched_at=snapshot.fetched_at,
                content_type=snapshot.content_type,
                charset=snapshot.charset,
                extractor_version=snapshot.extractor_version,
                text_chars=text_chars if isinstance(text_chars, int) else 0,
                text_bytes=snapshot.text_bytes,
                truncated=bool(coverage.get("truncated")),
                truncation_reason=(
                    truncation_reason if isinstance(truncation_reason, str) else None
                ),
            )
        return Resource(
            id=row.id,
            user_id=row.user_id,
            title=row.title,
            type=row.type,
            category=row.category,
            source_name=row.source_name,
            source_url=row.source_url,
            source_chapter=row.source_chapter,
            source_page=row.source_page,
            model_summary=row.model_summary,
            source_excerpt=row.source_excerpt,
            summary_basis=row.summary_basis,
            keywords=tuple(str(value) for value in keywords),
            project_ids=tuple(project_ids),
            created_at=row.created_at,
            updated_at=row.updated_at,
            file=ResourceFileInfo(row.file.name, row.file.size_bytes) if row.file else None,
            web_snapshot=snapshot_info,
        )
