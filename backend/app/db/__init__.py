"""数据库基础设施。

分层约定：

* `app.db.base` —— OpenTutor 自有的声明式基类与 `MetaData`（design.md D2）；
* `app.db.session` —— 异步引擎、会话工厂与会话依赖；
* `app.db.health` —— 数据库相关的健康探针实现。

这一层不认识 Learning Domain 的任何概念，也不依赖 AgentScope。
"""

from __future__ import annotations

__all__ = ["base", "health", "session"]
