# `src/api/` — 前后端访问层

OpenTutor 前端的所有后端访问都收敛在这里，按"数据归属"分成两类：

| 目录 | 职责 | 允许依赖 AgentScope |
| --- | --- | --- |
| `api/domain/` | OpenTutor 自身的 Learning Domain API（学习项目、资源、评估、证据等） | ❌ 禁止 |
| `api/runtime/` | Agent Runtime（当前为 AgentScope）的适配层 | ✅ 仅此目录 |

## 约束

1. **业务组件不得直接写 AgentScope 的 API 路径。** 任何 `/agentscope/...`、`/sessions/...`、
   `/chat/...` 之类的字面量只能出现在 `api/runtime/` 内部。
2. **`api/domain/` 不得 import AgentScope 的任何模块**（包括 `@agentscope-ai/agentscope`）。
   Learning Domain 的数据模型与 Agent Runtime 解耦，保证未来可以替换 Runtime。
3. **`src/domain/` 是纯业务模型与业务规则**，不依赖 AgentScope，也不依赖任何 HTTP 细节。
4. 组件通过 hooks（`src/hooks/`）消费数据，hooks 再调用 `api/`；
   组件不直接调用 `api/`。
5. 替换 Agent Runtime 时，只需要替换 `api/runtime/` 的实现，上层不动。

本轮（FRONTEND-01）只建立目录与约束，尚未写入具体 API 客户端。
