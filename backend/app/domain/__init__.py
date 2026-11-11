"""学习领域（Learning Domain）的业务层。

这一层只关心业务规则与业务实体，不认识 HTTP，也不认识 Agent Runtime：

* `projects` —— 学习项目的创建、读取、更新，以及用户隔离；
* `project_relations` —— 项目关系的唯一派生入口。

持久化通过 SQLAlchemy 完成，但 ORM 行与领域实体是分开的两套类型
（`LearningProjectRow` vs `Project`），业务规则不依赖 ORM。
"""

from __future__ import annotations

__all__: list[str] = []
