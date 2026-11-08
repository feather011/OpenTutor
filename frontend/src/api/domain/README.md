# `src/api/domain/` — Learning Domain API 客户端

调用 OpenTutor 自有后端的 Learning Domain 接口：学习项目、资源、任务、评估、证据等。

## 约束

- **不得依赖 AgentScope**：不 import AgentScope 的 SDK、类型或路径常量。
- 路径与数据模型以 OpenTutor 的后端契约为准，与 AgentScope 的接口保持独立。
- 只做传输与类型转换，业务规则留在 `src/domain/`。

本轮尚未实现。
