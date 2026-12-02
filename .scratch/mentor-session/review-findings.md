# mentor-session 代码审查记录

日期：2026-11-23
范围：`mentor-session` 变更集（相对 `HEAD` 的工作区改动 + 未跟踪文件）
方式：项目级 `code-review` skill 的两轴审查（Standards / Spec 并行子代理），
随后由主代理逐条核对并修复实质问题。

## 1. 已修复（实质问题）

### 后端 / 契约

| 问题 | 处置 |
| --- | --- |
| 发送消息时“会话不存在/凭据缺失/内容非法”的判定顺序可能先写消息再失败 | 先做会话归属、项目可用性、凭据校验，再落库；新增“缺凭据不写消息”测试 |
| 删除会话与正在运行的任务存在竞态 | 删除前检查活动运行并取消；运行登记表在删除完成后清理 |
| 项目删除期间新运行可能绕过 guard | 预约阶段同时登记项目 guard；`begin_project_deletion` 检查预约；运行激活时清理预约 |
| 项目删除取消失败/异常时 guard 未清理 | `BaseException` 路径统一清理 guard；失败返回 503 `project_deletion_blocked` |
| 历史回放把失败/中断轮次也注入上下文 | `_history_before` 只接受“完整 user + 完整 assistant”配对，跳过 failed/interrupted |
| 重试时用户消息被注入两次 | 重试排除目标 user 行，仅注入一次；测试断言消息计数 |
| 心跳为 NULL 的旧行永久卡在 `streaming` | stale 判定改用 `COALESCE(heartbeat_at, created_at)` |
| 心跳任务异常会影响运行 | 心跳异常吞掉并记录，不中断主流程 |
| 终态可能被重复写入 | 终态使用条件更新（仅 `streaming` 行），助手消息 id 不重复 |
| Provider schema 形状与前端假设不一致 | 适配器统一归一化为 `{type,title,fields}` |
| 非法凭据返回 500 且异常文本可能含 secret | 映射为 422 `invalid_credential`，错误信息不含凭据值 |
| 错误映射未覆盖认证/限流 | `authentication → provider_auth_failed`、`rate_limit → rate_limited`、其余 `provider_error`；新增替身异常测试 |
| 工具未找到/无证据时静默返回空 | 统一返回 `unknownReason`，不伪造 0 或空结论 |
| 掌握度输出缺少证据字段 | 补充 evidence/asOf/source 字段 |
| 工具耗时始终为 0 | `ToolCallEnd → ToolResultEnd` 之间计时 |
| 超长历史注入模型 | 历史消息数与字符数双上限 |

### 前端

| 问题 | 处置 |
| --- | --- |
| Provider 列表为空/失败时可能回退成默认值 | 空态与错误态分离，不伪造默认 Provider |
| 会话列表读取失败只显示空态 | 会话列表独立错误态 + 重试 |
| 刷新后正在运行的回复不再轮询 | 消息查询在 `running` 时轮询，终态停止 |
| 重试按钮可能指向错误的失败消息 | 由 SSE `error` 事件携带 `messageId`，优先使用它 |
| 发送未带 `clientMessageId` | UI 生成 UUID 并随请求发送，幂等生效 |
| Mock 重试重复追加用户消息 | Mock 仅追加助手消息 |
| 项目详情的导师入口固定显示 0 次 | 使用真实 `mentorSessionIds` 与 availability |
| 导师未启用/运行时不可用落成普通空态 | 后端 503 文案经 `QueryErrorState` 呈现；新增页面测试 |

## 2. 保留的判断项（未修改）

| 项 | 理由 |
| --- | --- |
| `MentorService` 约 900 行，承担会话、消息、运行、恢复、项目删除编排 | 这些行为共享同一事务与运行锁；拆分会把状态机切成两半并引入跨模块竞态。当前以私有方法分区，后续出现第二种运行后端时再拆 |
| `start_message` / `retry_message` 形状相近 | 共享私有辅助；合并会引入条件分支掩盖“是否复用用户消息”的语义差异 |
| 适配器事件映射的 `if/elif` 链 | 映射的是第三方事件类型，集中在一处便于随 AgentScope 升级调整；未抽象成表驱动 |
| 会话删除 API 已提供，界面暂无删除入口 | 本期验收范围未要求；保留 API 供后续接入，避免为占位而做半成品 UI |

## 3. 复查结论

- 两轴审查未再发现未处置的硬性规范违背。
- 安全边界复核：所有 mentor 路由经统一身份依赖；凭据接口只读元数据；工具与项目数据均按 `user_id` 闭包限定；跨账号统一 404。

## 4. 真实 Provider 联调阶段（2026-11-24）

| 问题 | 处置 |
| --- | --- |
| Provider 认证失败被映射为通用 `provider_error` | 真实 SDK 异常类型是 `authentication_error` / `rate_limit_exceeded` 并带 `status_code`，原映射只认 `authentication`、`rate_limit` 两个精确值。改为按 401/403/429 与类型名子串判定，保留“仅映射错误码、不回显 Provider 文本”。新增 6 条 SDK 形状异常测试 |
| 真实运行下工具/Agent 构造是否成立 | 静态核对 `Agent`、`Toolkit`、`FunctionTool`、`observe`、`reply_stream` 的签名与事件字段，与适配层一致；真实调用验证 `list_tasks`、`list_knowledge_nodes`、`get_mastery`、`list_assessment_summaries` 均实际执行 |
| 设置页切换供应商仍显示 Anthropic | `CredentialFactory.list_schemas()` 的 `type` 恒为 `"object"`（JSON Schema），供应商类型在 `properties.type.const`。适配层原样透传，前端把 `type` 当作 option value，导致所有选项值相同并回落到第一项。后端归一化为 `{type, title, fields}`，Fake Runtime 同步；前端按 Provider 渲染字段并提交对应类型 |

复核结论：真实 Provider 链路可用；中断、落库、锁释放、凭据更新与错误映射均经实际调用确认。

## 5. 对话体验阶段（mentor-chat-experience，2026-11-25）

两轴审查发现并修复：

| 问题 | 处置 |
| --- | --- |
| 切换会话后上一个会话的流式消息/乐观用户行出现在新会话 | `transient` 与 `localUser` 记录 `sessionId`，渲染时按当前会话过滤 |
| 旧会话的运行在新会话显示“正在回答”/停止按钮，停止请求打错会话 | `useMentorStream` 记录 `runningSessionId`；停止请求发送给启动运行的会话；只在运行所属会话显示停止/加载态 |
| 切换 active 凭据会失效消息查询，流式渲染被中途重取 | 凭据 mutation 只失效 `mentor-credential` 查询，不再波及 `mentor-sessions`/messages |
| `failedMessageId` 未按会话隔离，切换后可能重试旧会话消息 | 改为 `{sessionId, messageId}`，仅当前会话使用 |
| 发送完成后立即清除乐观行，可能出现消息短暂消失 | 成功后保留乐观行/流式卡片，按 id 与持久化消息去重；仅失败时清理 |
| 加载更早消息用 `requestAnimationFrame` 修正位置，可能与 React 提交竞争 | 改为 `useLayoutEffect`，在新一页提交后按记录的 delta 修正 `scrollTop` |
| 无法滚动消息容器：页面整体增高 | 聊天卡片设置 `h-[calc(100svh-11rem)] min-h-[380px]`，滚动发生在消息容器 |
| 凭据查询失败被渲染成“去设置添加凭据” | 增加独立错误态与重试按钮 |
| 错误提示直接使用异常 message | 统一 `describeApiError(cause) ?? fallback` |
| 组件直接调用 API 拉取更早消息 | 新增 `useMentorMessagesPage`，组件只使用 hooks |
| 创建会话失败无反馈 | try/catch + 可见错误 |
| 消息区/切换状态缺少无障碍语义 | `role="log" aria-live="polite"`；切换中 `role="status"`，失败 `role="alert"` |
| E2E 清理会把账号原有凭据一并删除 | 只登记并删除测试期间新增的凭据 id；测试对已有凭据保持健壮 |
| `waitForSettled` 可能在只有用户消息时提前通过 | 改为要求最后一条是 assistant 且非 streaming |
| 会话切换滚动测试可能被跟随逻辑掩盖 | 测试先把“停留在底部”标记设为 false，再断言切换后的定位 |
