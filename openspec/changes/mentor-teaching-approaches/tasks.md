# Tasks

## 1. 现有闭环基线（不改产品代码）

- [x] 1.1 阅读流程基线：阅读选段 → 导师回答与引用核验 → 引用跳转 → 阅读页“练两题”（当前资料、直接进入作答页、无草稿/确认）→ 提交作答 → 结果页对错与解析 → 错题“再练一次”与“加入复习”；记录命令、Fake Runtime/受控 HTML 条件与结果。
- [x] 1.2 工作区流程基线：选择本轮资料 → “生成练习” → 草稿预览 → 确认 → 作答页 → 结果页；记录与阅读流程的差异，确认没有把选段或阅读“练两题”写成有确认步骤。
- [x] 1.3 复练提交与刷新恢复：从题库条目实际提交复练，检查结果与复习条目状态，刷新后仍一致；现有 `learning-mainline.spec.ts` 在进入题库条目后结束，新增或扩展用例并先在当前 HEAD 运行确认基线行为。
- [x] 1.4 建议分支基线：分别记录 `suggestion_only`、scope 非 general 且无证据（含 composite）、general 范围纯建议调用模型、有证据的建议问题调用模型；发送与重试各核对一次，作为教学方式不改变固定文本分支的对照。

## 2. 后端：数据模型与迁移

- [x] 2.1 在 `mentor_messages` 增加可空 `teaching_mode` 列；迁移编号按实现时实际 Alembic head 递增分配（当前为 `0035`，落地时重新确认），验证 `upgrade head` 与降级前检查在临时 SQLite 上符合预期，旧行保持 NULL。
- [x] 2.2 实现降级保护：存在非空 `teaching_mode` 记录时拒绝降级并给出处理说明；测试覆盖“有记录拒绝/无记录可降级”，确认不会静默删除用户请求。
- [x] 2.3 在 `app/models/mentor.py` 与领域实体映射该字段，验证现有消息读取测试与 mypy 通过。

## 3. 后端：发送、持久化与重试

- [x] 3.1 `MentorMessageCreateRequest`/`MentorMessageResponse` 增加 `teachingApproach`，默认 `auto`，非法值拒绝且不落库；API 测试覆盖默认、显式、`auto`、非法与旧行 null 响应。
- [x] 3.2 `start_message` 写入用户轮 `teaching_mode`，并在系统提示末尾追加对应指导（含 `auto` 的“由导师按问题选择”，不声称识别学习状态）；`message_start` 事件携带服务端记录的方式；Fake Runtime 测试断言发送与重试的请求携带方式、提示含对应指导、scope/选段/证据不变、事件报告已记录值。
- [x] 3.3 `retry_message` 读取用户轮记录：`auto` 重试 `auto`，`hint`/`guided`/`direct` 原样复用，NULL 沿用改版前行为且不记录用户请求；测试覆盖改 composer 后重试、旧消息重试、失败后重试不重复用户消息。
- [x] 3.4 按实际条件验证固定文本分支：`suggestion_only`；scope 非 general 且无证据（含 composite，附建议块）；并验证 general 范围纯建议与有证据的建议问题会调用模型且方式作用于正文；发送与重试分别覆盖。
- [x] 3.5 重复 `clientMessageId` 返回 409 且不改变原轮记录；测试确认后续发送的新方式不会覆盖原轮。
- [x] 3.6 停止与失败：中断保留部分内容且不可重试；失败可按记录的方式重试且不重复用户消息。

## 4. 前端：契约与状态

- [x] 4.1 `domain/learning.ts`、`learning.api.ts`、`learning.ts`、`learning.mock.ts` 增加四种教学方式类型（含 `auto` 默认）、严格解析、发送字段、`message_start` 报告解析（显式 null = 无请求，键缺失 = 未确认）与 mock 回显；API 客户端测试覆盖合法、缺省、显式 null、键缺失、非法响应。
- [x] 4.2 `useMentorStream.send` 透传方式；相关 hook/组件测试验证请求体字段与默认 `auto`。

## 5. 前端：工作区与阅读面板

- [x] 5.1 工作区 composer 增加“教学方式”选择（默认自动，当前页面保留直到修改，刷新恢复自动，文案说明影响之后发送的消息），发送时携带；已有会话在点击发送时捕获方式；新会话首条消息把点击瞬间的方式放进 `pendingFirstMessage` 快照，失败恢复草稿后下一次使用控件当前选择；组件测试覆盖四项、请求体、点击后改控件、保留/恢复行为、首条快照、失败恢复、390px 换行与键盘可操作。
- [x] 5.2 用户消息在 `hint`/`guided` 时显示“请求：先给提示/请求：引导思考”式标签，`auto`、`direct` 与旧消息不显示，助手消息不显示；组件测试覆盖刷新、历史、确定性回答与旧消息。
- [x] 5.3 工作区练习入口未选资料时显示原因与选择提示，仍不生成草稿；组件测试覆盖无资料、有资料与出题失败不变，并确认阅读“练两题”没有新增草稿/确认。
- [x] 5.4 阅读面板增加同一控件（默认自动、选项与语义相同、只共享控件契约），保持选段、打开资料预选与 selected scope；点击发送时捕获方式，预选资料期间控件变化不影响本次请求；组件测试覆盖选段 hint、无选段 guided、点击后改控件、重新进入恢复自动与 390px。

## 6. 集成、浏览器与边界

- [x] 6.1 后端定向与全量：`uv run pytest tests`、`ruff check .`、`ruff format --check .`、`mypy app tests`；记录结果与跳过项。
- [x] 6.2 前端全量：`node scripts/run-tests.mjs run --maxWorkers=2`、`npm run typecheck`、`npm run lint`、`npm run build`；记录结果。
- [x] 6.3 隔离浏览器验收（SQLite + Fake Runtime + 受控网页）：工作区与阅读面板各发送 auto/hint/guided 并刷新验证请求标签与重试沿用原请求；两条练习流程分别验收；复练提交与刷新恢复；桌面与 390px 无横向溢出；用缺少 `message_start` 报告的桩服务确认“未确认”提示。
- [x] 6.4 掌握度边界：确认导师练习创建独立评估且无知识点关联，阅读/对话/完成任务不产生节点证据，共享评估展示不变；用现有证据测试与查询核对并记录。
- [x] 6.5 真实 Provider 小样本（仅在有已授权配置时）：固定两三个问题，比较 `auto` 的选择与 `direct`/`hint`/`guided` 的实际遵循度，记录模型、样本与人工判断；无配置则记录未验证，不以 Mock 结果推断教学质量。（2026-12-09：已在 DeepSeek `deepseek-flash` 完成 28 次真实调用与 12 条观察；但实际为每种方式一个会话，不满足每题 × 每种方式独立会话的条件，待复核/按 12 会话方案重跑，见 verification-log。同日完成 12 会话驱动与 Fake Runtime 演练，证据见 `dry-run-2026-12-09.md`；真实执行已于 2026-12-09 完成：12 个独立会话、15 次调用、观测支出 0.04 CNY，见 real-run-2026-12-09.md；待复核/验收。）

## 7. 文档

- [x] 7.1 在 `GLOSSARY.md` 补充“教学方式”定义、`auto` 的含义与边界，区分“回答范围”与“用户请求标签”；用文档 review 验证术语一致。
- [x] 7.2 更新后端/前端 API 文档中的发送字段、默认 `auto`、`message_start` 报告、旧消息 null 语义、前后端同步部署要求与降级处理步骤，验证文档描述和实现一致。
- [x] 7.3 在 `.scratch/mentor-teaching-approaches/verification-log.md` 记录各任务的命令、结果、环境与未验证项。

## Workflow follow-up

- 完成 `openspec validate --all --strict`，确认主规格归档后通过。
- 归档前由用户或 Codex 复核；未确认前不归档。
