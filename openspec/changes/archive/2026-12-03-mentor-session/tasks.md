# Tasks

## 1. 后端基础：模型、迁移、MentorService 与 API

- [x] 1.1 新增 `app/models/mentor.py`（`MentorSessionRow`、`MentorMessageRow`、`MentorCredentialRow`）并在 `app/models/__init__.py` 注册；验证：表名、列、索引、唯一约束与 design 一致，模型进入 `Base.metadata`
- [x] 1.2 新增迁移 `0013_mentor`：三张表与索引；`mentor_messages` 含 `heartbeat_at` 与 `(session_id, client_message_id)` 唯一约束；验证：临时库 `upgrade head → downgrade base → upgrade head`，迁移测试断言列/索引
- [x] 1.3 新增 `app/domain/mentor.py` 的 `MentorService`：合并会话/消息持久化、所有权、标题、分页、状态流转、删除、进程内运行锁、`recover_stale_runs`、`begin_project_deletion`；验证：服务单测覆盖跨账号 404、分页、删除时同事务清理消息、恢复幂等、项目删除编排
- [x] 1.4 新增 `app/schemas/mentor.py` 与 `app/api/mentor.py` 的 `create_mentor_router(identity_resolver, mentor_service)`：会话/消息/凭据 HTTP 形状；验证：未认证 401、跨账号 404、空/超长 422、运行中删除 409
- [x] 1.5 在 `app/core/config.py` 增加 `OT_MENTOR_ENABLED`（默认 false）、`OT_MENTOR_MAX_MESSAGE_CHARS`、`OT_MENTOR_HISTORY_MESSAGE_LIMIT`、`OT_MENTOR_HISTORY_CHAR_LIMIT`、`OT_MENTOR_HEARTBEAT_SECONDS`、`OT_MENTOR_RUN_STALE_SECONDS`、`OT_MENTOR_STALE_SWEEP_SECONDS`、`OT_MENTOR_CANCEL_TIMEOUT_SECONDS`；验证：配置单测覆盖默认值、非法值、关闭时不注册路由
- [x] 1.6 在 `app/core/app.py` 装配 mentor 路由（仅启用时）；验证：关闭时 `/api/mentor/*` 为 404，启用时 OpenAPI 不出现 AgentScope 路径
- [x] 1.7 更新 `app/domain/project_relations.py`：从 `mentor_sessions` 派生 `mentorSessionIds`（稳定排序），迁移后 `available`；验证：有/无会话、跨账号隔离
- [x] 1.8 项目删除端点编排（不引入 ProjectService→MentorService 依赖）：`begin_project_deletion` 设置项目 guard、取消运行并等待 finalize，成功后才调用 `ProjectService.delete_project`；取消失败/超时清除 guard 并返回 503 `project_deletion_blocked`，删除失败清除 guard 且项目保留；验证：成功/取消超时/删除失败三种路径，历史会话保留、后续发送 409 `project_unavailable`
- [x] 1.9 后端 README 增加 mentor 表、端点、单 worker 与开关说明；验证：端点表与 OpenAPI 一致

## 2. Credentials：加密存储与配置 API

- [x] 2.1 新增 `app/core/secret_box.py`：AES-256-GCM，随机 nonce，AAD 绑定 `format_version/user_id/credential_id/provider/key_version`；验证：往返、篡改、AAD 不匹配单测
- [x] 2.2 增加 `cryptography` 与 `agentscope` 到后端 `mentor` 可选依赖组；验证：依赖声明审阅通过（本地以 `uv sync --extra mentor` 安装并运行）
- [x] 2.3 配置 `OT_MENTOR_CREDENTIAL_KEY`（base64 32 字节）；启用时缺失/非法启动失败；验证：配置单测 fail closed
- [x] 2.4 新增 `app/domain/mentor_credentials.py`：一账号一凭据、保存/读取/删除、加密落库、解密失败 `mentor_credential_unavailable`；验证：服务单测覆盖更新/删除/账号隔离/密钥丢失
- [x] 2.5 `AgentScopeRuntime` 提供 `validate_credential()`（`CredentialFactory`）与 `provider_schemas()`；验证：合法/非法凭据测试，错误信息不含 secret
- [x] 2.6 新增 `/api/mentor/credentials`、`/credentials/providers` 的 GET/PUT/DELETE；只返回元数据；验证：响应无 secret、删除后发送 `mentor_credential_required`、两个账号各自只读自己的元数据
- [x] 2.7 安全回归：日志、异常、SSE、API 响应不含明文密钥；验证：固定测试密钥运行并断言输出/响应不含该值
- [x] 2.8 文档记录加密信封、SecretStr 处理、密钥丢失/轮换限制；验证：文档审阅

## 3. Runtime：AgentScope 薄适配层与消息重建

- [x] 3.1 新增 `app/domain/mentor_events.py`：OpenTutor 事件 dataclasses（不 import AgentScope）；验证：类型/静态检查
- [x] 3.2 新增 `app/mentor/agentscope_runtime.py`：唯一 AgentScope import；构造 `Agent`、`Model`、`Toolkit`，调用 `reply_stream()`；验证：grep 断言其他模块无 AgentScope import
- [x] 3.3 模型构造：凭据服务解密为 dict → `CredentialFactory.from_dict()` → `credential.get_chat_model_class()`，单 Provider、无 fallback；验证：替身 Provider 单测，无/非法凭据与包缺失错误映射
- [x] 3.4 历史重建：只回放完整轮次（complete user + complete assistant），排除 streaming/interrupted/failed/system；`Agent.observe([Msg(...)])` 后 `reply_stream` 新用户消息；重试排除目标 user 并只注入一次；不恢复 AgentState；验证：各状态回放矩阵、重试消息计数、重启可用性
- [x] 3.5 事件映射：`TextBlockDeltaEvent` / Tool 事件 / `ReplyEndEvent` → OpenTutor 事件；验证：替身事件流单测 `message_start/text_delta/tool_start/tool_end/message_end`
- [x] 3.6 中断：`ReActConfig(interruption_raise_cancelled_error=True)`，取消本会话 asyncio task，适配器关闭流、抑制中断提示并映射 `interrupted`；验证：慢速替身流中断后停止产出且状态正确
- [x] 3.7 运行完成后不持久化 AgentState；验证：会话表无状态列、重启后完全依赖消息重建
- [x] 3.8 文档记录 AgentScope API、Agent 生命周期、历史重建限制；验证：design/README 与代码一致

## 4. 基础上下文：只注入项目信息

- [x] 4.1 新增 `app/domain/mentor_context.py` 的 `build_base_context(user_id, project_id)`：只读取 `ProjectService` 的名称/目标/学科/状态/可用性，加当前日期与 source/asOf；验证：组合测试，不调用任务/知识/评估服务
- [x] 4.2 上下文不包含任务、知识、掌握度、评估、资源、活动、计划或其他项目；详细数据由工具提供；验证：上下文快照断言禁用项不存在
- [x] 4.3 项目不可用时不构建上下文、不启动运行；验证：项目删除后发送 409 `project_unavailable`
- [x] 4.4 系统提示包含事实/工具/未知/只读/不泄露规则；`projects.progress.percent` 明确不是学习进度；验证：提示词快照测试
- [x] 4.5 文档记录“基础上下文 + 按需工具”的分工；验证：文档与实现一致

## 5. Tools：直接使用 AgentScope Toolkit

- [x] 5.1 新增 `app/domain/mentor_tools.py` 的 6 个普通 async 函数：`list_tasks`、`get_task`、`list_knowledge_nodes`、`get_knowledge_node`、`get_mastery`、`list_assessment_summaries`；验证：函数输出契约测试
- [x] 5.2 每个工具通过闭包获得 `user_id` 与当前 `project_id`；模型参数不能覆盖；验证：跨账号/跨项目 id 返回 `not_found`，不泄露存在性
- [x] 5.3 工具只读、无通用查询/写入/文件/网络；验证：注册清单断言与代码审查
- [x] 5.4 工具输出有界，带 `source/asOf/truncated`；不返回完整题目、逐题答案、资源全文；验证：大列表截断与隐私字段测试
- [x] 5.5 适配器直接把工具函数包装为 AgentScope `FunctionTool` 并显式 `ALLOW`；不另建工具注册表/权限引擎；验证：适配器测试断言工具集合与权限
- [x] 5.6 工具调用记录到 `mentor_messages.tool_calls`；验证：一次模拟工具调用后消息记录断言

## 6. SSE、运行生命周期与恢复

- [x] 6.1 实现 `POST .../messages` 的 SSE：`message_start`、`text_delta`、`tool_start`、`tool_end`、`message_end`、`error`；验证：API 测试解析帧、顺序、唯一终态
- [x] 6.2 消息一致性：用户消息先落库；助手消息开始 `streaming`；每 0.75s/200 字刷新内容与 `heartbeat_at`；终态 `complete/interrupted/failed`；终态条件更新保证只写一次；验证：成功/失败/取消/刷新/重复终态测试
- [x] 6.3 取消路径：`POST .../interrupt` 取消任务；捕获并重新抛出 `asyncio.CancelledError`，关闭 AgentScope 流，`finalize_run` 刷新 partial、条件更新终态、`asyncio.shield` 保护落库、释放运行锁；验证：活动/空闲/他人会话与 CancelledError 测试
- [x] 6.4 刷新/断网/进程退出：已刷新内容可读；启动扫描 + 周期扫描（默认 30s）+ 懒检查；只标记心跳超时（默认 60s）的 `streaming` 消息；新鲜心跳不受影响；重复恢复幂等；验证：四种断连矩阵、启动/周期/懒检查与幂等测试
- [x] 6.5 并发：同一会话第二个发送 409，不写用户消息；guard 阻断项目删除期间的新发送；运行锁与心跳恢复配合；验证：并发、项目 guard 与恢复测试
- [x] 6.6 重试：仅失败助手消息；复用原用户消息，新增助手行；`clientMessageId` 重复 409；验证：消息计数与内容断言
- [x] 6.7 错误映射：`provider_auth_failed`/`provider_error`/`rate_limited`/`mentor_unknown`，不泄露 Provider 文本；验证：替身异常测试
- [x] 6.8 单 Worker 约束：文档与健康/启动日志提示；周期恢复任务随 lifespan 启动/停止；验证：多 worker 部署说明与 lifespan 测试

## 7. 前端数据层

- [x] 7.1 `domain/learning.ts` 增加真实 mentor 类型（会话摘要、消息、凭据元数据、SSE 事件）；验证：typecheck
- [x] 7.2 `api/domain/learning.api.ts` 增加会话/消息/凭据客户端与 `fetch` + `ReadableStream` SSE 解析器；验证：帧解析、错误、断连单测
- [x] 7.3 `api/domain/learning.mock.ts` 更新同形 Mock（仅 mock 模式）；验证：“API 不回落 Mock”用例
- [x] 7.4 `api/domain/learning.ts` 将 `mentorSessions` 登记为 API-backed，新增发送/中断/重试/凭据导出；验证：漂移护栏测试
- [x] 7.5 `hooks/use-learning-data.ts` 增加查询/mutation/流式状态/缓存失效；验证：身份维度、失效与流式回调单测
- [x] 7.6 前端 API README 更新导出与测试数量；验证：文档与清单一致

## 8. 前端页面

- [x] 8.1 新增 `pages/mentor/MentorWorkspacePage.tsx`：项目选择、会话列表、消息区、输入、流式文本、工具卡片、停止、重试；替换占位导出；验证：组件测试覆盖三态与流式追加
- [x] 8.2 新增 `pages/mentor/MentorHistoryPage.tsx`：真实列表、项目筛选、打开会话；验证：页面测试
- [x] 8.3 URL 状态：`/mentor?session=`、`/mentor?project=`；刷新恢复；验证：路由/浏览器测试
- [x] 8.4 凭据设置入口：provider/model/credential 表单，secret 只写不读；展示已配置/不可用；验证：表单与响应无 secret
- [x] 8.5 项目详情入口：真实 `mentorSessionIds` 与 availability；移除“0 次”假象；验证：项目概览测试
- [x] 8.6 状态：加载/空/错误/导师未启用/运行时不可用/凭据缺失/项目删除/中断/失败；API 模式不用 Mock；验证：组件测试
- [x] 8.7 来源标注与 SSE 协议文档；验证：README 审阅

## 9. 后端集成测试

- [x] 9.1 临时库 + 假 Runtime 打通“创建项目 → 会话 → 发送 → SSE 事件 → 落库 → 刷新读取”；验证：pytest 集成用例
- [x] 9.2 隔离矩阵：跨账号会话/消息/项目/中断/重试；凭据按账号隔离；验证：参数化测试
- [x] 9.3 项目删除：API 层编排、guard 阻断新发送、运行取消/等待 finalize、成功后才删除；取消超时 503 与删除失败路径；历史保留、发送/重试 409 `project_unavailable`；验证：集成用例
- [x] 9.4 消息一致性：部分输出刷新、失败/中断回放排除、重试只注入一次、clientMessageId 去重、并发 409；验证：集成用例
- [x] 9.5 工具契约：六个工具、跨项目/账号、无写入、无题目/答案泄露、边界截断；验证：工具集成测试
- [x] 9.6 恢复与取消：stale 启动/周期/懒恢复、fresh 不误伤、幂等、CancelledError、partial 最终落库、锁释放；验证：故障注入集成测试
- [x] 9.7 运行 `uv run pytest`、`ruff check`、`ruff format --check`、`mypy app tests`；验证：实际退出码

## 10. 浏览器 E2E

- [x] 10.1 测试专用确定性 Runtime（不调用真实模型），通过配置注入；验证：E2E 环境可启动
- [x] 10.2 项目 → 创建会话 → 发送 → 流式文本 → 刷新恢复；验证：Playwright
- [x] 10.3 停止生成、流式刷新、失败重试、clientMessageId 去重；验证：Playwright
- [x] 10.4 跨账号隔离、项目删除中活动运行被停止、删除后历史可读且发送 409；验证：Playwright（活动运行取消由 `test_project_deletion_cancels_active_run` 在后端集成层验证）
- [x] 10.5 凭据配置只显示元数据；删除后发送提示未配置；验证：Playwright（删除后发送的 409 `mentor_credential_required` 由 `test_deleted_credential_blocks_new_send` 与工作区组件测试覆盖）
- [x] 10.6 连续三轮无残留；验证：`--repeat-each=3` + API 残留检查

## 11. 文档与验收

- [x] 11.1 更新 `docs/architecture/backend-foundation.md`（mentor 表、API、SSE、单 worker、心跳恢复、凭据）与 `GLOSSARY.md`；验证：审阅
- [x] 11.2 更新 `.env.example` 与 backend README（`OT_MENTOR_*`、启用步骤、单 Provider/单 worker 限制）；验证：按文档可启动
- [x] 11.3 更新前端 API README、E2E README、`docs/engineering/testing.md`；验证：命令与测试数量一致
- [x] 11.4 完整验收：静态检查、单测、集成、E2E、浏览器走查；验证：历史自动化及真实 Provider 浏览器记录，加上 2026-12-03 用户授权收口；本轮相关范围回归与静态检查通过，详见 `.scratch/mentor-session/verification-log.md` 与 `.scratch/streamline-learning-experience/verification-log.md`。
- [x] 11.5 项目级 code review 并修复实质问题；验证：记录写入 `.scratch/mentor-session/`

## Workflow follow-up

- 实施完成并通过人工验收后归档 `mentor-session`；确认 `product-workspace-foundation` 的 `mentor-workspace` 能力不重复冲突。
- 真实 Provider 联调、成本与质量评估作为人工验收步骤，不放入默认 CI。
