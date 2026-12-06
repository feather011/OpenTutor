"""学习知识结构的业务规则。

对应 openspec/changes/knowledge-domain 的 design.md D1–D5：

* 章节必须归属一个属于当前账号的学习项目；节点经章节确定归属；
* 删除章节连带删除其节点；删除节点清理资源关联与前置引用，**资源本身保留**；
* 关联资源必须属于当前账号，且已经挂在节点所在的项目下；
* 前置节点必须属于同一个学习项目，且不能是节点自己；
* 所有读写都以 `user_id`（章节）为条件，跨账号一律 404。

路由层只做 HTTP 形状，业务规则都在这里。
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput, ResourceNotFound
from app.core.time import next_updated_at, utc_now
from app.domain.activities import record_activity
from app.domain.assessments import delete_assessment_links_for_nodes
from app.domain.evidence import Mastery, mastery_by_node
from app.domain.question_bank import delete_question_bank_links_for_nodes
from app.models.knowledge import (
    KnowledgeChapterRow,
    KnowledgeNodePrerequisiteRow,
    KnowledgeNodeResourceRow,
    KnowledgeNodeRow,
)
from app.models.learning_project import LearningProjectRow
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow

__all__ = [
    "Chapter",
    "ChapterDraft",
    "ChapterPatch",
    "KnowledgeNode",
    "KnowledgeNodeDraft",
    "KnowledgeNodePatch",
    "KnowledgeService",
    "delete_knowledge_for_project",
    "delete_node_links_for_resource",
]

TITLE_MAX_LENGTH = 200
TEXT_MAX_LENGTH = 20_000
POSITION_MAX = 1_000_000


@dataclass(frozen=True)
class Chapter:
    """一个知识章节及其派生的节点 id。"""

    id: str
    user_id: str
    project_id: str
    title: str
    description: str
    position: int
    node_ids: tuple[str, ...]
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class ChapterDraft:
    """创建章节的输入。`position` 省略时排在最后。"""

    project_id: str
    title: str
    description: str = ""
    position: int | None = None


@dataclass(frozen=True)
class ChapterPatch:
    """更新章节的输入。`None` 表示不修改；`project_id` 不可修改。"""

    title: str | None = None
    description: str | None = None
    position: int | None = None


@dataclass(frozen=True)
class KnowledgeNode:
    """一个知识节点及其两类关系。"""

    id: str
    chapter_id: str
    project_id: str
    title: str
    objective: str
    position: int
    prerequisite_ids: tuple[str, ...]
    resource_ids: tuple[str, ...]
    created_at: datetime
    updated_at: datetime
    #: 由已完成评估推导的掌握度；没有证据时为 `None`（界面显示「未评估」）。
    mastery: Mastery | None = None


@dataclass(frozen=True)
class KnowledgeNodeDraft:
    """创建节点的输入。`position` 省略时排在章节末尾。"""

    chapter_id: str
    title: str
    objective: str = ""
    position: int | None = None
    prerequisite_ids: tuple[str, ...] = ()
    resource_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class KnowledgeNodePatch:
    """更新节点的输入。

    `prerequisite_ids` / `resource_ids` 提供即**全量替换**，不提供表示保持原样；
    `chapter_id` 只允许在同一项目内移动。
    """

    title: str | None = None
    objective: str | None = None
    position: int | None = None
    chapter_id: str | None = None
    prerequisite_ids: tuple[str, ...] | None = None
    resource_ids: tuple[str, ...] | None = None


def _require_title(value: str, field_name: str) -> str:
    text = value.strip()
    if not text:
        raise InvalidInput(f"{field_name}不能为空")
    if len(text) > TITLE_MAX_LENGTH:
        raise InvalidInput(f"{field_name}不能超过 {TITLE_MAX_LENGTH} 个字符")
    return text


def _optional_text(value: str, field_name: str) -> str:
    text = value.strip()
    if len(text) > TEXT_MAX_LENGTH:
        raise InvalidInput(f"{field_name}不能超过 {TEXT_MAX_LENGTH} 个字符")
    return text


def _require_position(value: int) -> int:
    if value < 0:
        raise InvalidInput("排序位置不能是负数")
    if value > POSITION_MAX:
        raise InvalidInput(f"排序位置不能超过 {POSITION_MAX}")
    return value


def _unique(values: Sequence[str]) -> tuple[str, ...]:
    seen: list[str] = []
    for value in values:
        if value and value not in seen:
            seen.append(value)
    return tuple(seen)


class KnowledgeService:
    """章节与知识节点的 CRUD。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ------------------------------------------------------------------ 章节

    async def list_chapters(self, user_id: str, *, project_id: str | None = None) -> list[Chapter]:
        """列出当前账号的章节；可按项目过滤。"""
        statement = select(KnowledgeChapterRow).where(KnowledgeChapterRow.user_id == user_id)
        if project_id:
            statement = statement.where(KnowledgeChapterRow.project_id == project_id)
        # 排序规则：position → id。与 Mock 和前端「上移 / 下移」的排序完全一致，
        # 这样同一份数据在任何一侧都不会因为兜底顺序不同而换位。
        statement = statement.order_by(KnowledgeChapterRow.position, KnowledgeChapterRow.id)
        rows = list((await self._session.scalars(statement)).all())
        node_ids = await self._node_ids_by_chapter([row.id for row in rows])
        return [self._to_chapter(row, node_ids.get(row.id, ())) for row in rows]

    async def get_chapter(self, user_id: str, chapter_id: str) -> Chapter:
        """取单个章节；不存在或不属于当前账号时抛 `ResourceNotFound`。"""
        row = await self._find_chapter(user_id, chapter_id)
        node_ids = await self._node_ids_by_chapter([row.id])
        return self._to_chapter(row, node_ids.get(row.id, ()))

    async def create_chapter(self, user_id: str, draft: ChapterDraft) -> Chapter:
        """创建章节，并在公开入口提交一次。"""
        chapter = await self.create_chapter_without_commit(user_id, draft)
        await self._session.commit()
        return chapter

    async def create_chapter_without_commit(self, user_id: str, draft: ChapterDraft) -> Chapter:
        """创建章节但不提交；调用方拥有事务，本方法需要 ID 时会 flush。"""
        title = _require_title(draft.title, "章节名称")
        description = _optional_text(draft.description, "章节说明")
        await self._assert_project_owned(user_id, draft.project_id)

        position = draft.position
        if position is None:
            position = await self._next_chapter_position(draft.project_id)
        else:
            position = _require_position(position)

        now = utc_now()
        row = KnowledgeChapterRow(
            user_id=user_id,
            project_id=draft.project_id,
            title=title,
            description=description,
            position=position,
            created_at=now,
            updated_at=now,
        )
        self._session.add(row)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="knowledge",
            title=f"创建了章节「{row.title}」",
            detail="新的知识章节已创建",
            project_id=row.project_id,
            related_id=row.id,
        )
        await self._session.flush()
        return self._to_chapter(row, ())

    async def update_chapter(self, user_id: str, chapter_id: str, patch: ChapterPatch) -> Chapter:
        """更新章节。章节不能在项目之间搬家。"""
        row = await self._find_chapter(user_id, chapter_id)
        # 排序（上移 / 下移）不算内容编辑：交换位置会产生两条无意义的
        # "更新了章节"，因此 position 不参与变化判断。
        before = (row.title, row.description)

        if patch.title is not None:
            row.title = _require_title(patch.title, "章节名称")
        if patch.description is not None:
            row.description = _optional_text(patch.description, "章节说明")
        if patch.position is not None:
            row.position = _require_position(patch.position)

        row.updated_at = next_updated_at(row.updated_at)
        if (row.title, row.description) != before:
            await record_activity(
                self._session,
                user_id=user_id,
                kind="knowledge",
                title=f"更新了章节「{row.title}」",
                detail="章节信息已更新",
                project_id=row.project_id,
                related_id=row.id,
            )
        await self._session.commit()

        node_ids = await self._node_ids_by_chapter([row.id])
        return self._to_chapter(row, node_ids.get(row.id, ()))

    async def delete_chapter(self, user_id: str, chapter_id: str) -> None:
        """删除章节及其节点；节点上的资源关联与前置引用一并清理。"""
        row = await self._find_chapter(user_id, chapter_id)
        await self._lock_project(user_id, row.project_id)
        node_ids = list(
            (
                await self._session.scalars(
                    select(KnowledgeNodeRow.id).where(KnowledgeNodeRow.chapter_id == row.id)
                )
            ).all()
        )
        await _delete_node_links(self._session, node_ids)
        await delete_assessment_links_for_nodes(self._session, node_ids)
        # 题库题目保留，仅解除与这些知识点的关联。
        await delete_question_bank_links_for_nodes(self._session, node_ids)
        # 前置关系可以跨章节（同一项目内），因此还要清掉**指向**这些节点的引用，
        # 否则删章节后会留下一条指向不存在节点的 prerequisiteId。
        if node_ids:
            await self._session.execute(
                delete(KnowledgeNodePrerequisiteRow).where(
                    KnowledgeNodePrerequisiteRow.prerequisite_id.in_(node_ids)
                )
            )
        await self._session.execute(
            delete(KnowledgeNodeRow).where(KnowledgeNodeRow.chapter_id == row.id)
        )
        await record_activity(
            self._session,
            user_id=user_id,
            kind="knowledge",
            title=f"删除了章节「{row.title}」",
            detail=f"章节连同 {len(node_ids)} 个知识点一并删除；学习资源本身保留",
            project_id=row.project_id,
            related_id=row.id,
        )
        await self._session.delete(row)
        await self._session.commit()

    # ------------------------------------------------------------------ 节点

    async def list_nodes(
        self,
        user_id: str,
        *,
        project_id: str | None = None,
        chapter_id: str | None = None,
        resource_id: str | None = None,
    ) -> list[KnowledgeNode]:
        """列出当前账号的节点；支持按项目、章节、资源过滤。"""
        statement = (
            select(KnowledgeNodeRow, KnowledgeChapterRow.project_id)
            .join(KnowledgeChapterRow, KnowledgeChapterRow.id == KnowledgeNodeRow.chapter_id)
            .where(KnowledgeChapterRow.user_id == user_id)
        )
        if project_id:
            statement = statement.where(KnowledgeChapterRow.project_id == project_id)
        if chapter_id:
            statement = statement.where(KnowledgeNodeRow.chapter_id == chapter_id)
        if resource_id:
            # 用子查询而不是二次 join：隐式 join 会从上一次 join 的实体接上，
            # 把条件挂到章节上而不是节点上，结果变成空集。
            linked_node_ids = select(KnowledgeNodeResourceRow.node_id).where(
                KnowledgeNodeResourceRow.resource_id == resource_id
            )
            statement = statement.where(KnowledgeNodeRow.id.in_(linked_node_ids))

        statement = statement.order_by(KnowledgeNodeRow.position, KnowledgeNodeRow.id)
        rows = (await self._session.execute(statement)).all()
        return await self._with_relations(rows)

    async def get_node(self, user_id: str, node_id: str) -> KnowledgeNode:
        """取单个节点（含两类关系）。"""
        row, project_id = await self._find_node(user_id, node_id)
        return await self._to_node(row, project_id)

    async def create_node(self, user_id: str, draft: KnowledgeNodeDraft) -> KnowledgeNode:
        """创建节点并提交；公开入口保持原事务边界。"""
        node = await self.create_node_without_commit(user_id, draft)
        await self._session.commit()
        return node

    async def create_node_without_commit(
        self, user_id: str, draft: KnowledgeNodeDraft
    ) -> KnowledgeNode:
        """创建节点、资源关系、先修关系和活动，但不提交。

        调用方必须使用同一个 Session 提交或回滚；内部 flush 只让依赖关系拿到 ID。
        """
        title = _require_title(draft.title, "知识点名称")
        objective = _optional_text(draft.objective, "学习目标")
        chapter = await self._find_chapter(user_id, draft.chapter_id)

        resource_ids = _unique(draft.resource_ids)
        await self._assert_resources_linkable(user_id, chapter.project_id, resource_ids)
        prerequisite_ids = _unique(draft.prerequisite_ids)
        await self._assert_prerequisites_valid(
            user_id, chapter.project_id, prerequisite_ids, node_id=None
        )

        position = draft.position
        if position is None:
            position = await self._next_node_position(chapter.id)
        else:
            position = _require_position(position)

        now = utc_now()
        row = KnowledgeNodeRow(
            chapter_id=chapter.id,
            title=title,
            objective=objective,
            position=position,
            created_at=now,
            updated_at=now,
        )
        self._session.add(row)
        await self._session.flush()
        await self._replace_resources(row.id, resource_ids)
        await self._replace_prerequisites(row.id, prerequisite_ids)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="knowledge",
            title=f"创建了知识点「{row.title}」",
            detail=f"归属章节「{chapter.title}」",
            project_id=chapter.project_id,
            related_id=row.id,
        )
        return await self._to_node(row, chapter.project_id)

    async def update_node(
        self, user_id: str, node_id: str, patch: KnowledgeNodePatch
    ) -> KnowledgeNode:
        """更新节点。

        `chapter_id` 只允许在同一项目内移动；两类关系提供即全量替换。
        """
        row, project_id = await self._find_node(user_id, node_id)
        before_resources = (await self._resource_ids_for([row.id])).get(row.id, ())
        before_prerequisites = (await self._prerequisite_ids_for([row.id])).get(row.id, ())
        before = (
            row.title,
            row.objective,
            row.chapter_id,
            before_resources,
            before_prerequisites,
        )

        target_project = project_id
        if patch.chapter_id is not None and patch.chapter_id != row.chapter_id:
            target_chapter = await self._find_chapter(user_id, patch.chapter_id)
            if target_chapter.project_id != project_id:
                raise InvalidInput("知识点不能移动到其它学习项目")
            row.chapter_id = target_chapter.id
            target_project = target_chapter.project_id

        if patch.resource_ids is not None:
            resource_ids = _unique(patch.resource_ids)
            await self._assert_resources_linkable(user_id, target_project, resource_ids)
            await self._replace_resources(row.id, resource_ids)
        if patch.prerequisite_ids is not None:
            prerequisite_ids = _unique(patch.prerequisite_ids)
            await self._assert_prerequisites_valid(
                user_id, target_project, prerequisite_ids, node_id=row.id
            )
            await self._replace_prerequisites(row.id, prerequisite_ids)

        if patch.title is not None:
            row.title = _require_title(patch.title, "知识点名称")
        if patch.objective is not None:
            row.objective = _optional_text(patch.objective, "学习目标")
        if patch.position is not None:
            row.position = _require_position(patch.position)

        row.updated_at = next_updated_at(row.updated_at)
        after = (
            row.title,
            row.objective,
            row.chapter_id,
            (await self._resource_ids_for([row.id])).get(row.id, ()),
            (await self._prerequisite_ids_for([row.id])).get(row.id, ()),
        )
        if before != after:
            # 无变化的 PATCH 不写入活动。
            await record_activity(
                self._session,
                user_id=user_id,
                kind="knowledge",
                title=f"更新了知识点「{row.title}」",
                detail="知识点信息或关联资源已更新",
                project_id=target_project,
                related_id=row.id,
            )
        await self._session.commit()
        return await self._to_node(row, target_project)

    async def delete_node(self, user_id: str, node_id: str) -> None:
        """删除节点；清理它的资源关联与所有指向它的前置引用。"""
        row, node_project_id = await self._find_node(user_id, node_id)
        await self._lock_project(user_id, node_project_id)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="knowledge",
            title=f"删除了知识点「{row.title}」",
            detail="知识点与其关联、前置关系一并解除；学习资源本身保留",
            project_id=node_project_id,
            related_id=row.id,
        )
        await _delete_node_links(self._session, [row.id])
        # 评估保留，只断开它与这个知识点的关联。
        await delete_assessment_links_for_nodes(self._session, [row.id])
        await delete_question_bank_links_for_nodes(self._session, [row.id])
        await self._session.execute(
            delete(KnowledgeNodePrerequisiteRow).where(
                KnowledgeNodePrerequisiteRow.prerequisite_id == row.id
            )
        )
        await self._session.delete(row)
        await self._session.commit()

    # ------------------------------------------------------------------ 内部

    async def _lock_project(self, user_id: str, project_id: str) -> None:
        """与题库的节点关联/导入互斥（PostgreSQL 行锁；SQLite 单写事务）。"""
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

    async def _find_chapter(self, user_id: str, chapter_id: str) -> KnowledgeChapterRow:
        result = await self._session.execute(
            select(KnowledgeChapterRow).where(
                KnowledgeChapterRow.id == chapter_id,
                KnowledgeChapterRow.user_id == user_id,
            )
        )
        row = result.scalar_one_or_none()
        if row is None:
            raise ResourceNotFound("知识章节不存在")
        return row

    async def _find_node(self, user_id: str, node_id: str) -> tuple[KnowledgeNodeRow, str]:
        """取节点行与它所属章节的项目 id；跨账号按"不存在"处理。"""
        result = await self._session.execute(
            select(KnowledgeNodeRow, KnowledgeChapterRow.project_id)
            .join(KnowledgeChapterRow, KnowledgeChapterRow.id == KnowledgeNodeRow.chapter_id)
            .where(KnowledgeNodeRow.id == node_id, KnowledgeChapterRow.user_id == user_id)
        )
        row = result.first()
        if row is None:
            raise ResourceNotFound("知识点不存在")
        return row[0], row[1]

    async def _assert_project_owned(self, user_id: str, project_id: str) -> None:
        found = await self._session.scalar(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
        )
        if found is None:
            raise ResourceNotFound("学习项目不存在")

    async def _assert_resources_linkable(
        self, user_id: str, project_id: str, resource_ids: Sequence[str]
    ) -> None:
        """资源必须属于当前账号，且已经挂在节点所在的项目下。"""
        if not resource_ids:
            return
        owned = set(
            (
                await self._session.scalars(
                    select(ResourceRow.id).where(
                        ResourceRow.id.in_(resource_ids),
                        ResourceRow.user_id == user_id,
                    )
                )
            ).all()
        )
        # 不存在与属于别人对调用方是同一件事：404，不泄露存在性。
        if owned != set(resource_ids):
            raise ResourceNotFound("资源不存在")

        linked = set(
            (
                await self._session.scalars(
                    select(ResourceProjectRow.resource_id).where(
                        ResourceProjectRow.resource_id.in_(resource_ids),
                        ResourceProjectRow.project_id == project_id,
                    )
                )
            ).all()
        )
        if linked != set(resource_ids):
            raise InvalidInput("资源不属于该学习项目")

    async def _assert_prerequisites_valid(
        self,
        user_id: str,
        project_id: str,
        prerequisite_ids: Sequence[str],
        *,
        node_id: str | None,
    ) -> None:
        """前置节点必须属于同一项目，且不能是节点自己。"""
        if not prerequisite_ids:
            return
        if node_id is not None and node_id in prerequisite_ids:
            raise InvalidInput("知识点不能以自己作为前置知识点")

        rows = (
            await self._session.execute(
                select(KnowledgeNodeRow.id, KnowledgeChapterRow.project_id)
                .join(KnowledgeChapterRow, KnowledgeChapterRow.id == KnowledgeNodeRow.chapter_id)
                .where(
                    KnowledgeNodeRow.id.in_(prerequisite_ids),
                    KnowledgeChapterRow.user_id == user_id,
                )
            )
        ).all()
        found = {node for node, _ in rows}
        if found != set(prerequisite_ids):
            raise ResourceNotFound("前置知识点不存在")
        if any(project != project_id for _, project in rows):
            raise InvalidInput("前置知识点必须属于同一个学习项目")

    async def _next_chapter_position(self, project_id: str) -> int:
        current = await self._session.scalar(
            select(func.max(KnowledgeChapterRow.position)).where(
                KnowledgeChapterRow.project_id == project_id
            )
        )
        return 0 if current is None else int(current) + 1

    async def _next_node_position(self, chapter_id: str) -> int:
        current = await self._session.scalar(
            select(func.max(KnowledgeNodeRow.position)).where(
                KnowledgeNodeRow.chapter_id == chapter_id
            )
        )
        return 0 if current is None else int(current) + 1

    async def _replace_resources(self, node_id: str, resource_ids: Sequence[str]) -> None:
        await self._session.execute(
            delete(KnowledgeNodeResourceRow).where(KnowledgeNodeResourceRow.node_id == node_id)
        )
        for resource_id in resource_ids:
            self._session.add(KnowledgeNodeResourceRow(node_id=node_id, resource_id=resource_id))
        await self._session.flush()

    async def _replace_prerequisites(self, node_id: str, prerequisite_ids: Sequence[str]) -> None:
        await self._session.execute(
            delete(KnowledgeNodePrerequisiteRow).where(
                KnowledgeNodePrerequisiteRow.node_id == node_id
            )
        )
        for prerequisite_id in prerequisite_ids:
            self._session.add(
                KnowledgeNodePrerequisiteRow(node_id=node_id, prerequisite_id=prerequisite_id)
            )
        await self._session.flush()

    async def _node_ids_by_chapter(self, chapter_ids: Sequence[str]) -> dict[str, tuple[str, ...]]:
        if not chapter_ids:
            return {}
        rows = (
            await self._session.execute(
                select(KnowledgeNodeRow.chapter_id, KnowledgeNodeRow.id)
                .where(KnowledgeNodeRow.chapter_id.in_(chapter_ids))
                .order_by(KnowledgeNodeRow.position, KnowledgeNodeRow.id)
            )
        ).all()
        grouped: dict[str, list[str]] = defaultdict(list)
        for chapter_id, node_id in rows:
            grouped[chapter_id].append(node_id)
        return {chapter_id: tuple(values) for chapter_id, values in grouped.items()}

    async def _with_relations(
        self, rows: Sequence[tuple[KnowledgeNodeRow, str]]
    ) -> list[KnowledgeNode]:
        node_ids = [row.id for row, _ in rows]
        resources = await self._resource_ids_for(node_ids)
        prerequisites = await self._prerequisite_ids_for(node_ids)
        mastery = await mastery_by_node(self._session, node_ids)
        return [
            self._to_node_sync(
                row,
                project_id,
                resources.get(row.id, ()),
                prerequisites.get(row.id, ()),
                mastery.get(row.id),
            )
            for row, project_id in rows
        ]

    async def _to_node(self, row: KnowledgeNodeRow, project_id: str) -> KnowledgeNode:
        resources = await self._resource_ids_for([row.id])
        prerequisites = await self._prerequisite_ids_for([row.id])
        mastery = await mastery_by_node(self._session, [row.id])
        return self._to_node_sync(
            row,
            project_id,
            resources.get(row.id, ()),
            prerequisites.get(row.id, ()),
            mastery.get(row.id),
        )

    async def _resource_ids_for(self, node_ids: Sequence[str]) -> dict[str, tuple[str, ...]]:
        if not node_ids:
            return {}
        rows = (
            await self._session.execute(
                select(
                    KnowledgeNodeResourceRow.node_id,
                    KnowledgeNodeResourceRow.resource_id,
                )
                .where(KnowledgeNodeResourceRow.node_id.in_(node_ids))
                .order_by(KnowledgeNodeResourceRow.resource_id)
            )
        ).all()
        grouped: dict[str, list[str]] = defaultdict(list)
        for node_id, resource_id in rows:
            grouped[node_id].append(resource_id)
        return {node_id: tuple(values) for node_id, values in grouped.items()}

    async def _prerequisite_ids_for(self, node_ids: Sequence[str]) -> dict[str, tuple[str, ...]]:
        if not node_ids:
            return {}
        rows = (
            await self._session.execute(
                select(
                    KnowledgeNodePrerequisiteRow.node_id,
                    KnowledgeNodePrerequisiteRow.prerequisite_id,
                )
                .where(KnowledgeNodePrerequisiteRow.node_id.in_(node_ids))
                .order_by(KnowledgeNodePrerequisiteRow.prerequisite_id)
            )
        ).all()
        grouped: dict[str, list[str]] = defaultdict(list)
        for node_id, prerequisite_id in rows:
            grouped[node_id].append(prerequisite_id)
        return {node_id: tuple(values) for node_id, values in grouped.items()}

    @staticmethod
    def _to_chapter(row: KnowledgeChapterRow, node_ids: Sequence[str]) -> Chapter:
        return Chapter(
            id=row.id,
            user_id=row.user_id,
            project_id=row.project_id,
            title=row.title,
            description=row.description,
            position=row.position,
            node_ids=tuple(node_ids),
            created_at=row.created_at,
            updated_at=row.updated_at,
        )

    @staticmethod
    def _to_node_sync(
        row: KnowledgeNodeRow,
        project_id: str,
        resource_ids: Sequence[str],
        prerequisite_ids: Sequence[str],
        mastery: Mastery | None,
    ) -> KnowledgeNode:
        return KnowledgeNode(
            id=row.id,
            chapter_id=row.chapter_id,
            project_id=project_id,
            title=row.title,
            objective=row.objective,
            position=row.position,
            prerequisite_ids=tuple(prerequisite_ids),
            resource_ids=tuple(resource_ids),
            created_at=row.created_at,
            updated_at=row.updated_at,
            mastery=mastery,
        )


async def _delete_node_links(session: AsyncSession, node_ids: Sequence[str]) -> None:
    """删除一批节点上的资源关联与出边前置引用（入边由调用方处理或随节点删除）。"""
    if not node_ids:
        return
    await session.execute(
        delete(KnowledgeNodeResourceRow).where(KnowledgeNodeResourceRow.node_id.in_(node_ids))
    )
    await session.execute(
        delete(KnowledgeNodePrerequisiteRow).where(
            KnowledgeNodePrerequisiteRow.node_id.in_(node_ids)
        )
    )


async def delete_knowledge_for_project(session: AsyncSession, project_id: str) -> None:
    """删除某个项目下的全部章节、节点与关系。

    供项目删除流程调用：SQLite 默认不启用外键约束，不能依赖 `ON DELETE CASCADE`。
    **不删除任何学习资源**。
    """
    chapter_ids = list(
        (
            await session.scalars(
                select(KnowledgeChapterRow.id).where(KnowledgeChapterRow.project_id == project_id)
            )
        ).all()
    )
    if chapter_ids:
        node_ids = list(
            (
                await session.scalars(
                    select(KnowledgeNodeRow.id).where(KnowledgeNodeRow.chapter_id.in_(chapter_ids))
                )
            ).all()
        )
        if node_ids:
            await _delete_node_links(session, node_ids)
            await delete_assessment_links_for_nodes(session, node_ids)
            await session.execute(
                delete(KnowledgeNodePrerequisiteRow).where(
                    KnowledgeNodePrerequisiteRow.prerequisite_id.in_(node_ids)
                )
            )
            await session.execute(delete(KnowledgeNodeRow).where(KnowledgeNodeRow.id.in_(node_ids)))
        await session.execute(
            delete(KnowledgeChapterRow).where(KnowledgeChapterRow.id.in_(chapter_ids))
        )


async def delete_node_links_for_resource(session: AsyncSession, resource_id: str) -> None:
    """删除某个资源与知识节点的全部关联（删除资源时调用）。"""
    await session.execute(
        delete(KnowledgeNodeResourceRow).where(KnowledgeNodeResourceRow.resource_id == resource_id)
    )
