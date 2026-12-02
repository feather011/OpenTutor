"""项目关系的**唯一**派生入口。

设计依据（design.md D8）：项目与资源/知识节点/任务/评估/导师会话的关系
一律是**派生值**，不是项目表上的存储列。

权威关系始终在关系自己那一侧（资源的 `projectIds`、知识节点的 `projectId`），
项目侧的 `resourceIds` 只是同一份关系的镜像、只用于展示。把它存成项目表的一列，
等于给同一份关系开第二处写法：一份资料被多个项目共享时，两处写法必然分叉。
所以本模块是关系数据的**唯一读取入口**——将来关系表落地时，只改这里。

关系是否真的为空
----------------
资源关系已经落库（`resource_projects`），知识节点也已落库（`knowledge_nodes`，经章节
归属项目），评估同样落库（`assessments.project_id`），因此 `resourceIds` /
`knowledgeNodeIds` / `assessmentIds` 报告 ``available``：空列表就是**确实没有关联**。
任务与导师会话的关系尚未在这里派生，仍报告 ``unavailable``——空列表只表示
**暂时查不到**，不能当成事实。

逐类开关是有意为之：如果只有一个总开关，前端无法判断"资源查得到但评估查不到"。
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.assessments import assessment_ids_for_project
from app.models.knowledge import KnowledgeChapterRow, KnowledgeNodeRow
from app.models.mentor import MentorSessionRow
from app.models.resource_project import ResourceProjectRow

__all__ = [
    "RELATION_KINDS",
    "ProjectRelations",
    "RelationAvailability",
    "derive_project_relations",
]


class RelationAvailability(StrEnum):
    """一类关系的可查询状态。"""

    #: 关系已持久化：空列表意味着确实没有关系。
    AVAILABLE = "available"
    #: 关系尚未持久化：空列表不代表没有关系。
    UNAVAILABLE = "unavailable"


#: 项目侧需要镜像的五类关系，顺序即响应里的展示顺序。
RELATION_KINDS: Final[tuple[str, ...]] = (
    "resourceIds",
    "knowledgeNodeIds",
    "taskIds",
    "assessmentIds",
    "mentorSessionIds",
)


@dataclass(frozen=True)
class ProjectRelations:
    """一个项目的关系集合及其可查询状态。"""

    resource_ids: tuple[str, ...]
    knowledge_node_ids: tuple[str, ...]
    task_ids: tuple[str, ...]
    assessment_ids: tuple[str, ...]
    mentor_session_ids: tuple[str, ...]
    availability: dict[str, RelationAvailability]

    def ids_for(self, kind: str) -> tuple[str, ...]:
        """取某一类关系下的 id 列表。未知类别返回空。"""
        mapping = {
            "resourceIds": self.resource_ids,
            "knowledgeNodeIds": self.knowledge_node_ids,
            "taskIds": self.task_ids,
            "assessmentIds": self.assessment_ids,
            "mentorSessionIds": self.mentor_session_ids,
        }
        return mapping.get(kind, ())

    def availability_for(self, kind: str) -> RelationAvailability:
        """取某一类关系的可查询状态。未知类别按"不可用"处理。"""
        return self.availability.get(kind, RelationAvailability.UNAVAILABLE)


async def derive_project_relations(session: AsyncSession, project_id: str) -> ProjectRelations:
    """派生一个项目的关系集合。

    这是项目关系数据的**唯一**读取入口：调用方不再各自去查关系，
    也就不会出现"某一处查了、另一处没查"的分叉。

    资源、知识节点、评估与导师会话已落库，因此分别从对应表查出 id 并按 id 稳定排序，
    报告 ``available``。任务目前仍没有可查询的来源，如实报告 ``unavailable``。

    参数:
        session: 会话。
        project_id: 项目 id。项目本身已按 `user_id` 过滤，因此这里不需要再带用户条件。
    """
    resource_ids = tuple(
        (
            await session.scalars(
                select(ResourceProjectRow.resource_id)
                .where(ResourceProjectRow.project_id == project_id)
                .order_by(ResourceProjectRow.resource_id)
            )
        ).all()
    )

    knowledge_node_ids = tuple(
        (
            await session.scalars(
                select(KnowledgeNodeRow.id)
                .join(KnowledgeChapterRow, KnowledgeChapterRow.id == KnowledgeNodeRow.chapter_id)
                .where(KnowledgeChapterRow.project_id == project_id)
                .order_by(KnowledgeNodeRow.id)
            )
        ).all()
    )

    assessment_ids = await assessment_ids_for_project(session, project_id)

    mentor_session_ids = tuple(
        (
            await session.scalars(
                select(MentorSessionRow.id)
                .where(
                    MentorSessionRow.project_id == project_id,
                    MentorSessionRow.archived_at.is_(None),
                )
                .order_by(MentorSessionRow.id)
            )
        ).all()
    )

    availability = dict.fromkeys(RELATION_KINDS, RelationAvailability.UNAVAILABLE)
    availability["resourceIds"] = RelationAvailability.AVAILABLE
    availability["knowledgeNodeIds"] = RelationAvailability.AVAILABLE
    availability["assessmentIds"] = RelationAvailability.AVAILABLE
    availability["mentorSessionIds"] = RelationAvailability.AVAILABLE

    return ProjectRelations(
        resource_ids=resource_ids,
        knowledge_node_ids=knowledge_node_ids,
        task_ids=(),
        assessment_ids=assessment_ids,
        mentor_session_ids=mentor_session_ids,
        availability=availability,
    )
