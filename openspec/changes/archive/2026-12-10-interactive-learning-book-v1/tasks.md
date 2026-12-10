# Tasks

## 1. 设计评审

> 已确认的产品方向：一项目一书（首版限制）、显式删除/重新开始、确认后仍可新增空章/改标题/排序、引用变化可对照但不称原文、项目内单一入口、预算/保留可配置、练习作为同一首版后续切片且完整验收含作答。
> 设计经多轮 Codex 复核与用户决定回修；资源锁切片最初以 SQLite 8、PostgreSQL 定向 10 验证。归档前书操作等待矩阵、页面、生成与练习已补齐：PostgreSQL 定向 28、Playwright 学习书闭环 1、前端 1068、后端 1005/974/31。真实 Provider 质量、PostgreSQL 全量、多进程与跨设备位置等边界见验证记录。

- [x] 1.1 评审 proposal/design/spec，确认一项目一书、删除/重新开始、确认后新增空章与排序、预览版本策略、第七页签与 390px。经多轮 Codex 设计复核与用户决定回修，最终 Playwright 覆盖第七页签与 390px。
- [x] 1.2 确认资源行+项目锁协议已在资源切片验证，并明确书操作参与的等待矩阵（书生成/确认/练习确认与项目、资源删除交错）。真实 PostgreSQL 定向 28 passed，覆盖书删除/资源删除/项目删除及练习确认两种顺序。
- [x] 1.3 确认来源哈希仅用于书及书练习、预算/保留为可配置初始值、练习作为同一首版后续切片且完整验收含作答。哈希过滤仅接入书/书练习；E2E 完成实际作答与刷新恢复。

## 2. 数据模型与迁移

- [x] 2.1 新增 `learning_books`、`learning_book_chapters`、`learning_book_generation_runs`、`learning_book_chapter_previews` 模型与迁移；验证空库 upgrade 与旧行无回填。
- [x] 2.2 增加 active outline/book、active chapter 可空唯一列、request id 唯一约束、FK/索引；验证每 book 一个 active outline run、每 chapter 一个 active chapter run。
- [x] 2.3 为练习草稿增加 `book_chapter_id` 与索引；验证 mentor/reading 旧数据与查询不受影响。归档时审计：claim/draft/return 按 origin 过滤，mentor `_complete_confirmation` 复核 origin；书练习使用独立原子确认路径，按 project→book→chapter→draft 加锁并复核章节/哈希；唯一约束仍是 user+client_request_id 全局共享，因此书请求 ID 必须全局唯一。
- [x] 2.4 实现降级保护：存在书/章节/run/预览/book 草稿时拒绝；空数据可 downgrade 后重新 upgrade；SQLite 与 PG 分别记录。

## 3. 来源快照与引用

- [x] 3.1 实现书资源选择持久化与每轮来源快照（资源/段落/哈希/预算/截断）；测试确认前改资料使大纲 stale、active run 期间拒绝修改、确认后固定、不可读/移出项目/超预算。
- [x] 3.2 实现白名单引用回填与哈希存储，不保存模型 quote；测试未知段落、模型伪造 quote 被拒。
- [x] 3.3 实现书/章节/预览/run/练习响应的来源过滤：未关联→unavailable，哈希不符→changed，均不返回旧 quote/sourceName；测试资源删除、移出、内容变化。章节读取、练习创建重放与练习读取统一按当前权限/哈希过滤；覆盖生成后资料移出、删除、正文变化再重放。
- [x] 3.4 在生成前、写预览前、确认前、练习确认前重新授权与复核；测试项目删除/资源移出与这些操作的竞争结果。模型调用期间移出资料时不保存预览。

## 4. 大纲

- [x] 4.1 实现大纲生成、章节占位、新增空章、改标题、排序、删除空章；测试 outline_version CAS 与 active run 期间 409。
- [x] 4.2 实现确认与确认后的新增空章/排序；测试章节 id 与正文稳定、含正文/预览章节不可删、过期版本 409。
- [x] 4.3 验证大纲生成与结构编辑不创建评估、任务、知识点或计划。

## 5. 生成领取、fencing 与幂等

- [x] 5.1 实现数据库原子领取（active 唯一列）与 request fingerprint（不含运行时哈希）；测试同 ID 同输入重放、同 ID 不同输入 409、同章并发第二个请求被拒。
- [x] 5.2 实现重放使用首次来源快照：资料后来变化时同 ID 仍返回原 run，不重算哈希。重放读取仍按当前权限与哈希过滤引用。
- [x] 5.3 实现 claim token、lease、generation epoch 与条件完成；测试过期租约、旧 worker 晚返回、新 run 后旧结果不写入且不释放新锁。书级 epoch 递增；章节以 run token/active 唯一列 fencing（表结构无 chapter epoch）。
- [x] 5.4 实现 stale 回收、新 request id 重试与可配置幂等窗口；测试失败/超时/重启后的状态、不自动重试、窗口内重放与窗口外可能新调用。清理只删除窗口外、无预览引用且非 running 的 terminal run。
- [x] 5.5 明确网络调用非 exactly-once：结果丢弃时记录失败/取代状态，不静默再次调用模型，提示重新生成可能计费。超时保留稳定 error_code。
- [x] 5.6 重放返回首次运行身份/状态，但所有引用内容按当前权限与哈希过滤；测试资料移出/变化后重放不返回旧 quote。章节/练习读取每次重新过滤。

## 6. 输出校验、预算与截断

- [x] 6.1 定义并校验章节输出结构、长度与引用；测试无效 JSON、缺字段、超长、未知引用。
- [x] 6.2 显式设置可配置 max_tokens/正文上限；测试不完整输出不会被当成有效章节，记录预算/截断。初始 3000 tokens / 6000 字符。
- [x] 6.3 实现 terminal run 保留上限与清理：幂等窗口内**所有请求记录**、待审预览与审计记录受保护，不只最新 request id；测试窗口内全部可重放、窗口外清理后同一 id 可新调用。

## 7. 预览与编辑

- [x] 7.1 实现 preview 表与 pending 唯一；测试生成不直接改正文、至多一个 pending。
- [x] 7.2 实现确认（preview id + expected chapter version）与原子更新；测试版本已变 409、正文不变、旧预览可查看但不可确认。
- [x] 7.3 实现重复确认返回该预览记录的确认结果/版本，不返回后来编辑的当前章节。
- [x] 7.4 实现放弃、重复放弃、并发确认/放弃；测试幂等与单次更新。串行幂等与真实 PostgreSQL 两连接并发确认（一次更新、一次重放）、并发放弃（均幂等）及确认/放弃竞争（至多一次生效）均已测。
- [x] 7.5 实现 pending 存在时第二次生成 409，以及“放弃并重新生成”流程。

## 8. 练习隔离

- [x] 8.1 实现 book 专属生成/读取/确认入口，查询同时匹配 user/origin/book/chapter；测试跨 origin、跨账号、跨项目 404。
- [x] 8.2 审计并修正 `_complete_confirmation` 与 `_require_sources_still_linked` 的 origin/书章节校验；测试 mentor/reading 不能确认 book 草稿及反向。mentor 确认事务复核 origin；书练习改由独立确认事务按项目→书→章节→草稿顺序加锁，不复用 mentor 草稿路径。
- [x] 8.3 练习来源为章节当前已核验引用并按哈希校验；测试引用移出/变化、章节版本变化后确认 409、不建评估；确认事务内复核章节版本与哈希。
- [x] 8.4 书练习草稿、评估结果与题库引用均携带/校验 `textSha256`；未关联/删除/正文变化后隐藏旧 quote/来源名，既有 mentor/reading 无哈希引用保持链接过滤。
- [x] 8.5 复用 `validate_exercise_output` 与评估创建；测试重复确认、答案提交前隐藏、无知识点关联、已删除评估冲突。既有无知识点关联与评估 API 行为保持。

## 9. 删除、锁序与生命周期

- [x] 9.1 修改 `ResourceService.delete`：先锁资源行（零关联也锁）→读取关联→按 id 升序锁项目并重读→删除；项目删除只减少关联，不出现加锁后新增；测试零关联删除/并发新增、多项目、重试耗尽与 409。
- [x] 9.2 用同一协议修改 `ResourceService.update` 的项目关联替换：先锁资源行→锁 current∪desired→重读；desired 按项目行是否存在判断（有效未关联可关联，真删除 404）；测试零关联并发关联、A 删除后关联 B、与删除交错。
- [x] 9.3 实现项目删除锁项目并清理书/章节/run/预览/book 草稿；测试删除先/书操作先两种顺序、等待与零残留。
- [x] 9.4 实现书删除（保留独立评估/作答/题库/活动）与章节删除保护（仅空章/无待审预览）；测试数据边界。
- [x] 9.5 实现资源删除/移出只让引用不可用；测试正文保留、练习确认失败。
- [x] 9.6 用真实 PostgreSQL 两独立连接跑交错矩阵：资源锁 10 passed；学习书删除/资源删除/项目删除三组交错各 1 passed；书练习确认与资源移出、章节编辑、项目删除的两种顺序另 6 passed，预览放弃/确认竞争 2 passed；书练习两连接重复确认返回同一评估（1 评估/1 活动）1 passed；均以 `pg_blocking_pids` 断言等待，确认不建失效评估、无孤儿。
- [x] 9.7 审计 SQLite/PG 隔离、重读可见性、条件更新与重试边界；记录 SQLite 条件交错与 PG 真实行锁的适用范围，重试最多 3 次且不重复模型调用。

## 10. API 与前端

- [x] 10.1 实现书/大纲/章节/预览/运行/删除 API 与错误码；测试契约、幂等与过期版本。
- [x] 10.2 项目页新增唯一“学习书”第七页签；390px Playwright 验证入口可点击、无页面横向溢出。
- [x] 10.3 实现大纲（含确认后新增空章/排序）、章节阅读/编辑、预览确认/放弃、引用每次点击重新读取/更新状态/打开资料段落、不可用/已变化状态（已变化明确标注“与生成时不同”）。
- [x] 10.4 实现练习草稿预览/确认与评估跳转；测试失败重试与既有评估回归。
- [x] 10.5 实现刷新恢复书/章节/active run/pending preview、所选章节与章节内滚动位置；测试长章节中段刷新恢复、缺失章节回退、账号/项目/书/章节键隔离。

## 11. 集成与浏览器

- [x] 11.1 后端定向与全量：`uv run pytest tests`、`ruff check .`、`ruff format --check .`、`mypy app tests`；记录结果。全量 1005 collected / 974 passed / 31 skipped；静态检查通过。
- [x] 11.2 前端全量：`node scripts/run-tests.mjs run --maxWorkers=2`、`npm run typecheck`、`npm run lint`、`npm run build`。67 files / 1068 tests passed；其余均通过。
- [x] 11.3 Playwright（隔离 SQLite + Fake Runtime）：大纲→确认→章节→预览→编辑保存→长章节滚动刷新→引用核验/打开段落→正文变化对照→练习→实际作答→刷新恢复；桌面与 390px 均验证。失败/超时/旧 worker/并发由后端定向测试覆盖。
- [x] 11.4 记录未验证项：真实 Provider 质量、PG 全量、多进程部署、跨设备位置、长章节性能。

## 12. 文档

- [x] 12.1 实现后更新 `docs/PROGRESS.md` 与路线状态，区分设计、实现、验证；未完成不标记交付。
- [x] 12.2 在 `.scratch/interactive-learning-book/verification-log.md` 记录每阶段命令、证据、SQLite/PG 范围与限制。
