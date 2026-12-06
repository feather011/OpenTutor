# Proposal

## Why

AI 导师目前只有页面壳和演示数据：`/mentor` 与 `/mentor/history` 展示的是
`learning.mock.ts` 里的 6 条伪造会话，既没有真实的会话/消息持久化，也没有后端 API、
模型调用或流式输出。项目详情里的 `mentorSessionIds` 在真实后端下恒为 `[]`，界面会
把“尚未实现”误说成“还没有导师会话”。

学习项目、资源、任务、知识结构、评估与证据、活动、学习计划都已经有真实后端。现在
需要把导师从占位页升级为第一阶段的真实产品：一个绑定学习项目、能读取该项目事实、
以流式方式对话、可刷新恢复、可停止生成，并且不会伪造掌握度的最小可用导师。

本变更只做规格、设计与任务拆解，不实施代码。

## What Changes

- 新增 `mentor_sessions` / `mentor_messages` 持久化：一个会话绑定一个学习项目，保留
  项目名快照；项目删除后历史会话仍可读，但新的生成请求会被拒绝（409），活动运行会被停止。
- 新增 `MentorRuntimeAdapter`：在 OpenTutor 后端进程内构造 AgentScope `Agent`，
  使用 `reply_stream()` 驱动一轮对话；除该适配器外，业务与路由不得依赖 AgentScope。
- 新增 OpenTutor 自己的 SSE 协议（`message_start` / `text_delta` / `tool_start` /
  `tool_end` / `message_end` / `error`），由 `POST /api/mentor/sessions/{id}/messages`
  返回；支持停止生成、失败记录与刷新恢复。
- 新增最小基础上下文（仅当前项目信息）与 6 个只读工具（任务、知识点、掌握度、评估摘要），
  `user_id` 与 `project_id` 由服务端闭包注入，模型不能指定其他用户或项目。
- 新增 Provider 凭据配置：使用 AgentScope 官方 `CredentialBase` 类型与
  `CredentialFactory` 做解析/校验，但凭据由 OpenTutor 自己以服务端认证加密持久化；
  API 只返回元数据，不返回原始密钥。
- 新增 `/api/mentor/*` API，并修正项目详情的 `mentorSessionIds` 关系投影。
- 将 `/mentor` 与 `/mentor/history` 从占位页替换为真实工作区；三栏布局、消息滚动与
  工具调用展示等视觉要求沿用既有的 `mentor-workspace` 规格，不在此重复定义。

## Capabilities

### New Capabilities

- `mentor-session`: 项目绑定的导师会话生命周期、消息持久化、流式生成、停止与恢复、
  最小学习上下文、只读工具授权、Provider 凭据安全配置，以及跨账号隔离。

### Modified Capabilities

- 无。现有 `mentor-workspace` 能力仍位于 `product-workspace-foundation` 变更中，
  尚未进入主 specs；本变更不重复定义它的页面布局要求，只在其上增加真实数据与
  Runtime 行为。项目关系 `mentorSessionIds` 的修正属于本变更新增语义。

## Impact

- **后端**：新增 mentor 领域服务、API、模型与迁移；新增对 AgentScope 的运行时依赖
  （仅 `MentorRuntimeAdapter` 导入）；新增凭据加密依赖（实施阶段引入，当前不安装）。
- **前端**：`MentorSession` / 消息类型与 SSE 客户端；`/mentor`、`/mentor/history`
  真实页面；项目详情导师入口、来源标注与关系状态。
- **数据库**：新增 `mentor_sessions`、`mentor_messages`、`mentor_credentials`。
- **安全**：会话/消息/凭据按账号隔离；密钥只以认证加密形式落库；日志与 SSE 不出现
  原始密钥。
- **不做**：不挂载 AgentScope `create_app()`，不使用其 Session/Message/身份/存储；
  不引入 Bash、文件写入、Sandbox、MCP、多 Agent、长期记忆、RAG 或学习数据写入。

## User Value

学习者可以在具体项目中向导师提问，导师的回答基于该项目真实的开放任务、知识结构与
有证据的掌握度，而不是泛泛而谈；会话可以随时继续，模型出错或停止生成不会丢消息；
学习者能清楚分辨哪些是经过评估证据支持的事实、哪些是导师的推断、哪些尚未评估。

## Acceptance Criteria

1. 从项目创建会话并发送消息，助手文本以 SSE 增量出现。
2. 刷新、退出再登录后，会话与消息仍在。
3. 停止生成保留已生成内容并标记为中断；模型失败保留用户消息并提供重试。
4. 另一账号访问会话、消息、发送或停止接口一律 404，且不泄露内容。
5. 没有评估证据时，导师明确说“未评估/没有证据”，不出现掌握度百分比。
6. 有评估证据时，导师引用的掌握度、评估标题与时间与后端结果一致。
7. 工具只能读取当前会话项目；跨项目/跨账号 ID 不返回数据。
8. 同一会话并发发送返回 409；不会产生两条并行运行。
9. 项目删除后会话仍可读，但新的发送/重试返回 409，活动运行被停止。
10. Provider 密钥不以明文出现在数据库、API 响应、日志、SSE 或异常中。
