"""HTTP 契约（请求体与响应体）。

字段名统一为 camelCase，与前端领域类型一一对应：
`frontend/src/domain/learning.ts` 的 `LearningProject` / `ProgressSummary`。
第 4 组的前端 API 客户端拿到响应体即可直接当领域对象用，不需要转换层。
"""

from __future__ import annotations

__all__: list[str] = []
