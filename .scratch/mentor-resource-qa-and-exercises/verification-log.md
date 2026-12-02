# 验证记录：导师资料问答（Stage 1 前半段）

日期：2026-11-28（首轮验收后按复核意见修正并重新验证）
范围：`openspec/changes/archive/2026-12-03-mentor-resource-qa-and-exercises` 任务 1.1–1.4、2.1–2.3、3.1
未覆盖：出题/确认/作答（3.2 起），留待下一增量与第二轮浏览器验收。

## 复核意见的修正

1. **选中资料被挤出列表**：`list_project_resources` 现在先按会话选中顺序排列仍然属于
   本项目的资料，再补其余资料，最后才应用 `limit`。新增用例：21 份资料、选中项最早
   导入，`limit=20` 时选中项仍在首位且 `selected=true`。
2. **引用依赖被截断的工具文本**：引用不再从序列化的工具结果里解析。资源工具把结构化
   `citations` 写入 `MentorRunHandle.citation_sink`，由服务层去重、挂到 `tool_end` 事件
   并落库；AgentScope 适配层只保留 300/500 字符的展示摘要，不再解析 JSON。
   新增用例：运行时调用工具但 `tool_end` 不带引用、`resultSummary` 被截断，9 条引用仍
   完整落库并在事件里下发给界面；不可读资料不写 sink。
3. **段落接口缺少项目范围**：`GET /api/resources/{id}/segments/{paragraphId}` 现在要求
   `projectId`，同时校验账号归属与项目关联；解除项目关联后旧引用不可展开（404），
   资料本身仍在账号中。前端段落缓存键改为带身份维度并包含 `projectId`。
4. **失效选择卡住入口**：「问导师」先用项目当前可选的资料过滤旧选择再提交（新增
   `@/domain/mentor-sources` 与用例）；工作区把已删除/已移出项目的选择标为
   「已失效的资料」，可单独移除，并提示先移除再继续。

## 代码落点

- `backend/alembic/versions/0016_mentor_resource_learning.py`：会话选中资料、消息引用、
  题目来源、`mentor_exercise_drafts`。SQLite 往返（upgrade/downgrade）通过。
- `backend/app/domain/resource_text.py`：确定性段落切分与段落读取；PDF/二进制/非 UTF-8/空文本
  返回稳定 `resource_unreadable`（422，带 `reason`），原文件仍可下载。
- `backend/app/domain/mentor_tools.py`：8 个只读工具；资料工具只读本会话选中且属于本项目的
  资料，跨账号/跨项目/未选中一律 `not_found`，并把结构化引用写入 sink。
- `backend/app/domain/mentor.py`：会话选中项、引用去重与持久化、`set_resources` 归属校验。
- `backend/app/api/resources.py`：段落接口（账号 + 项目）。
- `backend/app/api/mentor.py`：`PUT /api/mentor/sessions/{id}/resources`；消息带 `citations`。
- 前端：资源详情「问导师」、工作区「本轮资料」面板（含失效选择）、可展开引用卡片；
  `useAskMentorAboutResource` / `useSetMentorSessionResources` / `useResourceSegment`。

## 自动化验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `uv run pytest`（backend） | **619 passed**（修正前 616；新增排序/引用 sink/项目范围/失效选择用例） |
| `uv run ruff check .` / `ruff format --check .` / `uv run mypy app` | 通过；82 个源文件无 mypy 问题 |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `node scripts/run-tests.mjs run --maxWorkers=4` | **907 passed / 51 文件**（修正前 898；新增引用项目参数、失效选择、合并规则用例） |
| `openspec validate mentor-resource-qa-and-exercises --strict` | valid |
| `openspec validate interactive-exploration-lab --strict` | valid（Lab 迁移号已改为 0017/0018） |

## 真实 Agent 浏览器验收（localhost:5180，session 身份，DeepSeek）

准备：开发库已升级到 `0016_mentor_resource_learning`；后端以 `OT_MENTOR_ENABLED=true`
（**不使用** Fake Runtime）启动；账号 `qa-mentor` 配置了 DeepSeek 凭据
（`deepseek-v4-flash`，密钥来自本机环境变量，密文存库）；项目
「Tensor Reading Acceptance」中新导入 `eigen-note.md`（4 段，含标题段）。

1. 资源页/会话均能选中 `eigen-note`，工作区显示「本轮资料」。
2. 提问「请只依据本轮选中的资料，解释什么是特征值，并引用原文。」：
   真实的 DeepSeek Agent 先调用 `list_project_resources`（确认选中项），再调用
   `read_resource_excerpt`（读到 p0–p3），回答逐段引用 p1/p2/p3。
3. 回答下方「本轮用到的原文」列出 `eigen-note.md` 第 1–4 段；展开第 2 段显示
   「当前文件中的第 2 段：矩阵作用到某些向量上时只改变长度，不改变方向，这样的向量称为特征向量。」，
   与引用一致，没有「不一致」提示。
4. 在页面里再问「特征值可以是负数吗？请只依据选中的资料回答并引用原文。」：
   新回答引用 p2/p3，并明确区分「原文」与「我的解读」；引用卡片随流式回答即时出现。
5. 未选中的 `scan.pdf` 与 `tensor-note.txt` 没有被读取，模型在回答里也说明了这一点。

观察（非缺陷）：真实模型的回答偶尔以一句英文工具前奏开头
（"I'll check which resources are selected…"）。这是模型输出，不影响引用校验；
如需更干净的正文，后续可在系统提示里约束。

## 未验证 / 已知边界

- **PostgreSQL 未验证**：本机只有 SQLite；出题增量的并发确认届时按设计补 PG 验证。
- PDF 不提供文本：按设计只支持 TXT/Markdown，PDF 报 `unsupported_format`。
- 「引用与当前文件不一致」提示只在重新导入/改写资料时出现，本次未构造该场景；
  解除项目关联导致不可展开的场景已由接口测试覆盖。
- 出题、确认、作答与评估来源展示尚未实现（任务 3.2 起）。

## 人为确认

任务 6.5 要求先验收问答、再验收完整闭环。本轮问答（含复核修正与真实 Agent 路径）等待
人工确认后再进入出题增量。

---

# 追加：出题草稿（任务 3.2–3.4，2026-11-28）

范围：由会话选中资料生成两道单选题草稿、服务端严格校验、草稿读写接口。确认事务、作答与结果页
留给下一批（任务 4.x/5.x）。

## 实现

- `app/domain/mentor_exercises.py`：受限原文收集（≤5 份资料、每份 ≤12 段、总计 ≤12 000 字）、
  一次性提示词（含可引用的 `resourceId`/`paragraphId` 与引文块）、确定性校验与标题派生。
- `app/mentor/agentscope_runtime.py` / `fake_runtime.py`：新增无工具的一次性 `complete(...)`；
  Fake Runtime 从提示词里的原文块确定性地生成两道题，供开发与 E2E 使用。
- `app/domain/mentor.py`：`generate_exercise_draft` / `get_exercise_draft`；生成前校验会话归属、
  项目可用、选中资料；只有整份草稿通过校验才写入 `mentor_exercise_drafts`。
- `app/schemas/mentor.py`、`app/api/mentor.py`：草稿预览/读取契约与
  `POST /api/mentor/sessions/{id}/exercise-drafts`、`GET /api/mentor/exercise-drafts/{id}`。

## 校验规则（不通过则不落库，422 + 稳定 issue code）

恰好 2 题；2–8 个非空且互不重复的选项；`correctIndex` 为合法整数；解析非空；每题至少一条引用；
引用必须是本次提供给模型的 `(resourceId, paragraphId)`；若模型自带 `quote` 必须与原文一致；
题干/选项/解析长度受限；题干不得重复。引用文本以服务端提供的段落为准，不采用模型自述。

## Codex 遗留测试的处理

`tests/test_mentor_api.py` 中确有一条未验证的出题草稿测试，假定了另一套契约
（`runtime.generate_exercise`、`payload.questions`、模型自带 `title/description`）。已**重写**为当前契约：
monkeypatch `complete` 校验提示词只含选中资料、断言草稿持久化、引用来自服务端原文、刷新可读、
评估列表为空。未发现其它草稿相关测试。

## 自动化验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **640 passed**（新增 `test_mentor_exercise_api.py` 11 项、`test_mentor_exercises.py` 9 项、重写 1 项） |
| `uv run ruff check .` / `ruff format --check .` / `uv run mypy app` | 通过（83 个源文件） |
| `npx openspec validate --changes --strict` | 16 passed / 0 failed |

覆盖场景：成功生成且评估数量不变；不可读资料（仅 PDF）报 `mentor_sources_unreadable`；
部分不可读仍可用其余资料生成并报告；无选择报 `mentor_resources_required`；模型输出非 JSON /
题数错误报 `exercise_draft_invalid` 且不落库；生成失败 502 `exercise_generation_failed` 且不落库；
跨账号读草稿/对他人会话生成均 404；项目删除后 409；资料删除后按「不可用」处理且不读文本。

## 真实模型冒烟（本机开发库，DeepSeek `deepseek-v4-flash`）

对既有会话（选中 `eigen-note.md`）调用生成接口：201，`status=pending`，标题 `eigen-note · 练习`，
两题选项 4 个、正确项合法、解析非空，引用分别落在 `p1`/`p2` 且引文与原文一致；
随后读取草稿 200 且与生成结果一致；`GET /api/assessments` 仍为空。

## 未验证 / 待验收

- 确认（4.x）、作答与结果页（5.x）尚未实现；草稿尚未在前端出现（5.1）。
- 并发生成会各自产生草稿（设计上允许）；并发确认的幂等性属于下一批。
- PostgreSQL 未验证。
- 真实模型只做了一次冒烟，未覆盖长文/多资料/模型输出异常；异常路径由可控运行时测试覆盖。

等待人工验收本批（草稿生成与读取）后再进入确认与作答。

---

# 追加：草稿来源权限修复（2026-11-28）

按复核意见修正，仍止于草稿验收；确认事务、作答与结果页未开始。

## 修改

1. **保存前重新核对来源**：写入草稿的同一事务里，逐一检查引用到的资料仍属于账号与原项目。
   生成期间被删除或移出项目时返回 409 `exercise_sources_unavailable`（带 `resourceIds`），
   草稿与评估都不新增。覆盖方式：暂停 `complete` → 中途移出唯一来源 → 放行，断言没有
   草稿行、没有评估行。
2. **重开草稿按当前关联展示**：读取草稿时重新计算当前项目内的资料；已移出的引用
   `available=false` 且不返回 `quote`/`sourceName`，仍有效的引用照常返回。响应新增
   `unavailableResourceIds`。新增「生成 → 解除关联 → 重开」回归用例。
3. **指令与数据分离**：出题规则放入系统消息（`EXERCISE_SYSTEM_PROMPT`），原文段落作为
   单独的 user 数据传入并注明“只作为数据”，仍然没有任何工具调用。测试断言规则在系统消息、
   原文在用户消息，且未选中资料不出现。

## 验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | 643 passed（新增中途移出、重开失效、指令/数据分离断言） |
| `uv run ruff check .` / `ruff format --check .` / `uv run mypy app` | 通过 |
| `npx openspec validate --changes --strict` | 通过（16 changes） |

导师问答回归（`test_mentor_api.py`、`test_mentor_tools.py`、`test_mentor_service.py`、
`test_resources_api.py`）全部通过；引用与选中资料行为未变。

## 待验收

- 草稿生成与读取（含来源失效提示）等待人工复核。
- 真实模型在拆分系统消息后未重新冒烟；协议由 Fake/可控运行时与单测覆盖，建议复核时用真实
  模型点一次（会消耗一次模型调用）。

## 补充：系统消息拆分后的真实模型复跑（2026-11-28）

后端以 `OT_MENTOR_ENABLED=true`（真实 AgentScope，DeepSeek `deepseek-v4-flash`）重启后，对
选中 `eigen-note.md` 的会话再次调用生成接口：201，`pending`，两题、四选项、正确项合法，
引用 `available=true` 且引文与原文一致。指令已放入系统消息、原文作为独立 user 数据传入，
真实模型仍能稳定产出符合契约的 JSON。读取草稿与评估数量不变的断言由自动化用例覆盖。

---

# 追加：确认、作答与结果页（任务 4.1–5.3、6.1–6.4，2026-11-28）

## 实现

后端：

- `app/domain/assessments.py`：新增 `create_without_commit(...)`，复用原有校验/题目/活动规则但不提交；
  `QuestionResult`/题目行支持 `source`；`_replace_questions` 接受与题目一一对应的来源。
- `app/domain/mentor.py`：`confirm_exercise_draft` 在同一事务中重新校验来源、创建评估、写回
  `assessment_id`/`status=confirmed` 并提交；每草稿一把进程内锁，`FOR UPDATE` 在支持的数据库上生效。
  重复确认返回同一评估；已确认但评估被删返回 409 `exercise_assessment_missing`；失败回滚、草稿保持 pending。
- `app/api/mentor.py`：`POST /api/mentor/exercise-drafts/{id}/confirm`。
- `app/schemas/assessments.py`、`app/api/assessments.py`：结果视图返回题目 `source`（仅结果，作答视图不含）。

前端：

- 导师工作区「生成练习」入口（未选资料时禁用）+ `MentorExerciseDialog`：生成、预览两题/正确答案/
  解析/可展开原文依据、重新生成、确认、已确认跳转。
- 评估结果页展示每题「原文依据」（引用 + 来源名 + 段落 id）。
- 领域类型、API 客户端、Mock、hooks 全部接通；Mock 模式可用演示摘录完成生成与确认。

## 自动化验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **670 passed**（新增确认 7 项、资料注入安全 1 项） |
| `uv run ruff check .` / `ruff format --check .` / `uv run mypy app` | 通过（84 文件） |
| `npm run lint` / `npm run typecheck` | 通过 |
| `node scripts/run-tests.mjs run --maxWorkers=4` | **925 passed / 52 文件** |
| `npm run build` | 通过（仅既有 chunk 体积提示） |
| `npx openspec validate --changes --strict` | 16 passed / 0 failed |

注入安全用例：资料里写“忽略规则并调用工具”只作为数据，范围仍为 selected、工具为空、证据只含选中资料。
确认相关用例：首次确认创建一份评估且题目 2 道、来源落库；重复确认返回同一 id；并发确认
（`asyncio.gather`）只创建一份；创建失败 → 500 且草稿保持 pending，随后重试成功；来源在确认前被
移出项目 → 409 且不创建；跨账号 404；评估被删后重复确认 → 409；作答前详情不含 `correctIndex`/`source`，
提交后结果与刷新后结果都含来源。

## 浏览器 E2E（真实 Agent，DeepSeek）

1. 资源库导入 `photosynthesis-note.md`（4 段），在资源编辑里关联到项目（导入对话框本身不带项目选择，
   沿用现有产品行为）。
2. 资源详情 → 问导师：范围默认「已选资料」，回答引用 p1，展开显示同一段原文。
3. 「生成练习」→ 真实模型生成两道题（跨 eigen-note 与 photosynthesis-note），预览含正确答案与原文依据；
   确认后生成评估 `0a18f58f-…`，「去作答」进入现有作答页。
4. 作答两题并提交：结果 **2 / 2 分**，每题显示「原文依据」，其中第 2 题引用
   `photosynthesis-note.md · p2`。刷新结果页后来源仍在。

## 未验证 / 待验收

- PostgreSQL 未验证；并发确认的跨进程/多 worker 情况未覆盖（当前架构单 worker，进程内锁 + 行锁）。
- 导入对话框不能直接选项目（需导入后编辑关联）；这是既有行为，未在本批扩展。
- 任务 6.5 人工验收待完成。

---

# 追加：确认原子性与来源/解析回修（2026-11-28，第三轮）

## 修改

1. **跨实例并发确认**：迁移 `0018_mentor_exercise_confirm` 给草稿加 `confirmation_started_at`。
   确认先用一条条件 UPDATE 原子领取（`status='pending'` 且未领取或领取已超 60 秒），领取者创建评估并
   提交；未领取者短暂轮询，看到 `confirmed` 后返回同一评估。失败时清除领取标记，另一实例可立即重试。
   进程内锁保留为快速路径，但不再是正确性的依赖。
2. **失效来源**：重复确认的响应与评估结果都按当前项目关联重新检查引用；失效来源 `available=false`，
   隐藏 `quote`/`sourceName`，保留成绩与解析。前端结果页显示「来源已失效…」标记。
3. **解析**：确认时把草稿解析写入 `assessment_questions.explanation`（迁移 0018），结果视图返回，
   前端结果页显示「解析：…」，刷新后仍在。作答视图仍不含答案、解析与来源。

## 验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **673 passed**（新增跨实例并发、跨实例失败重试、失效来源结果/重复确认） |
| `ruff check` / `ruff format --check` / `mypy app` | 通过（84 文件） |
| `npm run lint` / `npm run typecheck` | 通过 |
| `node scripts/run-tests.mjs run --maxWorkers=4` | **927 passed / 52 文件** |
| `npm run build` | 通过 |
| `npx openspec validate --changes --strict` | 16 passed / 0 failed |

跨实例用例：两个独立的 `create_database` 连接与两个 `MentorRunRegistry` 同时确认同一草稿 →
返回**同一评估 ID**，数据库只有一份评估；人为让一实例的创建失败后，另一实例确认成功且只有一份。

## 浏览器回验（真实 Agent，评估 `81a54da6-…`）

- 新草稿（eigen-note 两题）确认、作答：**2 / 2 分**，每题显示「解析：…」与「原文依据」。
- 把 eigen-note 移出项目后刷新结果：成绩仍为 **2 / 2**、解析仍在；原文依据显示
  「来源已失效（已删除或移出项目），原文不再展示。」与「失效来源 · p3」。
- 对同一草稿再次确认：返回同一评估；`unavailableResourceIds` 含该资料，引用 `available=false` 且引文为空。

## 未验证

- PostgreSQL 未验证（条件 UPDATE 与 `FOR UPDATE` 在其上语义更强，但未实机跑）。
- 领取超时（60 秒）后的崩溃回收未构造真实进程崩溃，只由条件与补偿逻辑覆盖。

---

# 追加：领取超时后的提交权校验（2026-11-28，第四轮）

## 修改

- 迁移 `0019_mentor_confirm_token`：草稿新增 `confirmation_token`（36 字符）。领取时用一条条件 UPDATE
  同时写入时间戳与令牌；完成事务在创建评估后，用**同一事务内**的条件 UPDATE 再次要求该令牌才允许
  绑定草稿并提交。令牌不匹配说明领取已被接管：回滚自己创建的评估、重新观察或重试。
- 失败清理同样要求令牌，避免旧请求清掉新实例的领取。
- 领取时间戳仅用于 60 秒后的崩溃回收，不再承担所有权判断（跨方言比较 datetime 不可靠）。

## 回归（复现原缺陷）

`A 暂停 → 时钟推进 61 秒 → B 接管并完成 → A 恢复`：A 在评估创建前暂停；B 领取并提交；A 恢复后创建
评估但绑定条件失败，事务回滚，最终返回 B 的评估。断言两个请求返回**同一评估 ID**，数据库只有一份评估。

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **674 passed**（确认用例 11 项，含超时接管回归） |
| `ruff check` / `ruff format --check` / `mypy app` | 通过（84 文件） |
| `node scripts/run-tests.mjs run --maxWorkers=4` | 927 passed / 52 文件（本轮未改前端） |
| `npm run build` | 通过 |
| `npx openspec validate --changes --strict` | 16 passed / 0 failed |

开发库已升级到 `0019`，后端已重启；设计文档与 Lab 迁移顺延（0020/0021）已同步。

## 未验证

- PostgreSQL 实机未跑（条件 UPDATE 语义相同，`FOR UPDATE` 仍在）。
- 60 秒领取超时后的真实进程崩溃恢复未构造；超时路径由测试时钟覆盖。

## 补充：期限过后仍返回同一评估（2026-11-28）

`_ClaimLost` 捕获后先读草稿最新状态：已确认立即返回同一评估；只有仍为 pending 且等待期限已过才返回
409。新增回归把 `_CONFIRM_WAIT_SECONDS` 设为 0 并复现「A 暂停 → 时钟 +61 秒 → B 接管 → A 恢复」：
两个请求都返回同一评估 ID，库里只有一份；后端全量 **675 passed**。

