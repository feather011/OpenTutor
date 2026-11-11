"""项目关系的**唯一**派生入口。

设计依据（design.md D8）：项目与资源/知识节点/任务/评估/导师会话的关系
一律是**派生值**，不是项目表上的存储列。

权威关系始终在关系自己那一侧（资源的 `projectIds`、知识节点的 `projectId`），
项目侧的 `resourceIds` 只是同一份关系的镜像、只用于展示。把它存成项目表的一列，
等于给同一份关系开第二处写法：一份资料被多个项目共享时，两处写法必然分叉。
所以本模块是关系数据的**唯一读取入口**——将来关系表落地时，只改这里。

关系是否真的为空
----------------
本阶段（design.md D7）关系表尚未建立，因此查不到任何关系。这时必须区分两种
含义完全不同的"空"：

* ``available`` —— 关系已持久化，空列表就是**确实没有关系**；
* ``unavailable`` —— 关系尚未持久化，空列表只表示**暂时查不到**，不能当成事实。

这个区分通过 ``availability`` 暴露给调用方，避免前端把"暂时查不到"渲染成
"该项目没有任何资源"。
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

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

    当前阶段（design.md D7）还没有任何关系表，因此没有可查询的来源。
    这时每一类关系都如实报告 ``unavailable``，而不是谎称"没有关系"——
    两者的区别由 ``availability`` 承载。关系表落地后，在这里补上真正的
    查询并把状态改成 ``available`` 即可，调用方不需要改动。

    参数:
        session: 会话。关系表落地后，用于执行关系查询。
        project_id: 项目 id。
    """
    # 本阶段没有可查询的来源，两个参数暂时用不上；签名先定下来，
    # 关系表落地后这里补上真正的查询，调用方不需要改动。
    return ProjectRelations(
        resource_ids=(),
        knowledge_node_ids=(),
        task_ids=(),
        assessment_ids=(),
        mentor_session_ids=(),
        availability=dict.fromkeys(RELATION_KINDS, RelationAvailability.UNAVAILABLE),
    )
