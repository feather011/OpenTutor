# mentor-teaching-approaches 验证记录

## 2026-12-09 — 第 1 组：现有闭环基线（HEAD `79481a1`，未改产品代码）

环境：隔离 SQLite `C:/Users/ffff1/AppData/Local/Temp/opentutor-v2-claude-baseline.db`，迁移至 `0035`，只创建 `bob`/`demo`；后端 8021 使用 `tests.e2e_web_server:app` + Fake Runtime + 受控网页连接；前端 5181 指向该后端。

### 1.1 阅读页流程

命令：

```bash
cd frontend
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/learning-mainline.spec.ts -g "桌面主线" --reporter=list
```

结果：**1 passed (8.4s)**。覆盖阅读选段 → 导师回答与引用核验 → 引用回跳 → 首页继续阅读 → 阅读页“练两题”（当前资料直接进入作答页，无草稿/确认）→ 一错一对 → 错题加入复习。

### 1.2 工作区流程

现有浏览器主线没有工作区“生成练习”（草稿预览/确认）；该流程由 ScriptedRuntime 的后端测试与组件测试覆盖：

| 命令 | 结果 |
| --- | --- |
| `uv run pytest tests/test_mentor_exercise_api.py tests/test_mentor_exercise_confirm.py tests/test_mentor_exercises.py -q` | 40 passed |
| `node scripts/run-tests.mjs run src/components/mentor/MentorExerciseDialog.test.tsx --maxWorkers=2` | 6 passed |

限制：未在浏览器中运行工作区出题；Fake Runtime 不生成练习草稿，浏览器基线需另配 ScriptedRuntime，本轮未做。

### 1.3 复练提交与刷新恢复

在 `frontend/e2e/learning-mainline.spec.ts` 的桌面主线末尾新增：进入题库条目后选择选项、提交复练、断言 `practice-attempt` 出现、刷新后记录仍在；回首页断言今天的复习条目消失，再次刷新仍消失。

结果：与 1.1 同一次运行 **1 passed**。证明提交复练会落库、刷新可恢复，且当天复习周期完成；原用例只进入条目，未覆盖这些行为，现已补上。

### 1.4 建议与无证据分支

命令：

```bash
uv run pytest tests/test_mentor_suggestions_api.py tests/test_mentor_suggestions.py tests/test_mentor_scope_api.py -q
```

结果：**40 passed**。现有用例覆盖 `suggestion_only` 固定建议、`composite` 无证据固定回答并附建议块、普通无证据回答、重试生成新建议块。

限制：现有用例未单独断言“`general` 范围纯建议会调用模型”；该分支由代码条件推导（`suggestion_only` 要求 scope 非 `general`），已列入第 3 组新增测试，不在本轮以推断替代实测。

### 服务与数据

隔离后端 8021、前端 5181 与临时 SQLite 数据库在本组结束时保留，供后续切片浏览器验收；未使用共享数据库、未 push/merge。

## 2026-12-09 — 第 2–7 组：实现、测试与浏览器验收

### 变更范围

- 后端：`mentor_messages.teaching_mode` 可空列与迁移 `0036_mentor_teaching_mode`（降级在有非空记录时拒绝）；发送/响应/流事件增加 `teachingApproach`；`start_message` 记录用户请求并追加每轮指导；`retry_message` 复用记录值、旧消息走改版前行为；`message_start` 携带记录值（显式 null 表示旧轮次）。
- 前端：契约与 mock 支持四种方式及 `message_start` 报告；工作区与阅读面板增加选择器（默认自动、当前页面保留、刷新恢复）；发送瞬间捕获（新会话快照、阅读面板预选期间）；历史标签“请求：…”；服务端未报告时提示未确认；练习入口无资料说明。
- 测试与文档：新增后端 teaching/migration 用例、前端组件与 API 用例、Playwright 教学方式用例；术语与 API 文档更新。

### 后端

| 命令 | 结果 |
| --- | --- |
| `uv run pytest tests -q -p no:cacheprovider` | **917 collected，914 passed，3 skipped**（exit 0；1 项既有条件跳过 + 2 项 PG 定向因无 `OT_TEST_POSTGRES_URL` 跳过） |
| `uv run pytest tests/test_mentor_teaching.py -q` | 11 passed |
| `uv run pytest tests/test_migrations.py -q` | 44 passed |
| `uv run pytest tests/test_assessments_api.py tests/test_mentor_tools.py -q` | 38 passed（掌握度与只读工具边界） |
| `uv run ruff check .` / `ruff format --check .` / `mypy app tests` | 通过（222 files formatted；184 source files） |

新增/修改的关键用例：默认 `auto` 与 `message_start` 报告；显式 `hint` 进入提示词；非法值 422 且不落库；重复 `clientMessageId` 不覆盖原轮；重试复用记录值；旧消息 NULL 重试无指导且显式报告 null；项目/已选范围无证据、`suggestion_only`、复合无证据保持固定文本；`general` 范围纯建议调用模型；重试进入固定分支仍保留方式；迁移列可空、降级拒绝/允许与往返；导师练习无知识点关联。

### 前端

| 命令 | 结果 |
| --- | --- |
| `node scripts/run-tests.mjs run --maxWorkers=2` | 65 files / **1050 tests passed** |
| `npm run typecheck` / `npm run lint` / `npm run build` | 通过（构建仅既有 chunk 体积警告） |

新增/修改的关键用例：消息与 `message_start` 的严格解析（显式 null vs 缺键）、请求体默认 `auto`、工作区选择与请求标签、新会话点击瞬间快照、未确认提示、练习无资料说明、阅读面板选择/点击捕获/未确认提示、历史请求标签（`auto`/旧消息/助手消息不显示）。

### 浏览器（隔离 8021/5181，SQLite 迁移至 `0036` + Fake Runtime + 受控网页）

```bash
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/mentor-teaching.spec.ts e2e/mentor.spec.ts e2e/mentor-suggestions.spec.ts e2e/learning-mainline.spec.ts --reporter=list
```

结果：**20 passed (1.5m)**，包括：

- 导师工作区：请求标签、刷新保留、失败后改控件再重试仍使用原轮方式、练习入口说明、未确认提示不出现；
- 阅读面板：选段提问携带点击瞬间的方式并刷新保留；
- 既有导师工作流、建议块、手机宽度与学习主线（阅读“练两题”→错题→复习→复练提交→刷新恢复）回归。

### 规格

`openspec validate --all --strict`：**40 passed，0 failed**。`mentor-teaching-approaches` 任务完成 25/27；未完成 6.5（真实 Provider 小样本，缺少已授权配置）与 7.3（本记录完成后勾选）。

### 限制与未验证

- 真实 Provider 未联调：`auto` 的实际选择与 `hint`/`guided` 的遵循度未在真实模型上核查；不以 Fake Runtime 推断教学质量（任务 6.5 保留未完成）。
- 未做浏览器真实网络故障注入；“未确认”提示由组件测试与桩服务路径覆盖。
- 未重跑 PostgreSQL 定向：本切片只新增可空列与 SQLite 迁移测试，未改变既有 PG 相关事务路径；PG 全量仍不成立。
- 浏览器测试使用 Fake Runtime 与受控网页，不代表真实资料质量或真实公网。
- 隔离服务已停止，端口已释放；临时 SQLite 数据库在记录结束后删除。

## 2026-12-09 — 任务 6.5 真实 Provider：授权核对与样本准备

### 授权与配置核对

- 检索 `docs/`、`backend/README.md`、`.scratch/v2-baseline-closeout/`：只找到“需在已授权且隔离的配置下验证”
  的要求，**没有**任何记录明确说明某个 Provider、模型或额度已授权用于本次测试。
- 当前 shell 环境存在 `DASHSCOPE_API_KEY`、`DEEPSEEK_API_KEY`、`MIMO_API_KEY`、`TOKENAPI_KEY`
  等变量名（只检查名称，未读取或输出值）。仅存在 key 不等于用户授权用于本测试，
  直接调用会使用用户额度并产生费用，因此未使用。
- 仓库没有可用于隔离导师凭据的本地 `OT_MENTOR_CREDENTIAL_KEY` 或后端 `.env`；现有开发库中的
  凭据属于用户默认配置，任务明确禁止更改，且没有密钥无法解密，未读取或改动。
- 结论：**没有已明确授权且可隔离使用的 Provider 配置**。本轮未发起任何真实模型请求，
  未产生费用；任务 6.5 保持未勾选。

### 已准备的可复现样本

- 测试资料：`.scratch/mentor-teaching-approaches/teaching-sample.md`（一元二次方程判别式）。
- 固定问题（每种方式 × 每题各一次，共 12 次）：概念解释、需要分步思考、明确要求完整答案；
  问题原文、执行前提、步骤、判定方式与清理要求见
  `.scratch/mentor-teaching-approaches/real-provider-samples.md`。
- 复跑条件：用户明确授权 Provider/模型与调用范围 → 隔离 SQLite（迁移至 head）→ 真实 Runtime
  与临时导师凭据 → 按样本逐条记录 → 清理本次项目/资源/会话/凭据与临时数据库。

### 缺少什么

1. 用户对具体 Provider、模型标识、允许调用范围与费用承担的明确授权。
2. 隔离运行真实 Runtime 所需的临时导师凭据（不得复用或改动用户默认凭据）。
3. 可确认的费用记录方式（是否计费、额度来源）。

以上任一项未满足时，不能把 Fake Runtime 或静态检查当作 6.5 的验证结果。

## 2026-12-09 — 任务 6.5 真实 Provider：DeepSeek 小样本执行

授权：用户授权 DeepSeek，费用上限 1 元；原选 `deepseek-chat` 已 sunset 且无现价，经用户确认改用
Active 的 `deepseek-flash`。密钥只从本机环境变量读取，未输出、复制或提交；未修改默认导师凭据。

环境：隔离 SQLite（迁移 `0036`）、测试账号 `teachtest`、隔离后端 8021、真实 Runtime；
同一资料 `teaching-sample.md`、同一回答范围（selected）。

结果摘要（详细证据见 `real-provider-run-2026-12-09.md`）：

- 真实模型调用 **28 次**（第一次 14 次因驱动清理缺陷未写出证据、结果丢弃；第二次 14 次完整记录），
  另有 1 次无效凭据失败调用（无模型用量）。
- DeepSeek 余额 4.93 → 4.87 CNY，观测支出 **0.06 CNY**，低于 1 元上限；余额更新可能延迟，
  不是逐条账单。
- 12 次对照：`direct` 全部符合；`auto` 全部符合（直接讲解，未声称识别学习状态）；
  `hint` 在概念题符合、在分步题给出了完整答案（部分符合）、在用户明确要求完整答案时符合；
  `guided` 两题偏“完整讲解 + 反问”（部分符合），在明确要求完整答案时符合。
- 引用：每次 4–5 条，抽查 quote 均能在资料对应段落找到；个别引用标题行 p0，信息量低但非伪造。
- 刷新：hint 会话 3 条用户消息重新读取后均为 hint。
- 重试：无效凭据失败后恢复真实凭据重试成功，用户消息仍为 hint，且只有一条用户消息。
- 无证据：返回固定说明（已搜索 1 份资料、5 个段落），未调用模型。
- 建议块：`status=empty`；正文明确说明无候选且未另列，未发现正文与块冲突。

局限：单一 Provider/模型、12 次对照，不构成准确率或稳定性结论；`hint`/`guided` 的
“部分符合”样本已如实记录，不包装为通过率。

清理：项目/资源/会话/临时凭据已删除，数据库核对均为 0（仅测试账号）；隔离后端停止、端口释放、
临时 SQLite 删除；未 push/merge。

## 2026-12-09 — 任务 6.5 会话隔离只读复核（未调用模型，无费用）

### 证据

- 驱动 `run_samples.py` 的外层是 `for mode in MODES: session_id = new_session(...); for qid in Q1–Q3`：
  每种方式创建一个会话，共 **4 个会话**，每个会话依次发送 3 题。
- 保留的 `raw-results.json` 显示 12 条对照分布在 4 个 session id；每个方式 3 条属于同一 session。
- 因此 Q2/Q3 发送前，同一会话已有先前问题与回答；服务端会按既有逻辑将这些消息作为历史。
  原始结果未逐轮记录 history 长度，历史是否实际进入提示词未被直接测量，但会话不独立。

### 结论

- **按方式分组（4 个会话）成立**；**每题 × 每种方式使用独立会话（12 个会话）未满足**。
- 本次 12 条只能作为可能受同会话历史影响的探索性观察，不能称为逐题独立对照；
  6.5 按原定独立对照条件**未完成**，任务重新标记为未勾选。
- 未重跑模型；若需满足条件，需新授权并按 `real-provider-samples.md` 的 12 会话方案执行。

### 第一次运行的决策与费用

- 第一次执行完成 14 次调用后在清理阶段因凭据删除路径错误崩溃；结果 JSON 写在清理之后，
  会话已先删除，无法从数据库恢复答案，故决定重跑以取得可核对证据。
- 重跑前余额仍为 4.93 CNY，判断再执行 14 次的增量远低于 1 元上限；最终余额 4.87 CNY，
  两次合计观测支出 0.06 CNY。第一次的 14 次结果未保存，但费用计入。

### 文档更正

- `real-provider-samples.md`：把“同一会话”更正为“每次对照 12 个独立会话”，并注明
  2026-12-09 实际执行为 4 个会话、不满足该条件。
- `real-provider-run-2026-12-09.md`：新增“会话隔离核对”，在判定表、刷新说明与局限中
  明确同会话历史影响，不再称逐题独立对照。

## 2026-12-09 — 6.5 独立会话驱动准备与 Fake Runtime 演练（无真实调用、无费用）

- 驱动：`backend/tests/manual/verify_mentor_teaching_provider.py`；12 条对照使用 12 个独立会话，
  发送前检查历史为空并记录 `question / mode / session / history_before`；刷新、重试、无证据、
  建议块各用独立会话；每条完成后原子写证据，失败保留已记录结果且不自动重跑；凭据删除路径为
  `/mentor/credentials/{id}`；清理前后记录状态。
- 正常演练：12 条 / 12 个 session / 历史均为 0；刷新保留 hint；失败重试成功且只有一条用户消息；
  无证据为固定文本；建议块 empty；清理前 16 个会话/1 个凭据/资源/项目均存在，清理后均 404 或不在列表。
- 清理失败演练：`--simulate-cleanup-failure` 退出码 1，12 条结果与错误保留；手动清理后
  16 个会话全 404、凭据为空、资源/项目 404，记录在证据的 `manual_recovery` 中。
- 详细记录：`dry-run-2026-12-09.md`；证据：`dry-run-evidence.json`、
  `dry-run-cleanup-failure.json`。Fake Runtime 结果不代表真实模型效果。
- 真实执行预计 15 次模型调用；上次 DeepSeek `deepseek-flash` 观测累计 0.06 CNY、余额 4.87 CNY，
  实际费用与余额更新仍有不确定性。6.5 仍未完成，未发起真实调用。

## 2026-12-09 — 6.5 驱动修订 2：流后保存、恢复清理、覆盖保护与脱敏（Fake 演练，无真实调用）

针对复核意见的修改：

- 模型流结束后立即把回答、事件与完成状态写入证据，再 GET 持久化消息补充引用；GET 失败保留回答
  并记录 `persistence_error`，不丢失付费结果。
- 创建成功后立即登记对象 ID（凭据在激活前登记）；异常时按登记列表逆序尽力清理，记录
  `recovery_cleanup` 的尝试、错误与事后状态，不自动重跑。
- 默认输出路径带时间戳；显式输出已存在时退出码 2，需 `--overwrite` 明确新运行，恢复与重跑
  不会被静默覆盖。
- 每次写入递归脱敏：敏感键值替换为 `[REDACTED]`，本次 key、`sk-…`、`Bearer …`、
  `api_key:` 等字符串替换；记录替换计数，证据范围限定为运行元数据、ID、问题/方式/历史数、
  回答、引用/检索摘要、清理状态与脱敏错误，不含 key/cookie/账户信息。

演练结果（Fake Runtime，`dry-run-*.json`）：

- 正常：12 条 / 12 个 session / 历史均 0；清理前后状态正确；`redaction_report.replacements=0`
  （证据中无 key 形态，脱敏函数另用样例验证）。
- 流后失败：退出码 1，首轮回答已保存，`recovery_cleanup` 4 次尝试后全部 404/不在列表。
- 清理失败：退出码 1，12 条与 19 个恢复对象保留；手动删除 19 次均 204，事后全 404/为空。
- 覆盖保护：重复输出退出码 2，文件哈希未变。

证据：`dry-run-evidence-rev2.json`、`dry-run-post-stream-failure.json`、
`dry-run-cleanup-failure-rev2.json`；说明见 `dry-run-2026-12-09.md` 与
`backend/tests/manual/README.md`。Fake Runtime 结果不代表真实模型效果；6.5 仍未完成。

## 2026-12-09 — 6.5 驱动修订 3：清理与失败路径加固（Fake 演练，无真实调用）

- 清理前状态查询逐项捕获错误；查询失败不阻塞删除。
- 每项删除独立捕获异常、逐项保存 `attempts`；单项网络异常后继续删除其余对象。
- 终端与证据错误均经脱敏。
- 新增四个模拟开关：激活失败、运行中请求失败、清理前状态查询失败、单项删除网络异常。

演练（隔离 SQLite `0036` + Fake Runtime，无费用）：

| 场景 | 退出码 | 结果 |
| --- | --- | --- |
| 正常 | 0 | 12 条 / 12 会话 / 历史 0；19 项清理成功 |
| 激活失败 | 1 | 凭据 ID 已登记；恢复清理 3 项成功；无残留 |
| 请求失败 | 1 | 恢复清理 4 项成功；无残留 |
| 状态查询失败 | 0 | `cleanup.before.errors` 记录模拟失败；19 项删除继续；事后正常 |
| 单项删除异常 | 1 | 该项 `URLError` 已记录，后续继续；恢复清理 19 项成功；无残留 |

证据：`dry-run-rev3-*.json`；说明见 `dry-run-2026-12-09.md` 与
`backend/tests/manual/README.md`。数据库核对均为 0；真实 Provider 未调用，6.5 仍未完成。

## 2026-12-09 — 6.5 真实 Provider 独立会话执行（DeepSeek deepseek-flash）

授权与费用：用户授权 DeepSeek `deepseek-flash`，累计上限 1 元。执行前余额 4.75 CNY、
累计已用约 0.18 CNY；按峰值单价与 15 次保守估算约 0.53 CNY，低于剩余额度。执行后余额结算为
4.71 CNY，本次观测支出 **0.04 CNY**，累计约 0.22 CNY，未超上限。密钥仅从环境变量读取，
证据中无 key/cookie/凭据字段。

执行：隔离 SQLite `0036`、测试账号 `teachtest`、隔离后端 8021、真实 Runtime；同一资料、
selected 范围。驱动 `backend/tests/manual/verify_mentor_teaching_provider.py`，
`--retry-mode invalid-credential`。

结果：

- **15 次真实模型调用**（12 对照 + 刷新 + 重试 + 建议块）；无效凭据失败轮无模型用量；
  无证据检查未调用模型。
- 12 条对照使用 **12 个不同 session**，每条 `history_before=0`；刷新、重试、建议块各自独立会话。
- 逐条：`auto`/`direct` 全部符合；`hint` Q1/Q2 只给提示与步骤，Q3 在明确要求下给完整答案；
  `guided` Q1/Q2 以问题/步骤引导，Q3 明确要求下给完整答案——12 条均判定符合。
- 引用：每次 4–5 条，逐条 quote 均能在资料对应段落找到；未发现编造。
- 刷新：`hint` 用户消息保留；重试：`provider_auth_failed` 后真实凭据重试成功，仅一条用户消息；
  无证据：固定文本 57 字；建议块：`empty`，正文未另列候选。
- 清理：20 个对象（16 会话、2 凭据、资源、项目）全部 204/404；事后全 404/不在列表；
  数据库计数均为 0，仅测试账号。后端停止、端口释放、临时 SQLite 删除。
- 证据：`real-run-2026-12-09.json`；报告：`real-run-2026-12-09.md`。

限制：单一 Provider/模型、15 次调用，不构成准确率或稳定性结论；未覆盖真实网络错误、限流、
长会话与跨模型比较。任务 6.5 按独立会话条件完成，待 Codex 复核与用户验收；未归档。
