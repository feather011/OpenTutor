# 互动学习书首版：审计与设计验证记录

日期：2026-12-09
基线：HEAD `57f5ce0`；工作区仅有既有未跟踪资料。
范围：只做只读代码审计与 OpenSpec 设计，不写产品代码，不启动真实模型或公网抓取。

## 实际执行的检查

| 检查 | 结果 |
| --- | --- |
| `git log -1` / `git status --short` | HEAD `57f5ce0`；无未提交修改，仅有既有未跟踪目录 |
| `openspec list --json` | 设计前只有两个已取消 Lab 变更；无重叠的进行中变更 |
| `openspec new change interactive-learning-book-v1` | 创建成功 |
| `openspec validate --all --strict` | 41 passed，0 failed（归档前 40 + 本设计变更） |

未运行：后端/前端测试、Playwright、真实 Provider、公网抓取。原因：本任务只交付审计与设计，
且未修改产品代码；这些检查留到实现阶段。

## 代码审计事实（路径）

- 资料读取/段落：`backend/app/domain/resource_text.py:257`（load）、`:358`（segments）、`:384`（segment）；
  TXT/Markdown/文本 PDF/网页快照；段落 id `pN`；项目关联与可读性检查。
- 段落展开：`backend/app/api/resources.py:310` 要求 `projectId`，资源移出项目后不展开。
- 练习来源与校验：`backend/app/domain/mentor_exercises.py:99`（有界选段）、`:223`
  （白名单 + 服务端回填 quote，模型引文不落库）。
- 生成运行时：`backend/app/mentor/agentscope_runtime.py:201`（无工具 complete，默认 1200 tokens/90s）。
- 生成一致性模式：`backend/app/domain/learning_path_generation_service.py:30`（事务外调用，重读 CAS）。
- 练习草稿：`backend/app/models/mentor.py:144`；确认条件领取 `backend/app/domain/mentor.py:1621`；
  创建评估不传知识点 `:1737`。
- 评估作答：`backend/app/domain/assessments.py:336`（创建）、`:475`（提交、评分、答案隐藏）。
- 引用可用性：`backend/app/domain/source_access.py:21`（资源不在项目时隐藏 quote/sourceName）。
- 项目删除：`backend/app/domain/projects.py:270`（显式清理，SQLite 不依赖外键级联）。
- 知识结构：`backend/app/models/knowledge.py:46`（章节/节点，属于掌握结构）。
- 学习路径：`backend/app/models/learning_path.py:34`（goal/steps/version/stale）。
- 网页快照可读；网页快速练习明确不支持：`backend/app/domain/mentor.py:1460`（仅 TXT/Markdown）。
- 阅读位置：`frontend/src/pages/reading/ReadingPage.tsx:27`（localStorage）。
- 项目页签：`frontend/src/pages/projects/ProjectDetailPage.tsx:61`（五页签）。

## 设计产物

- `openspec/changes/interactive-learning-book-v1/proposal.md`
- `openspec/changes/interactive-learning-book-v1/design.md`
- `openspec/changes/interactive-learning-book-v1/specs/learning-book/spec.md`
- `openspec/changes/interactive-learning-book-v1/tasks.md`

## 未验证与限制

- 真实模型生成章节正文的质量、长度稳定性与引用选择：未调用。
- PostgreSQL 上新表/删除路径：未验证；设计只承诺 SQLite 实现验证，PG 另行定向。
- 多进程生成并发：现有代码有进程锁与数据库条件更新，实际部署保证未验证。
- 长章节移动端体验、跨设备阅读位置：未验证。
- 已取消的交互实验室未恢复、未依赖；检索评测资产未改动。

## 2026-12-09 — 复核回修（设计修订 2，未写代码、未调用模型）

基线：`57f5ce0`。根据 `codex-review-followup.md` 重做静态审计并修订 proposal/design/spec/tasks；
设计评审任务仍未勾选。

### 重新核对的事实

- 项目页实际有**六个**页签：`overview/resources/knowledge/tasks/assessments/learning-path`
  （`frontend/src/components/project/project-tabs.ts:8`）；`ProjectNav` 使用 `overflow-x-auto`。
  前一版“五个页签”的说法已更正。
- 练习草稿的 origin 过滤存在于 `_claim_draft`、`_draft_row`、`_return_confirmed`
  （`backend/app/domain/mentor.py:1668`、`:1799`、`:1814`）；`_complete_confirmation` 只按
  id/user 锁行（`:1697`），`_require_sources_still_linked` 只检查资源仍属项目（`:1905`），
  不认识书/章节；设计已要求补 origin 与书章节复核。
- 现有生成没有数据库 active run 领取或 fencing token；学习路径只做版本 CAS
  （`learning_path_generation_service.py:30`）。设计新增 active 唯一列、claim token、lease、
  generation epoch 与 request fingerprint。
- `ResourceTextService` 提供稳定段落与项目校验，但没有“生成时段落哈希”；设计新增来源快照
  `text_sha256`，所有响应过滤未关联/哈希变化来源（`resource_text.py:257`、`source_access.py:21`）。
- 评估创建/提交的答案隐藏、评分、知识点默认为空已核实（`assessments.py:336`、`:475`、
  `mentor.py:1737`）；练习来源校验目前只按资源归属，设计要求按章节引用与哈希复核。
- 未发现既有 book/chapter 表；`knowledge_chapters` 与 learning path step 语义不同
  （`models/knowledge.py:46`、`models/learning_path.py:34`）。

### 设计修订要点

- 一书一项目 + 显式删除/重新开始；删除书保留独立评估/作答/题库/活动。
- 大纲增删空章/改标题/排序；确认后结构锁定；删除含正文/预览章节保护。
- 数据库原子领取（outline 每 book、chapter 每 chapter 各自 active 唯一）、token/lease/epoch/
  request fingerprint；旧 worker 不得写入或释放新锁；网络调用非 exactly-once。
- 预览独立表与版本状态机；确认携带 preview id + 当前章节版本；编辑后确认 409；放弃/重复/
  并发有确定结果；pending 存在时第二次生成 409。
- 来源快照/哈希、引用变化检测、所有响应过滤；正文保留不等于隐藏源内容。
- book origin 练习隔离与跨 origin 测试；练习基于当前已核验引用，不从正文生成。
- 锁序 project→book→chapter→run/preview/draft→assessment；项目/书/章节/资源删除边界；
  迁移降级拒绝非空书数据。
- 运行预算/截断、terminal run 上限、刷新恢复 active run/preview、位置键与缺失章节回退。

### 实际执行的校验

| 命令 | 结果 |
| --- | --- |
| `openspec validate interactive-learning-book-v1 --strict` | valid |
| `openspec validate --all --strict` | 41 passed，0 failed |

未运行：产品测试、Playwright、真实 Provider、公网抓取。任务 1.x（设计评审）保持未勾选；
实现任务全部未开始。仍未提交（任务未要求提交）。

## 2026-12-09 — 复核回修（设计修订 3，未写代码、未调用模型）

基线：`57f5ce0`。按 Codex 复核与用户八项决定回修；设计评审任务仍未勾选。

### 追加审计

- `ResourceService.delete`（`resources.py:492`）当前直接删除资源与关联，**没有**先锁项目；
  `ResourceService.update` 在替换项目关联时已对 current+new 项目按 id 排序加锁（`:458`），
  创建带项目时也锁项目（`:364`）。设计新增：删除前按 id 排序锁定所有关联项目，与书操作共享
  project-first 锁序；多项目排序锁与死锁风险需实现前审计。
- 项目删除、资源更新/删除、书生成/确认的锁序因此统一为 project(s)→book→chapter→run/preview/draft
  →resource/assessment；SQLite 与真实 PG 双连接分别验证两种提交顺序。
- 现有 preview/run 不存在；设计新增 preview 独立表、confirmed_chapter_version 与结果摘要，
  重复确认返回该次记录，不读后来编辑的章节。
- request fingerprint 不含运行时哈希，重放使用首次来源快照，避免资料变化导致同一请求无法稳定重放。

### 用户决定落实

1. 来源竞争：资源删除加入项目优先锁协议；书操作提交前复核；双连接验证。
2. 预览版本：编辑后旧预览可查看不可确认，提供“放弃并重新生成”。
3. 大纲确认后：允许新增空章、改标题、排序；含正文/预览章节不可删除；章节 id/正文稳定。
4. 删除边界：删除书保留独立评估/作答/题库/活动；项目删除沿用既有规则。
5. 练习：同一首版后续切片；完整验收必须包含一次真实作答。
6. 哈希：只用于学习书及书练习来源，贯穿草稿/确认/结果；不改造既有 mentor/reading 引用。
7. 预算/保留：3000 tokens、6000 字符、20 条 run、120 秒 lease 为可配置初始值；清理保护
   重放、待审预览与审计记录。
8. 入口：项目内唯一“学习书”页签；保留横向滚动，390px 必须验证，不预先增加第二入口。

### 实际执行的校验

| 命令 | 结果 |
| --- | --- |
| `openspec validate interactive-learning-book-v1 --strict` | valid |
| `openspec validate --all --strict` | 41 passed，0 failed |

未运行产品测试、Playwright、真实 Provider、公网抓取。实现任务未开始；文件未提交。

## 2026-12-09 — 复核回修（设计修订 4，未写代码、未调用模型）

基线：`57f5ce0`。按 Codex 指出的“读关联→加锁”竞争与五项决定回修；设计评审仍未勾选。

### 锁协议的关键修正

- 不能信任加锁前读到的关联集合：资源原本只关联 A，另一请求新增 B 并提交后，仅锁 A 不足。
- 协议改为“锁定候选项目→加锁后重读关联→未覆盖则安全重试”：只在新增 id 全部高于已锁最大 id 时
  补锁；出现更低 id 则整体回滚重试，禁止在高 id 锁之后追加低 id 锁。重试有上限，耗尽返回稳定
  冲突/繁忙，不删除任何数据。
- 资源删除、资源更新（current+desired）、项目删除、书生成/确认/练习确认共享 project-first 锁序；
  项目删除只锁自己的项目，书操作锁同一项目；PG 使用 READ COMMITTED + `SELECT FOR UPDATE`，
  SQLite 整库写锁。协议是服务层约束，需双连接证明。
- PostgreSQL 矩阵新增“删除读到 A→并发新增 B→书在 B 操作”：B>A 补锁删除后书失败/引用不可用；
  B<A 回滚重试；另含书先锁/删除先锁、资源更新与删除、项目删除与资源删除、多项目排序锁与
  重试耗尽。SQLite 只作条件交错证据，不冒充 PG。

### 五项决定

1. 资料选择：确认大纲前可改；修改使大纲 stale、依赖旧资料的运行/结果失效并需重新审核；
   active run 期间拒绝修改；确认后固定；资源删除/移出显示失效。
2. 引用已变化：允许打开当前段落对照，明确标注“与生成时不同”，不得当作已核验原文。
3. 入口：项目内唯一“学习书”页签；保留横向滚动，390px 以真实浏览器结果决定是否重新设计，
   不预先增加第二入口。
4. 预算/lease：可配置初始值；与 Runtime 超时、慢模型与续租策略一起验证；一次调用超时/租约
   不构成 exactly-once 保证。
5. 运行保留：增加可配置幂等窗口（初始 30 天）；窗口外清理后同一 request id 可能再次调用模型，
   不能同时承诺无限期重放与不重复。

### 其他修正

- 状态机删除“confirmed 后结构锁定”，改为可新增空章、改标题、排序，不可删除含正文/预览章节。
- preview 记录确认版本与结果摘要；重复确认返回该次记录，不读后来编辑的当前正文。

### 实际执行的校验

| 命令 | 结果 |
| --- | --- |
| `openspec validate interactive-learning-book-v1 --strict` | valid |
| `openspec validate --all --strict` | 41 passed，0 failed |

未运行产品测试、Playwright、真实 Provider、公网抓取；未验证数据库并发。实现任务 0/50，设计评审
未勾选；文件未提交。

## 2026-12-09 — 复核回修（设计修订 5，未写代码、未调用模型）

基线：`57f5ce0`。处理零关联竞争、隔离/重试边界、重放过滤、幂等窗口对齐与不静默重调模型。

### 零关联资源保护

- 新增资源级串行化：所有资源关联变更/删除必须先锁资源行，**即使当前零关联**；再按
  id 升序锁项目、加锁后重读。零关联时删除先锁行，并发新增 B 等待；删除提交后更新 404；
  更新先锁行并新增 B，则删除等待后读到 B 并锁定。
- 锁序分两支：资源变更 resource→projects→book…；书/项目操作 project→book…。任何操作不得
  先持项目锁再申请资源行，避免环；项目删除不锁资源行，书操作不锁资源行。
- 资源更新/删除、项目删除、书生成/确认/练习确认纳入同一协议；重试 3 次、有界退避，耗尽返回
  可重试 409/503，不删除部分数据。

### SQLite / PostgreSQL 边界

- SQLite：写事务整库串行，`FOR UPDATE` 无行语义；事件控制交错只证明协议逻辑。
- PG：READ COMMITTED + 资源行/项目行 `SELECT FOR UPDATE`；加锁后普通 SELECT 读取已提交关联；
  状态迁移用条件 UPDATE + rowcount；死锁/序列化失败整事务回滚重试，不重复模型调用。

### 重放与来源过滤

- 重放返回首次 run 身份/状态，但引用内容仍按**当前**权限与哈希过滤；资料移出/变化时不返回
  旧 quote/sourceName，不因重放承诺暴露后来失效原文。

### 保留与幂等窗口

- 30 天幂等窗口内**所有请求记录**受清理保护，不只最新 request id；待审预览与非终态 run 也保护。
  窗口外清理后同一 id 可能新调用模型，不承诺无限期重放。

### 模型调用

- 模型完成后结果无法保存（fencing 失配/校验失败/来源失效）时标记 failed/superseded，不静默重调；
  用户重试必须新 request id，并提示可能再次计费。

### 测试矩阵

- PG 双连接新增：零关联并发新增 B；删除 A→新增 B→书在 B；项目删除交错；书先提交/资源先删除；
  资源更新/删除、项目删除/资源删除两种顺序；`pg_blocking_pids` 真实等待、最终关联/书/预览/评估
  状态与零孤儿。SQLite 只作条件交错。

### 实际执行的校验

| 命令 | 结果 |
| --- | --- |
| `openspec validate interactive-learning-book-v1 --strict` | valid |
| `openspec validate --all --strict` | 41 passed，0 failed |

未运行产品测试、Playwright、真实 Provider、公网抓取，也未验证数据库并发；实现任务 0/51，设计评审
未勾选；文件未提交。

## 2026-12-09 — 资源关联/删除锁协议切片（实现与验证）

范围：只实现资源关联/删除锁协议，不实现学习书页面或模型生成。
代码：`backend/app/domain/resources.py`（资源行锁、项目锁/重读、3 次重试、503 可重试）、
新增 `tests/test_resource_link_locks.py`、`tests/test_resource_link_locks_postgres.py`。

### 实现要点

- 资源关联更新/删除先执行 `UPDATE resources SET updated_at = updated_at WHERE id/user`（rowcount=1）
  作为跨 SQLite/PG 的资源行锁；零关联也不跳过。
- 之后按 id 升序锁项目并重读关联；资源行锁保证加锁后不会新增关联，项目删除只会减少；
  项目缺失或出现未锁项目时整体回滚重试。
- 更新锁 current∪desired；desired 项目被删除返回 404；删除清理关联/节点关联/资源。
- SQLite 的 `database is locked` 按有界重试处理；重试耗尽返回 `resource_links_busy` 503，
  不删除部分数据。
- 项目删除保持 project-first，不锁资源行；书操作未实现。

### 实际命令与结果

SQLite 定向：

| 命令 | 结果 |
| --- | --- |
| `uv run pytest tests/test_resource_link_locks.py -q` | 8 passed |
| `uv run pytest tests/test_resources_api.py tests/test_projects_api.py tests/test_projects_service.py tests/test_projects_delete.py tests/test_project_relations.py tests/test_project_transactions.py tests/test_resource_link_locks.py -q` | 101 passed |
| `uv run pytest tests -q` | **934 collected，922 passed，12 skipped**（exit 0；3 项既有跳过 + 9 项 PG 定向在无 `OT_TEST_POSTGRES_URL` 时跳过） |
| `uv run ruff check .` / `ruff format --check .` / `mypy app tests` | 通过（227 files；188 source files） |

PostgreSQL 18 定向（临时容器 `opentutor-v2-pg-linklocks`，每例独立库，迁移 head）：

| 命令 | 结果 |
| --- | --- |
| `OT_TEST_POSTGRES_URL=postgresql://... uv run pytest tests/test_resource_link_locks_postgres.py -q` | **9 passed** |

覆盖：零关联删除先锁→并发新增 B `pg_blocking_pids` 等待→删除后更新 404；新增先锁→删除等待→删除移除新关联；
删除读 A→并发新增 A+B→删除先提交、更新 404；资源删除持项目锁→项目删除等待；**项目删除先持锁→资源删除等待→项目删除提交**，断言资源/关联为 0、项目与资源删除活动各 1；项目删除后资源删除；
A 删除后更新到有效未关联 B；跨项目更新 desired 项目已删除 404；PG FK 级联删除关联无孤儿。最终资源/关联计数为 0，
无死锁或超时。

### 未验证 / 边界

- 学习书页面、书操作在 B 的锁等待矩阵尚未实现；9.6 保留未完成。
- SQLite 只证明协议逻辑与条件交错，真实行锁等待由 PG 定向证明；不是 PG 全量。
- 未运行前端/Playwright（本切片无前端）；设计评审任务仍未勾选，不将整体设计标为通过。
- 临时 PG 容器 `opentutor-v2-pg-linklocks` 已删除，容器内无 `opentutor_test_%` 残留库；未 push/merge。

## 2026-12-09 — 资源锁切片回修（目标项目存在性、项目删除先行、409）

按复核意见修正：

- `_lock_link_set` 的 404 判定改为查询 **desired 项目行是否存在且属于该用户**，不再用“是否已关联”判断。
  资源原关联 A、目标有效但未关联 B：A 并发删除先提交后，更新重试并正确关联 B；B 真被删除才 404。
- 重试耗尽状态从 503 改为**可重试 409**（`resource_links_busy`），与既有可重试冲突契约对齐。
- 新增 SQLite 用例：A 删除后更新到未关联 B 成功；B 删除后更新 404 且原关联不变。
- 新增 PostgreSQL 用例：项目删除先持有项目锁 → 资源删除等待（`pg_blocking_pids`）→ 项目删除提交 →
  资源删除完成；断言资源/关联为 0，项目删除活动与资源删除活动各 1。另测 A 删除后更新到 B。
- PostgreSQL 定向现 **9 passed**（前 7 + 2）；临时容器已删除，容器内无 `opentutor_test_%` 残留库。

最终全量：**935 collected，922 passed，13 skipped**（3 既有 + 10 PG 无 env 跳过）。

## 2026-12-09 — 资源锁重试可观察性与 PG 交错补测

- 新增 PG 用例：资源关联 A，更新请求读取 A 后在 `_lock_link_set` 前暂停；另一连接删除 A 并提交；
  恢复后锁 A 失败、desired B 存在，事务重试并最终关联 B。以 `_lock_link_set` 调用次数
  `>= 2` 及最终关联 `{B}` 证明确实重试，而非顺序调用两个服务。
- 保留“B 真被删除 → 404、原关联不变”的 SQLite 用例。
- SQLite 定向 8 passed；资源/项目定向 101 passed；PostgreSQL 定向 **10 passed**（新增重试用例）。
- `ruff check` / `format --check` / `mypy` 通过。
- 临时 PG 容器已删除，容器内无 `opentutor_test_%` 残留库；未 push/merge。

## 2026-12-09 — 第 2 组：学习书数据模型与迁移

范围：书、章节、生成运行、待审预览模型与迁移；练习草稿新增可空 `book_chapter_id`；不实现模型调用、页面或书练习流程。

### 实现

- 新增 `app/models/learning_book.py`：`LearningBookRow`（project 唯一）、`LearningBookChapterRow`、
  `LearningBookGenerationRunRow`（active outline/chapter 可空唯一、user+client_request_id 唯一）、
  `LearningBookChapterPreviewRow`（run 唯一、pending chapter 可空唯一）。
- 迁移 `0037_learning_books`：建表/索引/FK；SQLite 用 batch 为 `mentor_exercise_drafts` 增加
  `book_chapter_id` 与 FK/索引，PG 用 ALTER + FK；降级在任一书/章节/run/预览/book 草稿存在时拒绝，
  空数据可往返。
- 练习草稿 origin 审计：claim/draft/return 按 origin 过滤；`_complete_confirmation` 尚未复核；
  现有唯一约束为 user+client_request_id 全局共享，书请求 ID 必须全局唯一；后续书练习入口需补
  origin/章节校验。

### 测试

| 命令 | 结果 |
| --- | --- |
| `uv run pytest tests/test_migrations.py -q` | **48 passed**（含新表/唯一约束/降级拒绝/空库往返/旧草稿兼容） |
| `uv run pytest tests/test_learning_books_postgres.py -q`（临时 PG 18，端口 15440） | **3 passed**（迁移/唯一约束/降级保护/旧 draft 与空库往返） |
| 迁移+导师练习定向 | 99 passed |
| `ruff check .` / `format --check .` / `mypy app tests` | 通过（230 files；190 source files） |

PG 临时容器 `opentutor-v2-pg-books` 已删除，无 `opentutor_test_%` 残留库；未动现有容器。

### 边界与 note

- 本地开发库 `backend/var/opentutor.db` 曾被误用无 URL 的 alembic 升级到 0037；随即 downgrade
  回 0036（当时书表为空），未删除业务数据。后续迁移测试均使用临时库。
- 未实现模型调用、学习书页面、书练习；设计评审任务仍未勾选，整体设计未验收。
最终全量：**946 collected，928 passed，18 skipped**（3 既有 + 10 资源锁 PG + 5 学习书 PG，无 env 跳过）。

## 2026-12-09 — 0037 降级保护补强（origin 与 book_chapter_id）

- 迁移降级检查改为 `book_chapter_id IS NOT NULL OR origin = 'book'`：任一条件都拒绝降级。
- SQLite 新增两测：`origin='book'` 且无章节的草稿阻止降级；普通 origin 但 `book_chapter_id` 非空的草稿阻止降级；
  均断言版本仍为 0037、表仍在、记录字段原样。普通 mentor/reading 草稿（两者均为空）仍可正常往返。
- PostgreSQL 新增两测：book-origin 草稿、真实 book/chapter + 关联草稿；同样断言拒绝后版本、记录与书表保持原样。
  PG 因外键，关联草稿测试同时存在书数据，不能单独隔离列条件；SQLite 用缺失章节 id 隔离验证。
- 结果：`tests/test_migrations.py` **50 passed**；`tests/test_learning_books_postgres.py` **5 passed**
  （临时 PG 18，端口 15440）。
- 普通旧草稿往返测试保留并通过。
- 首次全量恰逢日期跨午夜，4 个 suggestion 测试因 `TODAY` 在导入时固定、服务端已到次日而把 `task_due` 变成 `task_overdue`；隔离复跑通过，随后全量重跑 **946 collected / 928 passed / 18 skipped**。这是测试对日期的既有敏感性，非本次迁移逻辑回归。

## 2026-12-10 — 资料选择、来源快照与引用过滤（3.1–3.3 可独立部分）

- 新增 `outline_stale` 列与迁移 `0038_learning_book_outline_stale`；已有书时拒绝降级，空数据可往返。
- 新增 `app/domain/learning_book_sources.py`：
  - `build_source_snapshot` 复用 `ResourceTextService`，按项目校验资料，限制 5 份/每份 12 段/12k 字符，
    记录每段 `text_sha256`、页码、来源与截断/不可读信息；不把模型 quote 写入快照。
  - `canonicalize_citations` 只接受快照内 `(resourceId, paragraphId)`，服务端回填哈希/来源，忽略模型 quote。
  - `filter_book_citations` 重新读取当前段落：未关联/删除/不可读 → unavailable，哈希不符 → changed；
    两种状态都不返回 quote/sourceName；匹配才返回当前正文。
  - `LearningBookSourceService.select_resources` 仅允许 outline_draft，确认后返回 409；修改会使
    `outline_stale=true` 并递增 `outline_version`；重复相同选择不递增；不可读/跨项目资料拒绝。
- 固定夹具测试：两级资料/段落、预算截断、缺资源、有效/非法引用、模型伪造 quote、
  资源移出、删除、正文变化、确认前修改失效、确认后锁定、跨项目/跨账号。
- 结果：`tests/test_migrations.py` 50 passed；`tests/test_learning_book_sources.py` **6 passed**；
  PG 迁移 `tests/test_learning_books_postgres.py` **5 passed**（端口 15440，容器已删除）。
- 3.3 的练习响应过滤与生成/确认入口并发复核留待入口接通；任务未勾选。
- 静态检查通过；全量 **952 collected，934 passed，18 skipped**（exit 0）。

## 2026-12-10 — 大纲生成、结构编辑与确认（4.1、4.3）

- 新增 `app/domain/learning_book_outline.py`：
  - `LearningBookOutlineService.generate_outline`：先锁项目→书，校验 outline 草稿/版本，生成有界来源快照，
    按 user+client_request_id 做请求幂等；同 ID 成功重放返回当前书且不再次调用模型，同 ID 不同输入 409；
    active outline run（lease 未过期）409，过期 lease 标记 stale 后由新请求接替；递增 generation_epoch。
  - 模型调用在事务外；结果落库前重新锁项目/书，校验 claim token、run 仍 running、状态仍草稿且
    outline_version 未变；否则标记 superseded/冲突，旧 worker 不覆盖新大纲。
  - 输出严格校验：JSON、status=ok、1–20 章、标题非空且唯一、标题/摘要长度；失败列 failed + error_code，
    不创建章节、不递增 outline_version。
  - 章节结构：新增空章（任意位置）、改标题、整表排序（必须包含全部章节）、删除空章；均以
    outline_version 为 CAS，active outline run 期间 409；确认后仍允许新增空章/改名/排序/删除空章，
    但含正文或非 outline 状态的章节不可删除。
  - `confirm_outline`：仅草稿可确认，校验版本、outline_stale、active run 与至少一章；重复确认幂等。
- 测试 `tests/test_learning_book_outline.py`（7 passed）：生成占位/版本递增/outline_stale 清除、
  同 ID 重放不重复调用、过期版本不调用模型、无效输出 failed 无副作用、active/过期 run、
  确认版本与重复确认、确认后结构编辑、正文保护与删除后重排；并断言未创建任务/评估/知识点/计划。
- 未实现：预览/待审章节删除校验（待预览切片）、来源内容变化后生成前重新授权（3.4）。
- 静态检查：`ruff check .`、`ruff format --check .`（235 files）、`mypy app tests`（194 source files）通过；
  全量 `uv run pytest -q` **959 collected / 941 passed / 18 skipped**（exit 0）。

## 2026-12-10 — 章节生成、预览、编辑、删除、练习与界面（切片）

### 后端

- 章节生成：`app/domain/learning_book_chapters.py` 实现 claim/lease/token、fingerprint（用户/书/章节/基准版本/资源/prompt 版本）、
  同 ID 重放、active 唯一、stale 回收、模型调用事务外、落库前重新校验章节版本与来源哈希；输出严格校验
  JSON/正文 ≤6000 字符/引用 ≤20 且只接受快照段落；失败/超时/取消记录 failed + 稳定 error_code，不保存预览。
- 预览状态机：生成只写 pending preview；确认需 previewId + expectedChapterVersion，事务内重读哈希并原子替换正文/引用、
  版本 +1、记录 confirmed version/result digest；重复确认返回记录结果；版本变化 409；放弃幂等；pending 时第二次生成 409；
  含正文/非 outline/待审预览的章节不可删除。待审预览基于旧版本时标记 staleBased 且不可确认。
- 读取过滤：章节/预览引用统一经 `filter_book_citations`；未关联/删除→unavailable，哈希变化→changed，均不回旧 quote。
- 运行清理：仅删除窗口外、无任何预览引用、非 running 的 terminal run；窗口内所有 request 记录保留。
- 删除：项目删除显式清理书/章节/run/预览/book 草稿；书删除保留独立评估/作答/题库/活动；资源删除/移出保留正文、引用不可用。
- 书练习：`app/domain/learning_book_practice.py` 以 origin=book + book_chapter_id 隔离；来源为章节当前已核验引用并携带
  textSha256；确认复用 `validate_exercise_output`/评估创建，并在确认事务内重新校验章节归属、章节版本与哈希；重复确认幂等；
  mentor/reading 与 book 互不可读取/确认。
- HTTP：新增 `/api/learning-books` 创建/列表/读取/删除、来源选择、大纲生成/结构编辑/确认、章节读取/生成/编辑、
  预览确认/放弃、练习创建/读取/确认；所有查询同时按用户、项目、书/章节归属过滤；错误沿用 `{code,message}`。

### 前端

- 新增学习书领域类型、真实 API 客户端、Mock 实现与数据源分派；`learningBook` 纳入 `DataDomain` 与可用性地图。
- 项目页新增唯一“学习书”页签；空态创建（目标 + 资料勾选）、大纲生成/增删空章/改名/排序/确认、确认后结构编辑、
  章节阅读/编辑版本冲突、待审预览（含 staleBased）、引用展开与不可用/已变化、练习预览/确认/评估跳转。
- localStorage 阅读位置按 `userId:projectId:bookId` 保存；缺失章节回退到有正文章节/第一章。
- TanStack Query 键包含 userId；生成/确认后失效书与章节查询，刷新恢复 active run/pending preview/chapter。

### 验证

| 命令 | 结果 |
| --- | --- |
| `uv run pytest tests/test_learning_book_outline.py` | 7 passed |
| `uv run pytest tests/test_learning_book_chapters.py` | 16 passed |
| `uv run pytest tests/test_learning_book_deletion.py` | 5 passed |
| `uv run pytest tests/test_learning_book_practice.py` | 3 passed |
| `uv run pytest tests/test_learning_book_api.py` | 2 passed（完整 API 流程含练习） |
| `uv run pytest tests/test_learning_book_sources.py` | 7 passed |
| PG 定向：`tests/test_learning_book_locks_postgres.py` | 3 passed（独立临时 PG18，端口 15440；`pg_blocking_pids` 断言） |
| PG 回归：`tests/test_learning_book_locks_postgres.py` + `tests/test_learning_books_postgres.py` + `tests/test_resource_link_locks_postgres.py` | 19 passed（含两连接并发预览确认：一次更新、一次重放） |
| `uv run ruff check .` / `format --check .` / `mypy app tests` | 通过（246 files formatted；205 source files） |
| 前端 `LearningBookSection.test.tsx` | 6 passed |
| 前端 `learning-book.test.ts` | 2 passed |
| `node scripts/run-tests.mjs run src/api/domain/learning.test.ts src/api/domain/source.test.ts` | 138 passed |
| Playwright `e2e/learning-book.spec.ts`（隔离 SQLite + Fake Runtime） | **1 passed**：资料→大纲→确认→章节生成→预览确认→刷新→练习→实际作答→刷新恢复→390px 无横向溢出 |

- 隔离 E2E 数据库 `backend/var/e2e-learning-book.db` 与临时 PG 容器已清理；未触碰既有容器/数据库。
- 未验证：真实 Provider 的章节质量/长度稳定性/引用选择；PostgreSQL 全量（仅定向）；多进程部署；跨设备位置；
  长章节性能；预览放弃的两连接并发竞争（确认已测；放弃为幂等状态更新）。
- 最终全量：`uv run pytest -q` **1005 collected / 974 passed / 31 skipped**（exit 0；跳过为 3 项既有条件跳过 + 28 项 PostgreSQL 定向在无 `OT_TEST_POSTGRES_URL` 时跳过）。本节静态检查同时复跑通过。
- 前端全量：`node scripts/run-tests.mjs run --maxWorkers=2` **67 files / 1059 tests passed**；`npm run typecheck`、`npm run lint`、`npm run build` 通过。

## 2026-12-10 — 验收边界回修（重放过滤、哈希结果、练习锁序、预览竞争）

- 练习重放/读取统一过滤：`generate` 同 ID 重放和新建草稿返回、`get` 均经 `_filter_questions`；新增测试覆盖资料移出、删除、正文变化后重放，引用变 unavailable/changed、quote/sourceName 为空且不重复调用模型。
- 评估结果与题库哈希校验：`source_access.sanitize_source_verified` 对带 `textSha256` 的引用重新读取段落，未关联/删除→unavailable，哈希不符→changed，均隐藏旧 quote/sourceName；未带哈希的 mentor/reading 引用保持原链接过滤。`AssessmentService.result` 与 `QuestionBankService.get_item` 接入；测试覆盖提交作答、收藏错题、复习作答后资料移出，旧引用不返回。
- 书练习确认锁序：改为独立的原子确认事务，按 project → book → chapter → draft 顺序 `FOR UPDATE`，再校验章节版本/引用哈希并创建评估、更新草稿；锁定查询使用 `populate_existing`，避免身份映射返回等待前的旧章节版本。移除书练习对 MentorService 草稿确认路径的依赖。
- PostgreSQL 定向新增：确认 vs 资料移出、章节编辑、项目删除各两种先后顺序（6 passed），断言 `pg_blocking_pids` 等待、无失效评估/孤儿；预览并发放弃、确认/放弃竞争（2 passed，至多一次生效）。全部 PG 定向 **27 passed**（临时 PG18，端口 15440，容器已删除）。
- SQLite 受影响测试：学习书练习/章节/大纲/API/来源/删除 + 评估/题库/来源 82 passed；评估与题库既有引用兼容测试通过。
- 静态：`ruff check .`、`ruff format --check .`（247 files）、`mypy app tests`（206 source files）通过。

## 2026-12-10 — 书练习并发重复确认回修

- 根因：确认事务虽锁定项目/书/章节，但草稿行在等待前已被会话读过，`SELECT ... FOR UPDATE` 默认复用身份映射中的旧 `pending` 状态；两个请求都可能看到 pending 并各建一份评估。
- 回修：
  - 项目锁改为 no-op `UPDATE learning_projects SET updated_at = updated_at`：SQLite 首次写入即取得写事务锁，PostgreSQL 取得项目行锁，均在读取草稿前串行化。
  - 草稿锁查询加 `populate_existing`，等待后强制读取数据库最新状态。
  - 创建评估前执行条件领取 `UPDATE ... WHERE status='pending'` → `confirming`；失败回滚恢复 pending，成功与评估创建同事务提交。
  - 输家条件更新 rowcount=0，回滚后重读已确认草稿并返回同一评估；评估已删除时保留 `learning_book_practice_assessment_missing` 冲突。
- 新增正式测试：
  - PostgreSQL 两连接：第一请求持项目锁，第二请求经 `pg_blocking_pids` 证实等待；返回同一 assessmentId，数据库仅 1 份评估、1 条 assessment 活动、草稿 confirmed。
  - SQLite 两并发确认：均返回同一评估，1 份评估/活动。
  - 失败回滚：资料移出 → 409、草稿 pending、0 评估；重新关联后确认成功，1 评估/活动。
  - 评估删除后重复确认冲突（既有语义）。
- 结果：PG 定向 **28 passed**（临时 PG18，端口 15440，容器已删除）；受影响 SQLite 72 passed；`ruff check .`、`format --check`（247 files）、`mypy app tests`（206 files）通过。

## 2026-12-10 — 学习书整体验收回修（引用核对、章节滚动、浏览器扩展）

- 引用核对：`CitationItem` 对 available/changed 提供“重新核验/查看当前段落”和内联当前文本，并提供 `/read/{resourceId}?projectId=&paragraph=` 链接打开对应段落；available 显示“与生成时一致”，changed 明确显示“与生成时不同”，unavailable 保持无 quote、无核验入口。前端组件测试覆盖三种状态与链接目标。
- 章节滚动：新增 `opentutor.learning-book-scroll.v1:<user>:<project>:<book>:<chapter>` 键，按章节保存/恢复阅读容器 `scrollTop`；键包含账号、项目、书、章，组件测试断言隔离；缺失章节回退沿用原逻辑并测试。
- Playwright `e2e/learning-book.spec.ts` 扩展（隔离 SQLite + Fake Runtime）：章节编辑保存→刷新；80 段长章节滚动至 420→刷新恢复；引用重新核验/打开资料段落；通过 `OT_E2E_DB_PATH` 在隔离库改写 `resource_files.content`，刷新后引用显示“与生成时不同”、旧 quote 不出现、当前段落可查看；练习→实际作答→刷新；桌面与 390px 均验证操作可用且无横向溢出。变更状态注入仅用于浏览器展示对照，后端正文变化过滤由 SQLite/PG 测试覆盖。
- 结果：Playwright **1 passed**；组件 `LearningBookSection.test.tsx` 9 passed；Mock 学习书测试 3 passed；前端全量 **67 files / 1063 tests passed**；`npm run typecheck`、`npm run lint`、`npm run build` 通过；后端引用过滤相关 **73 passed**（来源/练习/章节/API/评估/题库）。

## 2026-12-10 — 引用页面内重新核验回修

- 问题：引用组件只在首次核验时读取一次；页面停留期间资料变化后，再次核验仍显示旧的“已核验”与 quote，第二次点击不会重新请求。
- 回修：每次点击都直接调用 `getResourceSegment` 重新读取当前段落；用返回文本的 SHA-256 与引用 `textSha256` 比对：
  - 一致 → 状态更新为“已核验”，显示“当前段落（与生成时一致）”；
  - 不同 → 立即隐藏旧 quote/sourceName，状态“与生成时不同”，显示当前段落；
  - 资料移出/删除/读取失败 → 状态“不可用”，隐藏旧 quote，明确不可继续视为已核验；
  - 请求序号防止旧响应覆盖新结果，核验中禁用重复点击。
- 组件测试新增“页面不刷新、资料变化、连续两次核验、随后删除”路径：第二次核验读取新正文，第三次失败后状态变不可用且旧 quote 消失；`LearningBookSection.test.tsx` **10 passed**。
- Playwright 扩展：不刷新页面连续两次改写正文并分别核验（第二次必须读到新正文），刷新后服务端仍 changed，页面停留期间删除资料后再次核验变 unavailable；桌面与 390px 均通过。
- 结果：Playwright 学习书闭环 **1 passed**；前端全量 **67 files / 1064 tests passed**；typecheck、lint、build 通过。

## 2026-12-10 — 引用本地核验状态与服务端数据同步

- 问题：引用组件把本地核验结果与首次 props 混用；服务端章节重新返回 changed/unavailable 或同段落新哈希时，旧“已核验”/当前段落仍可能残留；旧核验请求晚返回也可能覆盖新状态。
- 回修：
  - 为每个引用计算服务端身份指纹（resourceId、paragraphId、textSha256、status、available、sourceName、quote）。
  - 本地核验结果只在与当前指纹一致时生效；服务端数据变化后旧结果立即失效，状态/quote 以新 props 为准。
  - 指纹变化时递增请求序号；响应使用函数式更新，拒绝用旧指纹结果覆盖新指纹状态。
- 组件回归新增 4 项：核验成功后服务端变为 unavailable、变为 changed、同资源段落新哈希替换、旧请求晚返回；`LearningBookSection.test.tsx` **14 passed**。
- Playwright 新增“不刷新页面”路径：先核验成功，改写正文后通过章节保存触发服务端返回新引用数据，旧核验立即失效并显示 changed；随后连续核验读取新正文；刷新后仍 changed；页面停留期间删除资料后核验变 unavailable。学习书闭环 **1 passed**。
- 结果：前端全量 **67 files / 1068 tests passed**；typecheck、lint、build 通过；OpenSpec 41/41。

## 2026-12-10 — 收口与归档

- 收口检查：任务 `51/51` 完成；设计评审 1.1–1.3 依据多轮 Codex 复核、用户决定与最终自动化证据标记完成，并在任务文本中记录证据。验证记录、PROGRESS、路线图与主规格一致。
- 主规格：`openspec/specs/learning-book/spec.md` 由 delta 的 19 条 ADDED requirement / 75 个场景生成，保留 Purpose；无 ADDED/MODIFIED/REMOVED/RENAMED 头残留。
- 归档：`openspec archive interactive-learning-book-v1 --yes --json` → `openspec/changes/archive/2026-12-10-interactive-learning-book-v1`；archive 报告 specsUpdated=false（此前已同步）。
- 归档后 `openspec validate --all --strict` **41/41 passed**（39 个主规格 + 2 个已取消的 Lab 变更）。
- 保留边界：真实 Provider 章节质量、长度稳定性与引用选择未验证；PostgreSQL 仅定向（28 passed，非全量）；多进程部署、跨设备/跨浏览器位置、长章节性能未测。临时服务、数据库与测试产物已清理；既有未跟踪资料未清理。
