# mentor-session 验证记录

日期：2026-11-23（本地开发环境，Windows + SQLite）
最后复跑：实施与代码审查修复完成后

本文件只记录**实际执行过**的检查。真实模型未配置，默认 E2E 使用确定性 Fake Runtime；
真实 Provider 的联调见“未验证事项”。

## 1. 后端

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **452 passed**（132.56s；`-o addopts=""` 以显示汇总）。此前并发运行时出现过一次 tasks_api teardown error，最近两次全量均未复现 |
| `uv run ruff check app tests` | 通过 |
| `uv run ruff format --check app tests` | 通过（112 files） |
| `uv run mypy app tests` | 通过（112 source files） |
| `uv run alembic upgrade head` | 开发库 `0012_plan_entries → 0013_mentor` |

导师相关用例：
- `test_mentor_api.py`：会话创建、SSE 事件、工具调用落库、跨账号 404、项目删除后 409、
  clientMessageId 幂等、重试不重复用户消息、项目关系投影、缺凭据不写消息、
  已删除凭据拒绝发送、空闲会话 interrupt 202 且无副作用。
- `test_mentor_service.py`：完整轮次、取消保留 partial 与释放锁、并发 409 不写第二条、
  heartbeat stale 恢复仅处理旧心跳、活跃运行不被恢复误伤、历史回放排除失败轮次、
  重试只注入一次、项目删除取消运行。
- `test_mentor_credentials.py`：AES-GCM 往返/AAD、缺密钥 fail closed、API 不回显 secret、
  数据库只存密文、更新/删除、Provider schema。
- `test_mentor_runtime.py`：AgentScope CredentialFactory 校验、Provider schema、
  非法凭据不泄露原值、真实事件类映射、Provider 错误码映射不泄露异常文本。
- `test_mentor_context.py`：只注入项目基础信息与运行规则、不含任务/知识/评估明细；
  已删除/他人项目返回不可用且不泄露项目名。
- `test_mentor_tools.py`：工具按用户/项目闭包限定、越权与缺失返回 `not_found`、
  无证据时返回 `unknownReason`。

## 2. 前端

| 命令 | 结果 |
| --- | --- |
| `node scripts/run-tests.mjs run` | **585 passed / 37 files**（14.54s） |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `npm run build` | 通过（仅既有 chunk 大小提示） |

新增：Mentor 工作区/历史/设置页面测试；API 客户端的导师列表/消息/SSE/错误/凭据测试；
API 分派与可用性护栏已登记 `mentorSessions`；工作区测试覆盖运行时不可用提示与
中断/失败状态标记。

## 3. E2E（真实浏览器 + 真实后端 + Fake Runtime）

| 命令 | 结果 |
| --- | --- |
| `npx playwright test e2e/mentor.spec.ts` | 2 passed（修复后复跑多次均通过） |
| `npx playwright test e2e/mentor.spec.ts --repeat-each=3` | 6 passed（连续三轮） |
| 运行后残留检查 | 导师会话 0、凭据 configured=false |
| `npx playwright test`（全量） | 27 passed / 1 failed（既有 activities 用例，见下；本次分段改动后仅复跑 mentor 用例） |

覆盖：凭据设置 → 项目创建会话 → 流式文本与工具卡片 → 刷新恢复 → 历史会话 →
删除项目后历史保留且发送 409 → 跨账号 404；停止生成保留 partial → 失败重试 →
不重复用户消息；运行中并发发送 409。

**流式真实性验证**（人工浏览器走查时发现原先的 Fake Runtime 只发一个 delta，
“逐段出现”无法观察，因此把测试 Runtime 改为分段输出）：

- 协议层：直接消费 SSE，`text_delta` 帧分别到达于 155ms / 718ms / 1323ms / 1944ms，
  每段约 0.6s，说明是多个独立帧而不是一个预拼接字符串。
- 渲染层：在页面内用 `MutationObserver` 记录最后一条消息的可见文本，依次为
  `正在` → `正在慢慢` → `正在慢慢思考` → `正在慢慢思考…`，整个过程保持 `生成中`。
- 普通回复同样分段（两个 delta 间隔 0.25s），观察到 `…你可以在任` →
  `…你可以在任务页新建任务后再来讨论。` 的增量变化。
- 该改动让 E2E 出现时序竞态：UI 先显示文字、终态稍后落库。已在 `mentor.spec.ts`
  增加 `waitForSettled()`，断言持久化前先等最后一轮离开 `streaming`；重建后 2 passed，
  `--repeat-each=3` 6 passed。

**既有失败**：`activities.spec.ts:136` 假设 demo/bob 账号没有历史活动；本地开发库存在
早先产生的活动，接口返回非空列表，`expect(...).toEqual([])` 失败。该失败与本变更无关，
未删除用户数据、未修改该用例。

## 4. OpenSpec

| 命令 | 结果 |
| --- | --- |
| `openspec validate mentor-session --strict` | 通过（exit 0） |
| `openspec validate --all --strict` | 12 passed / 0 failed |
| `openspec status --change mentor-session` | 4/4 artifacts complete |

`tasks.md` 已按实际完成情况勾选；11.4（人工验收）保持未勾选。

## 5. 真实 Provider 联调（2026-11-24）

环境：AgentScope **2.0.12dev**（本地源码）、OpenTutor 真实 Runtime（`OT_MENTOR_FAKE_RUNTIME=false`）、
DeepSeek Provider、模型 **deepseek-chat**。凭据经导师设置 API 写入，加密落库。

| 项目 | 结果 |
| --- | --- |
| Runtime 切换 | 后端以 `OT_MENTOR_FAKE_RUNTIME=false` 启动；`/credentials/providers` 返回 11 个 AgentScope Provider Schema，确认走真实 Runtime |
| 真实对话 | 一轮普通问答完成，SSE 逐 token 到达（224 deltas / 4.1s），终态 `complete` 并落库 |
| 工具调用 1 | `list_tasks` 真实执行 407ms，返回项目内真实任务；回答引用任务标题/状态/时长 |
| 工具调用 2 | `list_knowledge_nodes` 108ms + `get_mastery` 31ms；回答引用知识点与评估证据 |
| 工具调用 3 | `list_assessment_summaries` 在无证据项目执行成功，返回空列表 |
| 有证据的掌握度 | 回答给出「矩阵乘法 100% / mastered / 1 条证据」，引用评估标题、完成时间与 1/1 得分 |
| 无证据的掌握度 | 回答明确「未评估」，引用 `unassessedCount: 1` 与工具 `unknownReason`，未给出 0% |
| 浏览器渲染 | MutationObserver 记录文字 `矩阵` → `矩阵乘法（在维度` → 完整段落，全程「生成中」；刷新后消息仍在 |
| 中断 | 生成中途 `POST interrupt` → 202；保留 96 deltas / 158 字符 partial，状态 `interrupted`，`running=false` |
| 中断后继续 | 同一会话紧接着发送新消息，230 deltas、`complete`，运行锁正常释放 |
| 认证失败 | 无效 Key → SSE `provider_auth_failed`，消息 `failed` 且持久化该错误码 |
| 凭据更新 | 重新保存有效 Key 后，新一轮运行 `complete`（110 字符） |
| 凭据存储 | 数据库仅存密文（240 字节），DB 文件、API 响应、后端日志均不含明文 Key |
| 学习数据只读 | 多轮对话后任务仍 `todo`、掌握度证据仍 1 条、评估仍 1/1，`updatedAt` 未变 |
| 跨账号隔离 | demo 账号访问 bob 的三个真实会话与消息全部 404 |
| 鉴权失败映射修复 | 见下 |

**发现并修复的真实链路缺陷**：`_error_code` 原先只匹配 `type == "authentication"` /
`"rate_limit"`，而真实 SDK 抛出的是 `openai.AuthenticationError`（`type=authentication_error`，
`status_code=401`），导致认证失败被错误映射成 `provider_error`。现改为按状态码
（401/403/429）与类型名子串判定；新增 6 条替身 SDK 异常测试。

## 5.1 Provider Schema 归一化修复（2026-11-24）

现象：导师模型设置页切换供应商后，选择框仍显示 Anthropic。

根因：`CredentialFactory.list_schemas()` 返回的是 JSON Schema，其 `type` 恒为 `"object"`，
供应商类型在 `properties.type.const`。适配层原先原样透传，前端用 `item.type` 作为 option
value，11 个选项值全部相同；切换后 select 回落到第一项，提交的 `credential.type` 也会
变成 `"object"`。

修复：
- 后端 `provider_schemas()` 归一化为 `{type: <credential const>, title, fields: [{name,
  title, type, required, secret, default}]}`；Fake Runtime 同步新形状。
- 前端严格解析 Provider/字段，设置页按所选 Provider 渲染字段；切换 Provider 时清空
  已填字段，提交时使用所选 Provider 的 credential type 与字段名。

验证：
- API 返回 11 个互不相同的 credential type（anthropic/dashscope/deepseek/...）。
- 浏览器：从 Anthropic 切换到 DeepSeek 后选中值与显示均为 `DeepSeek API`；切换到
  DashScope 时字段变为 API Key / Base URL / TTS WebSocket URL。
- 通过 UI 保存后元数据为 `provider=deepseek_credential`（测试用无效 Key，验证后删除）。
- 前端 582 passed、E2E mentor 2 passed / `--repeat-each=3` 6 passed、后端 449 passed。

## 5.2 测试连接（设置页可用性自检，2026-11-24）

- 新增 `POST /api/mentor/credentials/test`：不落库，用表单凭据发起一次 `max_tokens=1`
  的真实请求；成功返回 `{ok, latencyMs}`，失败按认证/限流/HTTP 状态/超时/网络给出可读消息
  （不回显 Provider 原文与密钥）。
- 真实 DeepSeek：有效 Key → 200，`latencyMs=844`；页面内首次点击显示「连接成功，Provider
  响应约 4938 ms」。
- 无效 Key → 502 `provider_auth_failed`，页面显示「Provider 拒绝了该 API Key（认证失败）。
  请检查 Key 是否正确、是否属于所选 Provider。」
- 测试连接不会保存凭据（API 测试断言测试后 `configured` 仍为 false）。
- 测试：后端新增 3 条（452 passed），前端新增 3 条（585 passed），E2E mentor 2 passed /
  `--repeat-each=3` 6 passed。
- 环境注记：本机可用内存约 3 GB 时，默认 37 worker 的 Vitest 全量出现 worker OOM；
  以 `--maxWorkers=4` 运行 37 files / 585 tests 全部通过，与代码改动无关。

## 5.3 模型目录、默认 Base URL 与测试细化（2026-11-24）

- 新增 `GET /api/mentor/credentials/models?provider=`：读取 AgentScope 离线模型目录
  （`CredentialFactory.get_credential_class(provider).list_models()`），返回
  `name/label/status/deprecatedAt/contextSize/outputSize/inputTypes/outputTypes`。
  实测 DeepSeek 5 个、DashScope 20 个、OpenAI 33 个模型卡。
- Provider schema 字段新增 `description`，保留 `default`；设置页选择 Provider 时自动填入
  官方 Base URL（DeepSeek `https://api.deepseek.com`、DashScope compatible-mode）。
- 设置页：模型改为目录下拉（默认选中 active，sunset 标注「已下线」），保留「自定义模型名」；
  显示上下文/输出上限；切换 Provider 清空上一个 Provider 的模型与字段。
- 浏览器实测：选 DeepSeek 自动选中 `deepseek-flash`，Base URL 自动填入；切到 DashScope
  后模型列表与 Base URL 同步切换（20 项、compatible-mode 地址）。
- 测试连接：有效 Key 显示「连接成功 · deepseek-flash · 约 547 ms」；无效 Key 显示
  「Provider 拒绝了该 API Key…（错误码：provider_auth_failed）」。
- 测试：后端 455 passed（+3），前端 588 passed（+3），E2E mentor 2 passed /
  `--repeat-each=3` 6 passed。

## 5.4 多凭据管理（mentor-credentials-multi，2026-11-24）

- 迁移 `0014_multi_credentials`：重建 `mentor_credentials`，新增 `name`/`is_active`，回填既有行；
  降级每账号保留 active/最新一行并恢复唯一约束。迁移往返测试通过。
- API：列表（含 `activeId`）、创建、PATCH 更新、activate、按 id 删除；移除 `PUT`。
  无 active 时发送返回 409 `mentor_credential_required`；跨账号 404。
- 真实 Provider 验证（Bob，DeepSeek `deepseek-flash` + DashScope 占位）：
  - 第一条创建即 active，第二条 inactive；
  - 激活第二条后 active 切换，第一条 inactive；
  - 删除 active 的第二条后第一条自动回补 active；
  - 真实连接测试 200（约 2.1s），真实运行 102 字符 `complete`；
  - 删除全部凭据后发送返回 409。
- 浏览器：列表显示「当前使用中」、切换与删除后的 active 回退均正确。
- 测试：后端 457 passed，前端 589 passed，E2E mentor 2 passed / `--repeat-each=3` 6 passed。
- 测试数据清理：本轮创建的凭据/项目/会话全部删除，`activeId` 为空。

## 5.5 对话滚动与账号级模型切换（mentor-chat-experience，2026-11-24）

- 根因：消息容器没有任何滚动逻辑；进入会话时浏览器停在顶部，流式内容也不会跟随。
  设置页是唯一的模型切换入口。
- 滚动：聊天卡片设定了视口相关高度，滚动发生在消息容器而不是整个页面；`useLayoutEffect` 在消息渲染后定位底部；会话切换重新定位；`onScroll` 维护
  “距底部 ≤64px”的跟随标记；用户上滑后停止跟随；空会话不滚动。
- 历史分页：复用 `GET .../messages?before=`，prepend 后按新增高度修正 `scrollTop`；
  更早页按 `sessionId` 隔离，切换会话不显示上一个会话的旧页。
- Fake Runtime 在回答中回显本轮模型（普通回复与慢速回复），用于断言“当前运行继续用旧模型、下一轮用新模型”。
- 模型切换：标题栏展示 active 凭据（name · provider · model），多条时提供选择器，
  复用 `POST .../activate`；失败保留原选中并提示；运行中切换不调用 stop。
- 组件测试：滚动 7 条（含会话隔离）（首次定位、切换会话、上屏跟随、上滑不跳、加载更早保持位置、
  会话隔离、流式内容不跨会话）、模型 6 条（单条展示、多选切换、失败保留、无凭据入口、运行中不中断）。
- E2E：新增三条（长会话定位/切换会话并返回；切换凭据、发送使用新 active、另一会话同步、删除 active 回退、无凭据入口；运行中切换不中断、下一轮使用新模型）。5 passed，`--repeat-each=3` 15 passed。
- 前端全量 **603 passed / 37 files**；typecheck / lint / build 通过。后端本阶段未改动。
- OpenSpec：新增 `mentor-chat-experience`，`validate --strict` 通过。

## 6. 未验证事项（开发阶段快照；最终收口见文末）

- 真实 Provider 只验证了 DeepSeek；DashScope 等其他 Provider 未实测。
- 真实模型的回答质量、时延与 token 成本未做系统评估。
- 真实 Provider 下停止后是否立即停止计费未测量（只验证了应用侧停止产出并落库）。
- E2E 仍使用 Fake Runtime；真实 Provider 未进入默认 CI（成本与网络依赖）。
- PostgreSQL 未验证（只有 SQLite）。
- 多 Worker 未验证，MVP 明确限定单 Worker。
- 浏览器人工验收：真实 Provider 会话已在浏览器走查，最终验收仍待用户确认。

## 验收收口（2026-12-03）

- 该变更遗留的 11.4 由后续完整导师工作区、资料范围、引用和归档/删除交付覆盖；保留本记录中的自动化检查与真实 Provider 浏览器走查作为历史证据。
- 本次对最新导师范围回修执行 `uv run pytest tests/test_mentor_scope_api.py -q`（退出码 0）、Ruff check/format、`mypy app`；前端导师消息、引用折叠、来源提示及工作区定向测试 **4 文件 / 49 tests passed**，typecheck 与 ESLint 通过。
- 用户于 2026-12-03 明确要求收口前两项；11.4 标记完成。没有把未重跑的全量测试记成本轮结果。
- 当前工作区仍有未提交的产品代码与验收文档改动。

## 导师本轮活动模块（2026-12-03）

- 新增 `MentorActivity`，由 `MentorMessageItem` 同时用于导师工作区与阅读页；默认折叠，原生按钮提供 `aria-expanded` / `aria-controls`，无活动时不渲染。
- 折叠摘要按持久化字段显示范围、检索资料/段落、部分覆盖、不可读/失效资料、工具调用数、引用数与本轮失败；展开后分列候选范围、实际检索、传给模型的证据、回答引用、工具调用与失败原因。
- 选段回答从相邻用户消息读取资料/段落，并从引用读取资源名与页码；不展示其他未选资料内容。工具名称、状态、输入/结果均转为友好文本，原始 JSON 不渲染。
- 复核回修：普通对话没有预检索时不再声称「没有资料检索」，改为说明资料读取见工具调用和引用，并把预先传入的证据与工具返回的引用分开；工具摘要只显示白名单字段，无法识别时显示「已记录参数 / 已返回结果」；「改用已选资料并重新发送」移入展开区；工具失败提示改为中性的「请结合下方引用核对回答」。
- 浏览器验收：Fake Runtime 下 Playwright `mentor.spec.ts` 11/11 通过；真实页面在 1280×900 与 390×844 下检查 Activity 折叠/展开、项目资料预检索、普通对话工具读取与工具调用显示，文档及 Activity 均无横向溢出。
- 后端只新增可选 `retrieval.evidenceParagraphs`，记录实际作为证据传给模型的段落数；旧消息缺省显示「未记录」，不推断。
- 实际执行：活动相关定向 Vitest 3 文件 43 项通过；加入 API/domain 后 5 文件 279 项通过；后端 mentor 相关 45 项通过；`npm run typecheck`、`npm run lint`、Ruff、mypy 通过；`openspec validate --all --strict` 36/36。
- 前端全量 Vitest：997 项中 996 通过；唯一失败为 `src/pages/plan/PlanPage.test.tsx:463` 的 `source-notice` 断言，与本改动无关，属工作区既有未提交改动范围。
