# Design

## Context

本设计基于 HEAD `57f5ce0` 的只读代码审计；动机与范围见 `proposal.md`。只交付审计、方案与 OpenSpec，不写产品代码、不调用真实模型或公网。

### 已验证事实（代码审计）

- 资料读取与段落身份：`ResourceTextService.load/segments/segment` 对 TXT/Markdown、文本 PDF 和网页快照按存储内容生成稳定段落 id（`pN`），并校验账号、项目关联与可读性（`backend/app/domain/resource_text.py:257`、`:358`、`:384`）。资源移出项目后段落接口不再展开（`backend/app/api/resources.py:310`）。
- 引用白名单：练习生成只把有界选段交给模型；`validate_exercise_output` 只接受被提供过的 `(resourceId, paragraphId)`，引文由服务端用所提供文本回填，不保存模型引文（`backend/app/domain/mentor_exercises.py:99`、`:223`）。
- 生成运行时：`AgentScopeRuntime.complete` 是无工具的一次性调用，默认 `max_tokens=1200`、90 秒（`backend/app/mentor/agentscope_runtime.py:201`）；返回值只有文本，没有 provider finish reason。
- 生成一致性：学习路径生成在事务外调用模型，完成后重新读取草稿并以 `version` 做 CAS（`backend/app/domain/learning_path_generation_service.py:30`）；目前没有数据库级 active run 领取或 fencing token。
- 练习草稿：`MentorExerciseDraftRow` 有 `origin`、`client_request_id`、status、confirmation token；`_claim_draft`/`_draft_row`/`_return_confirmed` 按 `origin` 过滤（`backend/app/domain/mentor.py:1668`、`:1799`），但 `_complete_confirmation` 只按 id/user 锁行（`:1697`），来源校验在 `_require_sources_still_linked` 中只检查资源仍属于项目（`:1905`），不认识书/章节。读书稿不能直接复用这些入口而不加隔离。
- 评估作答：创建时不返回正确答案；提交要求每题恰好一次，按正确性计分并保存答案，结果页才展示答案与解析（`backend/app/domain/assessments.py:336`、`:475`）。
- 引用可用性：评估结果/题库按“资源是否仍关联该账号的项目”隐藏 quote 与 sourceName（`backend/app/domain/source_access.py:21`）；没有“段落内容是否变化”的摘要检查。
- 项目删除：`ProjectService.delete_project` 显式删除项目关联、任务、知识结构、题库、评估、学习路径等，不能依赖 SQLite 外键级联（`backend/app/domain/projects.py:270`）。
- 知识结构：`KnowledgeChapterRow` 必须归属项目，节点只挂章节（`backend/app/models/knowledge.py:46`）；它是知识结构与掌握证据容器，不是学习书正文。
- 学习路径：草稿保存 goal/resources/steps、`version` 与 `steps_stale`（`backend/app/models/learning_path.py:34`），与学习书章节语义不同。
- 网页快照可读；网页快速练习明确不支持（仅 TXT/Markdown，`backend/app/domain/mentor.py:1460`）；导师练习草稿走统一资料读取，可用于网页。
- 阅读位置保存在 localStorage（`frontend/src/pages/reading/ReadingPage.tsx:27`），服务端无位置表。
- 项目页**现有六个页签**：概览/资源/知识结构/任务/评估/学习路径（`frontend/src/components/project/project-tabs.ts:8`）；导航使用 `overflow-x-auto`（`frontend/src/components/project/ProjectNav.tsx`），窄屏需实测。
- 已取消的 Lab 变更仍在 active 历史目录；其 DSL、Runtime 与合同不得作为本设计的依赖。

### 合理推断

- 一次性 `complete` 可用于章节正文生成；必须显式设置输出预算并以“输出不完整/超长”失败，不能把默认 1200 tokens 当作足够。
- 学习书适合作为项目页的单一入口；现有六页签之上新增“学习书”页签，窄屏横向滚动是否可用需实现时验证，必要时以概览卡片替代。
- 章节阅读位置先复用 localStorage 的账号/项目/书/章键；跨设备恢复不在首版承诺。

### 未验证

- 真实模型章节质量、长度稳定性、引用选择与截断行为；本变更不启动真实 Provider。
- PostgreSQL 上新增约束、锁序与双连接竞争；实现阶段需真实 PG 定向验证，不能只凭 SQLite。
- 多进程/多实例部署下的 fencing 与 stale 回收；设计给出数据库条件，实际部署保证需验证。
- 长章节移动端编辑体验与跨设备位置；需浏览器验收。

## Goals / Non-Goals

- 复用资料读取、引用校验、练习草稿、评估作答与删除边界，建立最小可维护的项目级学习书。
- 不新建题库、评估、导师、知识点或掌握度模型；不恢复实验室。
- 首版不提供图示、音视频、协作编辑、自动计划、跨项目书或通用编辑器。

## Decisions

### D1：首版一项目一书；生命周期显式

`learning_books.project_id` 唯一，表示首版限制；book 仍有独立 ID，未来多本不改变章节/运行的外键形状。首版提供显式 `DELETE /learning-books/{id}`（需 UI 二次确认）作为“重新开始”：删除书、章节、运行、预览与书练习草稿；已确认的独立评估、作答、题库条目和活动**保留**，与删除导师会话保留独立评估的既有语义一致。项目删除会按现有规则删除项目内评估等数据；资源删除不删除书。

### D2：独立存储与来源快照

新增 `learning_books`、`learning_book_chapters`、`learning_book_generation_runs`、`learning_book_chapter_previews`；不复用 `knowledge_chapters` 或学习路径步骤。书持久化 `selected_resource_ids`；每次生成在 run 中保存 `sources_snapshot`：资源 id、段落 id、source name、page、`text_sha256`、预算与截断信息。不保存模型提供的 quote；章节引用只存资源/段落/哈希/元数据。运行记录与预览不保存完整原始 prompt。

资料选择：确认大纲前可修改 `selected_resource_ids`；修改会递增来源版本并把现有大纲标记为需要重新审核，依赖旧资料的运行/预览不得静默沿用（active run 期间拒绝修改）。确认后首版固定；资源删除或移出项目时保留选择但标记来源失效，章节引用不可用。

### D3：大纲生命周期

大纲生成只允许在 `outline_draft`，且当前没有 active outline run。生成写入章节占位（`status=outline`，空正文）。草稿阶段可新增空白章、改标题、排序、删除空章；确认后仍允许新增空白章、改标题和排序，但**不得删除已有正文/预览的章节**，也不得把新章插到会改变已有章 id 的位置——重排只改变 `position`，章节 id 与正文保持稳定。所有结构操作使用 `outline_version` CAS，且 active outline run 期间一律 409。确认大纲需要 `expectedOutlineVersion` 且没有 active run；确认后不创建章节正文或评估。排序不依赖 `(book_id, position)` 唯一约束，服务端在一次事务内校验 position 是 0..n−1 的排列并按 `(position, created_at, id)` 排序；并发由 `outline_version` 拦截。含正文的章节不可删除；删除整本书是唯一的重置方式。确认前修改所选资料会把大纲标记为 stale 并要求重新审核/确认，不能静默沿用旧来源。

### D4：生成领取、超时与 fencing

- 运行表有 `claim_token`、`lease_expires_at`、`status`（`running|succeeded|failed|stale|superseded`）、`request_fingerprint`。
- 原子领取：在事务内写 run 并设置 `active_outline_book_id`（book id）或 `active_chapter_id`（chapter id）；两者均为可空唯一列，非空时保证每个 book 最多一个 active outline run、每个 chapter 最多一个 active chapter run，解除时置 NULL。两者作用域独立，不能互相占用。
- `request_fingerprint` = 用户 + 书 + 章节 + kind + 基准版本 + 选定资源 id 列表 + prompt/预算版本；**不包含运行时的当前来源哈希**。首次请求把 `sources_snapshot`（含哈希）写入 run；重放只用 request id + 该逻辑指纹匹配，返回首次 run 的身份与状态/结果，不按资料后来变化重新计算指纹，也不重新读取来源。重放返回引用内容前仍按**当前**权限与哈希过滤：资源已移出/删除或段落已变化时不返回旧 quote/sourceName。`(user_id, client_request_id)` 唯一。同 ID 同指纹重放返回现有 run（running/succeeded/failed 原样）；同 ID 不同指纹 409。
- 模型调用完成后若结果无法保存（fencing 失配、输出校验失败、来源失效），run 标记 failed/superseded 并保留错误；**不得静默再次调用模型**。用户重试必须是新请求，并提示再次生成可能产生费用。
- 模型调用在事务外；完成写入必须条件匹配 `id + claim_token + status=running + lease 未过期`，否则丢弃结果。新 run 开始或 stale 回收会递增 book/chapter 的 `generation_epoch` 并清空 active key；旧 worker 晚返回只能失配，不能写结果、释放新锁或覆盖状态。
- `lease_expires_at` 超时后，新请求用条件更新把旧 run 标记 `stale`（仅当 token 匹配），再领取新 run；崩溃的进程不会永久占锁。网络调用不承诺 exactly-once：模型可能已计费但结果被丢弃，这是显式限制。

### D5：预览与用户编辑的单一状态机

章节只保存一份已确认正文，生成结果先进入 `learning_book_chapter_previews`（`pending|confirmed|discarded|superseded`），不直接改章节。预览包含 `run_id`、`base_chapter_version`、正文、引用与来源快照摘要。每个章节最多一个 pending 预览（`active_chapter_id` 可空唯一）。流程：

- 生成成功且章节版本仍等于 `base_chapter_version` → pending 预览；版本已变 → 仍存 pending 预览并标记 `based_on_stale_version=true`，用户仍可查看该预览，但不能确认；界面提供“放弃并重新生成”。
- 用户编辑章节 → 章节 version+1；不触碰 pending 预览。
- 确认：显式携带 `previewId + expectedChapterVersion`；条件更新预览为 confirmed 且章节版本等于预览基准，原子替换正文/引用并把章节 version+1，同时记录 `confirmed_chapter_version` 与结果摘要。版本不符或预览已被取代 → 409，已存正文不变。
- 重复确认同一 preview：返回该预览记录的确认结果/版本，而不是读取当前章节（当前章节可能已被后续编辑），也不把它误称为最新正文。
- 放弃：条件把 pending 改为 discarded，幂等；章节不变。
- 第二次生成在 pending 预览存在时拒绝（409 先确认/放弃），避免多预览混淆。并发确认/放弃只有一个条件更新成功。

### D6：引用快照、变化检测与响应过滤

- 生成前在事务内校验书、项目、资源仍关联且可读，按预算读取段落并写 `sources_snapshot`（哈希）。模型只拿到这些段落文本。
- 模型输出只允许引用快照中的 `(resourceId, paragraphId)`；服务端不接受模型 quote。
- 所有返回书、章节、预览、运行结果和练习草稿的接口在服务端过滤：资源删除/移出项目 → `unavailable`；资源仍存在但当前段落哈希与快照不符 → `changed`。两种情况都不返回旧 quote/sourceName，也不把当前段落冒充为已核验原文。用户仍可单独打开当前资料段落，但界面明确“与生成时不同”。
- 章节正文可能包含模型对资料的复述；过滤引用不等于隐藏正文。界面区分“讲解正文 / 用户编辑 / 原文引用”，正文保留不代表引用仍可核验。
- 模型调用前、写预览前、确认前、练习确认前都重新授权并检查来源；项目删除或资源移出与这些操作竞争时，返回 404/409，不创建孤儿。保证方式见 D8 的项目优先锁协议。
- 哈希校验首版只用于学习书及其练习来源，不改造现有导师/阅读引用；复用练习能力时，书来源的 `textSha256` 必须贯穿草稿读取、确认与结果展示过滤。

### D7：练习隔离与复用

扩展 `mentor_exercise_drafts` 增加可空 `book_chapter_id`，origin `book`；新增书专属生成/查看/确认入口，所有查询必须同时匹配 `user_id + origin + book/chapter 归属`。导师/reading 旧接口不得读取或确认 book 草稿，反向亦然；`_complete_confirmation` 要在锁行后复核 origin 与书章节归属，`_require_sources_still_linked` 要接受书章节上下文并按章节引用白名单检查。

- 练习属于同一首版的后续切片：先验收大纲、章节、编辑与引用，再接入练习；完整首版验收必须包含一次真实作答，阅读切片完成不等于首版验收。
- 练习来源：章节当前已核验引用段落（重新读取并比对哈希），不从章节正文生成；无引用则拒绝并说明。书练习草稿、确认与结果显示都携带/校验 `textSha256`；既有导师/阅读引用不回溯改造。
- 生成复用 `validate_exercise_output`；确认复用条件领取与 `AssessmentService.create_without_commit`，不传知识点，不自动声称掌握。
- 预览阶段可看到草稿答案（审题者），创建评估后、提交前不返回答案；这是两个不同阶段，接口必须分开。
- 章节编辑/引用变化/删除与草稿确认并发：确认时重新校验书/章节/引用哈希；失效则 409，草稿保持 pending 或标记 failed；重复确认幂等，已删除评估返回稳定冲突。

### D8：资源级串行化 + 项目锁协议

锁序分两支，但不存在“先持项目锁再等资源行”的路径：

- 资源关联变更/删除：**resource row lock（PG 行锁/SQLite 写作锁，实现用 no-op UPDATE）→ project rows（按 id 升序）→ book → chapter → run/preview/draft → assessment**。
- 书/项目操作：**project row(s) → book → chapter → run/preview/draft → assessment**；项目删除不锁资源行，书操作也不锁资源行。

**零关联保护与不变量**：资源更新（带 project_ids）与删除必须先在原资源行上加锁，再读取关联。零关联资源此时也受资源行保护：删除先锁行则并发新增 B 的更新等待，删除提交后更新 404；更新先锁行并新增 B 则删除等待，随后读到 B 并锁定它。不能因为“当前项目集合为空”就认为无需锁定。

**资源行锁的获取方式**：用 `UPDATE resources SET updated_at = updated_at WHERE id = :id AND user_id = :user`（rowcount 必须为 1）作为跨 SQLite/PostgreSQL 的行锁：PG 上锁行，SQLite 上取得写事务锁；随后再 SELECT。避免 `FOR UPDATE` 在 SQLite 无语义。读操作（书、阅读）不加资源行锁。

**关联集合协议**（在资源行锁内）：

1. 资源行锁成功后，任何同资源的关联新增/删除都必须等待（更新/删除共享该行锁）。因此**加锁后关联集合不会再增加**；并发项目删除只会移除关联。
2. 读取当前关联，按 id 升序锁定仍存在的项目行；项目删除可能已移除部分关联，重读后丢弃已消失的项目（不追加新项目，因为新增已被资源行阻止）。
3. 若重读仍有未锁项目（说明有写入未遵守资源行协议），整体回滚并有界重试；耗尽返回可重试 409/503。
4. 资源删除在稳定集合上删除关联/资源；资源更新在稳定集合上替换 current+desired；锁合集为 current ∪ desired，desired 项目被并发删除时更新 404，不创建链接。
5. 重试使用新事务，最多 3 次、有界退避；不删除部分数据。

**角色与锁序审计**：

- 项目删除锁项目后删除该项目的关联，不锁资源行；资源变更持有资源行后等待项目锁，项目删除无需等待资源行，故不形成环。
- 书生成/确认/练习确认锁项目并重读来源；不锁资源行。资源删除持有资源行后等待同一项目，书先提交则删除后引用不可用，删除先提交则书 409。
- 同一资源的并发更新/删除由资源行串行化；不同资源共享项目时按项目 id 升序，不会互相等待资源行。
- 任何操作都不得在已持项目锁后申请资源行锁；实现前用静态审计与双连接测试验证。

**PostgreSQL 外键隐式锁**：`resource_projects` 对 resources/projects 均有 `ON DELETE CASCADE`；删除项目/资源时 FK 会隐式锁定并删除关联行。现有服务虽然先显式删除关联，但在 PG 上仍需把 FK 级联视为第二条加锁路径：项目删除持有项目锁后删除关联；资源删除持有资源行锁后删除关联；两条路径不能同时等待对方的父行。测试要验证显式删除与 FK 级联都不会留下孤儿，且两种提交顺序都无死锁。

**SQLite / PostgreSQL 边界**：

- SQLite：写事务整库串行；`FOR UPDATE` 无语义，依靠事务与条件更新；测试用事件控制交错，只证明协议逻辑，不证明行锁。
- PostgreSQL：READ COMMITTED + `SELECT ... FOR UPDATE` 资源行/项目行；加锁后的普通 SELECT 能看到已提交关联；未提交的关联变更必须由遵守协议的写入持有相应锁。状态迁移用条件 UPDATE + rowcount，不读改写。死锁/序列化失败仅在**整个事务回滚**时有界重试。
- 模型调用不属于数据库事务；锁重试不得重新调用模型。

**双连接测试矩阵（SQLite 条件交错 + 真实 PG 行锁）**：

- 零关联资源：删除先锁资源→并发更新到 B 等待→删除提交→更新 404；更新先锁资源→新增 B 提交→删除读到 B 并删除，零孤儿关联。
- 跨项目更新：资源已关联 A，更新同时关联 A+B；另连接删除 B/项目删除 B，验证等待、desired 项目缺失 404、最终关联无孤儿。
- 资源删除与项目删除交错：两种提交顺序；PG 显式删除关联与 FK 级联两条路径都验证无孤儿、无死锁。
- 资源更新与删除交错：同一资源行串行化；后到者等待或 404，不丢关联。
- 多项目资源排序锁与重试边界；耗尽返回可重试错误且无部分删除。
- 断言 `pg_blocking_pids` 真实等待、最终资源/关联/项目状态与零残留；SQLite 只作条件交错，不作 PG 证明。

- 项目删除：锁项目 → 删除 book 练习草稿 → 预览 → 运行 → 章节 → 书 → 既有任务/知识/题库/评估/路径清理。不承诺项目删除后仍能创建孤儿书。
- 书删除：删除书/章节/运行/预览/book 草稿；保留独立评估、作答、题库与活动。
- 章节删除：仅空章（无正文、无预览/运行）；含正文或预览的章节不可删。评估不因章节删除级联。
- 资源移除：书与正文保留，引用不可用；练习草稿确认时失败。
- 外键：新表对 project/book/chapter 建 FK（PG），SQLite 仍显式删除；迁移降级在有书/章节/run/预览/book 草稿时拒绝，非空数据不静默丢失，空数据可往返。

### D9：迁移与降级

新增表与 `mentor_exercise_drafts.book_chapter_id` 的迁移；FK、唯一约束（request id、active keys）、索引（user/project、book/position、chapter/status）。升级不新建业务数据。降级前检查书/章节/run/预览/book 草稿计数；存在则拒绝并给出导出/清理说明；为空则删除列/表并可再升级。SQLite 与 PG 迁移测试分别记录；PG 只做定向，不称全量。

### D10：预算、截断、恢复与观测

- 来源预算沿用练习量级作为**可配置初始值**（最多 5 份资源、每份 12 段、总 12k 字符），超限记录 `truncated` 并只使用截断后的白名单。
- 章节输出初始 `max_tokens=3000`、正文上限 6000 字符，均作为配置而非产品保证；实现时按实际 Runtime 超时与真实样本校准。输出不是完整 JSON、缺字段或超长即失败。`complete` 没有 finish reason，无法可靠区分“模型主动结束”和“被截断”，因此以结构校验失败为稳定信号，不把 1200 tokens 当保证。
- 运行保留初始上限 20 个 terminal run/章（可配置），但**不得清理**：非 terminal run、被 pending 预览引用的 run、**幂等窗口内所有可能被重放的 request 记录**（不是只保护最新 request id）、以及审计窗口内仍需展示的失败记录。受保护记录可超过软上限；只清理窗口外且不受保护的旧 terminal run。
- **幂等期限**：request id 重放只在配置的幂等窗口（初始 30 天，或到书删除为止，取较早者）内保证返回原 run；窗口内所有 request 记录受清理保护。窗口外记录清理后，同一 request id 可能再次触发模型调用，不能同时承诺无限期重放与不重复计费。界面与文档需说明这一点。
- 恢复：`GET book` 返回 active run 与 pending preview 摘要（或独立 GET）；刷新后可判断“生成中/待确认/失败”。lease 初始 120 秒、stale 阈值可配置，需结合实际 Runtime 超时与慢模型校准；若实现续租，必须用 token 条件更新 lease，仍不改变“网络调用非 exactly-once”。失败重试必须使用新 `client_request_id`，旧失败 run 保留为历史，不自动重试。
- 阅读位置键：`opentutor.learning-book-position.v1:<userId>:<projectId>:<bookId>`，保存 chapterId 与滚动锚点；缺失章节回退到第一章，再无章节回到大纲。仅同浏览器。

### D11：界面与入口

现有项目页六页签（`overview/resources/knowledge/tasks/assessments/learning-path`）。首版新增“学习书”第七页签，作为项目内**唯一**入口；保留现有横向滚动，不预先增加第二入口。390px 是否可发现、可点击、无横向页面溢出以真实浏览器结果为准；若不可用，需单独评审重新设计入口，不能在实现中悄悄增加概览卡片等重复入口。书页：

- 空：选资料、输目标；不可读资料显示原因。
- 大纲：加载/生成中/失败重试/新增空章/改标题/排序/删除空章/确认。
- 章节：阅读/编辑/保存冲突/生成中/失败/待确认预览（确认替换/放弃）/引用列表（展开、不可用或已变化）/练习草稿与确认。
- 刷新：恢复书、章节、active run/preview 状态与阅读位置。
- 桌面双栏（大纲/正文），390px 堆叠；不新增导师/阅读/练习的重复入口。

### 合理替代与不采用

- 不把学习书塞进 `knowledge_chapters`：会混淆知识结构与掌握证据。
- 不把章节做成学习路径 step：路径有 apply/stale/执行语义，书是阅读内容。
- 不用进程锁作为唯一生成互斥：改为数据库 active key + token；进程锁只可作优化。
- 不保存模型 quote：所有 quote 以服务端快照哈希/当前正文为准。

## Data model (proposed)

- `learning_books`: id, user_id, project_id unique, goal, status (`outline_draft|confirmed`), selected_resource_ids JSON, outline_version, generation_epoch, created_at, updated_at.
- `learning_book_chapters`: id, book_id, position, title, content, citations JSON, status (`outline|ready`), version, created_at, updated_at; order `(position, created_at, id)`.
- `learning_book_generation_runs`: id, user_id, book_id, chapter_id nullable, kind (`outline|chapter`), status, claim_token, lease_expires_at, request_fingerprint, client_request_id, base_outline_version, base_chapter_version, sources_snapshot JSON, result JSON, error_code, active_outline_book_id nullable unique, active_chapter_id nullable unique, created_at, updated_at; unique `(user_id, client_request_id)`.
- `learning_book_chapter_previews`: id, user_id, book_id, chapter_id, run_id unique, base_chapter_version, content, citations, sources_digest, status (`pending|confirmed|discarded|superseded`), confirmed_chapter_version nullable, result_digest nullable, active_chapter_id nullable unique, created_at, updated_at.
- `mentor_exercise_drafts`: add `book_chapter_id` nullable, index; origin `book`.

## API (proposed)

- `POST /api/learning-books`（projectId、goal、resourceIds）
- `GET /api/learning-books?projectId=`、`GET /api/learning-books/{id}`（含 active run/preview 摘要）
- `PATCH /api/learning-books/{id}`（goal、大纲标题/排序/增删空章、expectedOutlineVersion）
- `DELETE /api/learning-books/{id}`（显式删除书内容；独立评估保留）
- `POST /api/learning-books/{id}/outline/generate`（clientRequestId、expectedOutlineVersion）
- `POST /api/learning-books/{id}/outline/confirm`（expectedOutlineVersion）
- `POST /api/learning-books/{id}/chapters/{chapterId}/generate`（clientRequestId、expectedChapterVersion）
- `GET /api/learning-books/{id}/chapters/{chapterId}`、`PATCH .../{chapterId}`（title/content、expectedVersion）
- `POST /api/learning-books/{id}/chapters/{chapterId}/previews/{previewId}/confirm|discard`（confirm 带 expectedChapterVersion）
- `POST /api/learning-books/{id}/chapters/{chapterId}/practice-drafts`、`GET /api/learning-books/exercise-drafts/{id}`、`POST .../{id}/confirm`
- 引用展开复用 `GET /api/resources/{resourceId}/segments/{paragraphId}?projectId=`；服务端返回当前段落并标注与快照是否一致。

## State machine

Book: 无 → `outline_draft`（大纲生成/编辑/改资料）→ `confirmed`（可新增空章、改标题、排序；不可删除含正文/预览章节）。章节：`outline` → 生成 run（running）→ pending 预览 → 确认 → `ready`；失败/超时 → run failed/stale，章节不变；`ready` + 用户编辑 → version+1；生成完成而版本已变 → pending 预览标记 stale-based，可查看但确认 409。

## UI states

- 空/不可读资料/加载失败。
- 大纲加载、生成中、失败重试、编辑冲突、确认中。
- 章节阅读、编辑保存冲突、生成中、失败、待确认预览、引用展开/不可用/已变化。
- 练习草稿预览、确认、评估创建后跳转作答。
- 刷新恢复与 390px。

## Verification approach

1. 后端单元：来源预算/快照哈希、输出校验、引用白名单、request fingerprint、fencing/epoch、预览状态机、练习 origin/章节归属、删除与降级。
2. API 集成（Fake/ScriptedRuntime）：大纲→确认→章节→编辑→引用→练习→刷新；无效输出、模型失败、超时/stale、旧 worker 晚返回、生成中编辑、并发确认/放弃、第二次生成、重复 request id、资源变化/移出、项目删除与书删除、跨账号/跨 origin。
3. 并发：SQLite 事件控制交错；真实 PostgreSQL 双连接运行 D8 的矩阵（删除读 A→并发新增 B→B 上生成/确认，B>A 与 B<A；书先锁/删除先锁；资源更新/删除、项目删除/资源删除），以 `pg_blocking_pids` 断言等待，记录为定向而非 PG 全量。
4. 前端组件：状态机、编辑冲突、预览确认、引用变化、练习、390px。
5. Playwright（隔离 SQLite + ScriptedRuntime）：完整链路与刷新；不调用真实 Provider、不抓公网。
6. 未验证项：真实章节质量、PG 全量、跨设备位置、多进程部署。

## Open Questions / product decisions

1. 锁重试耗尽时返回 409 还是 503（两者都可重试）；重试 3 次与退避已定，仅需确定对外错误码与文案。
2. 幂等窗口初始 30 天是否合适；窗口外同一 request id 可能再次调用模型，需产品接受该边界。
3. 是否实现 lease 续租（token 条件更新）；若不续租，lease 必须大于 Runtime 超时，慢模型/重试策略需校准。
4. 预算初始值（3000 tokens / 6000 字符 / 运行保留 20）需结合真实 Runtime 与样本校准。
5. 引用“已变化”对照界面的文案与操作（打开当前段落但不称原文）需可用性验证。
