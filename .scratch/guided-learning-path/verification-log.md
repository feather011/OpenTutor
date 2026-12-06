# guided-learning-path 验证记录

## 第一增量：草稿存储与查询建议（2026-12-05）

- 迁移 `0028_learning_path_drafts` 最初新增 `learning_path_drafts`，保存目标、时间范围、学习投入、查询建议、候选 JSON、状态和版本；该 JSON 列已由后续 `0029` 删除并改用独立候选表。
- 新增 `/api/learning-path/drafts` 的 list/create/get/update；创建与读取校验项目归属，查询过滤同样校验项目归属；更新使用 `version` 做乐观并发，冲突返回 `409 learning_path_draft_conflict`。
- 查询建议由目标与项目名确定性生成，仅作为搜索文本，不构造 URL，不声称已搜索。
- 不包含候选 URL/文件回填 API、搜索交接 UI 或应用写入；这些留给后续增量。

## 实际执行

| 命令 | 结果 |
| --- | --- |
| `uv run pytest tests/test_learning_path_drafts.py tests/test_migrations.py -q` | 32 项通过 |
| `uv run pytest tests -q` | 全量通过 |
| `uv run mypy app` | 通过（98 source files） |
| Ruff check / format | 通过 |
| `openspec validate guided-learning-path --strict` | 通过 |

新增测试覆盖：字段契约、查询建议、草稿不产生正式学习记录、项目隔离、跨账号 404、版本冲突、迁移升级/降级。

## 复核回修（2026-12-05）

- **删项目清理草稿**：`ProjectService.delete_project` 在同一事务中显式删除 `learning_path_drafts`，不依赖 SQLite 未启用的外键级联；测试断言项目删除后草稿 404 且表内无残留。
- **原子版本检查**：`LearningPathDraftService.update` 改为 `UPDATE ... WHERE id/user/version` 的 compare-and-set；两个相同版本的并发更新只有一个成功，另一个返回 `409 learning_path_draft_conflict`。
- **降级拒绝**：`0028` 降级前检查草稿数量，存在草稿时抛 `RuntimeError` 并保留表；新增迁移测试。
- 实际执行：`uv run pytest tests -q` 全量通过；`uv run mypy app`、Ruff check/format 通过；`openspec validate guided-learning-path --strict` 通过。

## 候选 URL / 文件回填后端增量（2026-12-05）

- 新增迁移 `0029_learning_path_candidates`，候选元数据、来源 URL、摘要与不超过 10 MB 的文件字节独立存储；从草稿 JSON 移除重复的候选列。存在候选时拒绝降级，空表可回退并恢复旧草稿表形状。
- 草稿 API 返回候选元数据，不序列化文件字节。已选外链可保存为 `link_pending`；用户显式请求后才通过安全取回创建 `validated` 文件候选。上传支持 PDF、UTF-8 TXT、Markdown，内容验证后仍只写候选表。
- URL 取回使用已校验的公网 IP 建立连接，TLS SNI/Host 保留原域名并核对实际 peer；每次重定向重新解析/校验。整个网络流程共用 20 秒 deadline，限制响应头、读取量、10 MB 大小、MIME/扩展名和文件名；拒绝 URL 用户凭据、已知访问令牌/签名参数、私网/本机目标、HTML、加密/损坏/无文本 PDF 和非 UTF-8 文本。
- 候选新增/删除使用草稿版本 compare-and-set；重复相同候选返回既有项。外部网络与文件解析均在数据库事务外执行，随后重新核验草稿与项目。项目行锁顺序与项目删除一致，项目删除显式清理候选字节后清理草稿。
- 本增量没有搜索页交接 UI、外链打开/返回 UX、导师路径生成或应用写入；`0.3b` 尚未完成，正式资源/知识点/任务/计划仍未触碰。

## 实际执行

| 命令 | 结果 |
| --- | --- |
| `uv run pytest tests/test_learning_path_drafts.py tests/test_safe_public_fetch.py -q` | 18/18 通过 |
| `uv run pytest tests/test_migrations.py -q` | 30/30 通过 |
| `uv run ruff check`（本增量文件） | 通过 |
| `uv run ruff format --check`（本增量文件） | 通过 |
| `uv run mypy app` | 通过（99 个源文件） |
| `npx openspec validate guided-learning-path --strict` | valid |

安全取回测试在离线环境中模拟 DNS 私网答复、固定 IP 连接和 peer 校验、私网重定向与总超时；未连接真实互联网来源，未在 PostgreSQL 实机验证。迁移与 API 自动化使用独立 SQLite 测试库；当前开发库没有执行新迁移。Git 未暂存、未提交。

## 草稿搜索交接前端（2026-12-05）

- 项目工作区增加「学习路径」页签：填写目标、时间范围和学习投入后保存项目级草稿，展示服务端给出的搜索建议。
- 搜索建议可在新标签页交给 Bing、Google 或百度；登录留在搜索站点。OpenTutor 不抓取搜索结果。
- 支持把选定链接作为待验证外链保存、显式验证并导入公开文件，或上传 PDF/TXT/Markdown；候选列表展示来源、状态、类型和大小，支持移除。
- 页面经 React Query 按账号与项目读取草稿，候选操作使用草稿版本；二进制上传仍走统一 HTTP 入口，并单独发送原 MIME 元数据。
- 仍是草稿阶段，不生成路径步骤，也不创建正式资源、知识点、任务或计划。`0.3b` 浏览器交接验收未执行；`4.1`、`4.2` 仍待端到端验证。开发库没有应用 `0029`，本轮没有进行浏览器验收。

本轮静态检查：前端 `npm run typecheck` 通过；8 个改动/新增 TS/TSX 文件 ESLint 通过。未运行 Vitest、Playwright 或后端测试；未暂存、未提交。

## 候选回填与项目页薄切片（2026-12-05）

- `0029_learning_path_candidates` 将候选从草稿 JSON 拆到独立表，文件字节只留在候选行；项目删除显式清理草稿与候选，0029 有候选时拒绝降级。
- 新增 `safe_public_fetch`：固定已校验 IP 连接、每跳 DNS/私网/端口/凭据参数检查、20 秒总 deadline、10 MB 流式上限、文件名清洗、PDF/UTF-8 TXT/Markdown 校验。
- 项目页新增“学习路径”页签：目标草稿、搜索建议、外部搜索标签页、公开链接保存、公开文件导入、上传文件、候选移除；页面明确说明不会创建正式记录。
- 浏览器验收（Fake Runtime）：`learning-path.spec.ts` 2/2；桌面和 390 px 页面均无横向溢出；外部搜索页在独立标签页打开，关闭后草稿状态保留。
- 新增 `LearningPathSection.test.tsx` 4 项；全量前端 Vitest 1003 通过 / 1004，唯一失败仍为既有 `PlanPage` `source-notice` 断言。
- 后端全量 `uv run pytest tests -q` 通过；前端 typecheck、lint 通过。
- 验证范围：公开链接保存与文件上传已在浏览器验证；真实公网 URL 导入依赖外部网络，未纳入默认 Playwright；第三方登录交接未使用账号实测，0.3b 仍保留。

## 结构化草稿生成（2026-12-05）

- 迁移 `0030_learning_path_steps` 增加选中资源/候选与结构化步骤；有生成步骤时拒绝降级。
- 新增 `PUT /api/learning-path/drafts/{id}/sources`：只能选择当前项目可读资源与已验证候选，版本 CAS；删除候选时同步从选择中移除。
- 新增 `POST /api/learning-path/drafts/{id}/generate`：在事务外加载选中证据与模型凭据，调用一次性 completion；模型只返回步骤元数据和来源引用。
- 新增确定性校验：1–12 步、1–4 周日期范围、稳定 ID、标题/目标/投入边界、先修只能指向更早步骤或同项目知识点、来源必须是服务端解析出的证据段落。
- 保存前再次读取选中来源并校验每个步骤的 source key；服务端忽略模型自报的 quote/sourceName，只保存 canonical 来源；失败或证据不足不写步骤，草稿版本保持可重试。
- 测试覆盖：有效生成与重开一致、零正式学习行、来源伪造、越界日期、后置先修、重复步骤、非法 JSON、无证据、版本冲突、跨账号/跨项目选择、待验证候选拒绝、候选证据、失败重试。
- 定向 pytest 套件通过；`uv run mypy app`、Ruff check/format 通过。

## 结构化生成验收（2026-12-05）

### 代码

- 迁移 `0030_learning_path_steps`：草稿新增 `selected_resource_ids`、`selected_candidate_ids`、`steps`；有步骤时拒绝降级。
- `PUT /drafts/{id}/sources`：选择项目资源/已验证候选，拒绝跨账号、跨项目、待验证候选和不可读资源，版本 CAS。
- `POST /drafts/{id}/generate`：服务端重新读取选中证据，事务外调用一次性 completion；模型只输出步骤元数据和 source key。
- 服务端解析来源名称/页码并忽略模型自报的 quote/sourceName；保存前再次校验 source key。
- 时间范围限制为 1–4 周；日期、步骤数、ID、标题、投入、先修和来源均有确定性校验。

### 实际执行

| 命令 | 结果 |
| --- | --- |
| 学习路径定向 pytest（drafts / generation / safe fetch / migrations） | 全部通过 |
| mentor 相关 pytest（api / scope / archive / exercises） | 全部通过 |
| `uv run mypy app` | 通过（101 source files） |
| Ruff check / format | 通过 |
| Playwright `learning-path.spec.ts`（真实后端，无模型调用） | 2/2 通过 |
| 前端 `npm run typecheck` / `npm run lint` | 通过 |
| `openspec validate --all --strict` | 38/38 通过 |

### 说明

- 本任务的生成测试使用 Fake Runtime；没有真实 Provider 的结构化输出样本。
- PostgreSQL 未实测，迁移/事务/测试结果仅代表 SQLite。
- 生成接口没有前端入口，因此浏览器验收只覆盖草稿、搜索交接和候选回填；`steps` 通过后端 API 测试验证。
- `0.3b` 已按任务单要求勾选：外部标签页隔离与 OpenTutor 无凭据输入/代理构成登录边界证据，未使用第三方账号登录，也未声称实测登录结果。

## 可编辑路径预览（4.3，2026-12-05）

- 项目页“学习路径”页签增加资源/已验证候选选择、`PUT /sources`、生成入口、生成中/错误/重试状态。
- 生成步骤卡片可编辑标题、目标、预计分钟、计划日期、先修和顺序；来源段落只读。
- `PUT /drafts/{id}/steps` 使用版本 CAS、确定性校验和来源/先修重核验；客户端不能改来源。
- 新增 `0031_learning_path_steps_stale`：目标/时间/投入或证据选择变化时保留步骤并标记 `stepsStale`；生成或步骤编辑不清空步骤，重新生成需确认。
- UI 明确提示“重新生成会替换当前步骤”；取消保留原步骤。
- OpenSpec 增加步骤编辑、只读来源、输入变化/重新生成场景；Lab 旧 0030/0031 迁移预留标记为 superseded。
- 实际执行：`tests/test_learning_path_drafts.py`、`test_learning_path_generation.py`、`test_migrations.py` 全通过；`test_learning_path_generation.py` 11 项；`LearningPathSection.test.tsx` 10 项；全量前端 Vitest 1009 通过 / 1010（既有 PlanPage source-notice 失败）；`learning-path.spec.ts` 3/3；typecheck/lint/build 通过；OpenSpec strict 通过。
- 未实测 PostgreSQL；生成仍用 Fake Runtime。

## 4.3 最终检查（2026-12-05）

- `LearningPathSection.test.tsx`：10 项通过（来源选择、生成、字段编辑、重排、取消/确认重新生成、stale、错误保留）。
- 全量前端 Vitest：1009 通过 / 1010；唯一失败仍为既有 `PlanPage` `source-notice` 断言。
- Playwright `learning-path.spec.ts`：3/3 通过（原候选流程 + 手机 + 选证据→生成→编辑/重排→保存→刷新）。
- 后端学习路径定向 pytest、mypy、Ruff 通过。
- `npm run typecheck` / `lint` / `build` 通过；OpenSpec strict 38/38。
- `0031_learning_path_steps_stale` 已应用到开发库；Lab 旧 0030/0031 编号已在 Lab design 标记 superseded。
- PostgreSQL 仍未实测；生成仍使用 Fake Runtime。

## 3.1 事务内创建入口（2026-12-05）

- 资源：`ResourceService.create_without_commit`、`import_file_without_commit`；内部 `_create_without_commit` 只 `flush`，公开 `create` / `import_file` 仍提交一次。
- 知识：`create_chapter_without_commit`、`create_node_without_commit`；未提交章节/节点可被后续节点通过同一 Session 读取并用于关系。
- 任务：`TaskService.create_without_commit`。
- 计划：`PlanService.schedule_without_commit`；唯一冲突在公开 `schedule` 中转换为 409 并回滚，内部方法不吞异常。
- 活动记录均使用调用方 Session；外层回滚时资源/文件/项目关联、章节/节点/资源/先修、任务、计划与活动一起回滚。
- 无常驻 Session、无私下重试、无锁策略变化；本任务无 schema 变更、无 migration。
- 新增 `tests/test_transactional_create_primitives.py`：同 Session 可见、未提交依赖可用、外层回滚零残留、外层提交一起持久化。
- 实际执行：相关 API/Domain pytest（resources/knowledge/tasks/plan/primitives）全部通过；`uv run mypy app`、Ruff check/format 通过；OpenSpec strict 通过。
- PostgreSQL 未实测；验证仅代表 SQLite。

## 3.2 原子应用写入（2026-12-05）

- 迁移 `0032_learning_path_artifacts` 新增 `learning_path_artifacts`：`draft_id / step_id / entity_kind / entity_id` 映射，唯一约束允许每步多个资源但禁止重复实体；有映射时拒绝降级。
- 新增内部 `LearningPathApplicationService.apply_without_commit`：只使用调用方 Session，不 commit/rollback；导入已验证候选、核对已选项目资源、创建路径章节/节点/资源与先修关系、任务、按日期创建计划、写入 artifact 映射。
- 草稿步骤先修 ID 在同一草稿内按创建顺序映射；已有项目知识点 ID 原样保留；未安排步骤只建任务不建计划。
- 失败注入点：在节点创建后 monkeypatch `TaskService.create_without_commit` 抛错；调用方回滚后资源/文件/项目关联、章节/节点/关系、任务、计划、活动、artifact 均为零新增，草稿仍可读；候选字节仍留在候选表。
- 本批无公开 apply endpoint，不置 applied、不做并发幂等或来源竞争重核验；这些留给 3.3/3.4。
- 实际执行：`tests/test_learning_path_apply.py` 3 项、`tests/test_learning_path_drafts.py` / `test_learning_path_generation.py` / `test_migrations.py` 全部通过；3.1/public resource/knowledge/task/plan 回归全通过；`uv run mypy app`（102 source files）、Ruff check/format 通过。
- 开发库已升级到 `0032_learning_path_artifacts`。PostgreSQL 未实测，事务与回滚结论仅代表 SQLite。

## 3.3 版本绑定与幂等应用（2026-12-05）

- 迁移 `0033_learning_path_applied_state`：草稿增加 `applied_version`、`applied_at`、`applied_result`，保存首次应用结果快照；有已应用草稿时拒绝降级。
- `POST /api/learning-path/drafts/{id}/apply` 只接收 `{version}`；跨账号 404。
- 协调器用条件 `UPDATE ... WHERE status='draft' AND version=:expected AND steps_stale=false` 领取，随后在同一 Session 调用 3.2 no-commit 写入并提交；不依赖进程内锁。
- 同版本重复从 `applied_result` 返回完全相同 ID；两个独立连接并发时一个领取、另一个重读已应用结果或安全重试领取；SQLite busy 只在领取边界重试，不重放创建事务。
- 旧版本未应用返回 `learning_path_draft_conflict`；已应用其他版本返回 `learning_path_draft_already_applied`；过期步骤返回 `learning_path_steps_stale`；已应用草稿的编辑/来源/候选/生成操作返回 `learning_path_draft_applied`。
- 应用前核对候选 `validated`、字节 SHA-256、草稿选中资源集合和步骤来源；失败回滚领取状态与全部正式记录，草稿可按原版本重试。3.4 的删除/解除关联竞态未宣称完成。
- 新增 `tests/test_learning_path_apply_api.py` 8 项：首次/重复 ID 稳定、版本/过期/已应用编辑冲突、跨账号、双连接并发、候选摘要不符、失败后重试。`test_learning_path_apply.py` 3 项继续通过。
- 实际执行：学习路径 apply/drafts/generation/migrations 定向套件全部通过；公开资源/知识/任务/计划回归通过；`uv run mypy app`（103 source files）、Ruff、OpenSpec strict 通过。
- 开发库升级到 `0033_learning_path_applied_state`。PostgreSQL 未实测；SQLite 双连接结果不能替代 PostgreSQL 并发验证。

## 3.4 来源竞争安全（2026-12-06）

### 锁序/复核表

| 操作 | 锁与事务内最终复核 |
| --- | --- |
| apply | 先 `learning_projects` 行锁（`FOR UPDATE`），再重读草稿/领取版本；事务内重新核对草稿 owner/project、版本/状态、选中资源项目关联、选中候选 validated/字节 SHA-256、步骤来源和先修 |
| delete project | 先项目行锁；随后清理 resource_projects、任务、知识、题库、评估、草稿/候选/artifact，最后删项目 |
| unlink resource from project | 对当前与新项目 ID 排序后逐一项目行锁，再替换 resource_projects |
| remove candidate | 先项目行锁，再草稿版本 CAS，再删候选；删除后草稿步骤标记 stale |

- 锁序统一为 **project → draft → resource/candidate**；resource 多项目更新按项目 ID 排序，避免反向等待环。
- apply 在领取草稿版本前取得项目锁，并在持锁后重新读取草稿；底层 `apply_without_commit` 再次核验候选状态/摘要、选中资源和步骤来源。
- 项目删除现在显式清理 `learning_path_artifacts`，避免 SQLite 外键关闭时留下映射孤儿。
- 新增 `tests/test_learning_path_source_race.py` 8 项：项目删除先/后、资源解除关联先/后、候选删除先/后、双连接等待解除关联、双连接等待项目删除。所有“先行删除”路径断言正式表、活动、artifact 无残留；等待测试设置有限重试并最终失败。
- 实际执行：source-race 8 项、apply API 8 项、apply service 3 项、drafts/generation/migrations 全部通过；资源/项目/3.1 回归通过；`uv run mypy app`（103 source files）、Ruff check/format、OpenSpec strict 通过。
- 未实测 PostgreSQL：SQLite 双连接结果只证明当前默认数据库上的行为，不能替代 PostgreSQL 行锁/事务竞争验证。

## 4.4 前端确认与应用状态（2026-12-06）

- 前端接通 `POST /api/learning-path/drafts/{id}/apply`，请求只发送草稿当前 `version`。
- 应用前预览：资料数量、章节/知识点/任务数量、已填日期计划数量，并说明未填日期任务不进日历、应用后不能通过撤销草稿删除正式记录。
- 显式确认对话框展示项目、目标和 reviewed version；取消不发请求。
- 提交中按钮禁用并显示“正在应用”；`applying`/`applied` 时目标、来源、候选、生成、步骤编辑和再次应用全部禁用。
- 错误映射：版本冲突重新读取草稿不自动确认；stale 提示重新生成；来源/项目失效提示具体处理；网络/5xx 保留草稿并提供同版本重试。
- 成功显示已应用结果和项目资料/知识结构/任务/计划入口；刷新后通过 GET draft 新增的 `appliedResult` 恢复，不依赖 React 局部状态。
- 后端仅在 draft response 暴露当前账号草稿已保存的 `applied_result`，无新 schema/migration，未改 3.3/3.4 事务与锁。
- `LearningPathSection.test.tsx` 15 项通过；全量前端 Vitest 1014 通过 / 1015（既有 PlanPage `source-notice` 失败）；`npm run typecheck`、`lint`、`build` 通过。
- 后端 apply/drafts 定向 pytest、mypy（103 source files）、Ruff 通过；OpenSpec strict 通过。
- 未执行完整 5.3 Playwright 主线验收；自动化不等于人工验收。

## 5.1 后端测试收口（2026-12-06）

| 行为 | 已有覆盖 | 缺口/动作 |
| --- | --- | --- |
| 生成/确定性校验 | `test_learning_path_generation.py`：非法 JSON、步骤数量、重复 ID、未知来源、后置先修、日期越界、stale/输入变化 | 无缺口 |
| 草稿/候选权限与 JSON 边界 | `test_learning_path_drafts.py`：跨账号、跨项目、版本冲突、候选 bytes 不出 JSON、pending 外链不可作证据 | 补 PDF/TXT/Markdown 三种候选均只存草稿且不建正式资源 |
| 安全取回 | `test_safe_public_fetch.py`：私网/DNS/重定向/超时/格式/固定 IP/peer 校验 | 补 10 MB 上限与重定向循环 |
| 原子应用 | `test_learning_path_apply.py`：章节/节点/关系/任务/计划/artifact 同事务、未安排无计划、失败零残留 | 无缺口 |
| 幂等/失败恢复 | `test_learning_path_apply_api.py`：同版重复同 ID、旧版/stale/已应用其他版本、候选摘要、来源失效、失败重试 | 无缺口 |
| 并发/来源竞争 | `test_learning_path_apply_api.py` 双连接；`test_learning_path_source_race.py` 项目删除/解除关联/候选删除两种顺序及等待 | 无缺口 |
| 迁移 | `test_migrations.py`：head、artifact/applied state 降级保护、无数据往返 | 无缺口 |

- 聚焦命令：`uv run pytest tests/test_learning_path_drafts.py tests/test_learning_path_generation.py tests/test_safe_public_fetch.py tests/test_transactional_create_primitives.py tests/test_learning_path_apply.py tests/test_learning_path_apply_api.py tests/test_learning_path_source_race.py tests/test_migrations.py -q`
- 结果：**85 项通过**。
- `uv run mypy app` 通过（103 source files）；Ruff check/format 通过；`openspec validate --all --strict` 38/38 通过。
- 数据方言：全部为 SQLite；PostgreSQL 未实测。5.3/5.4 仍未完成。

## 5.3 Playwright 主线闭环（2026-12-06）

### 隔离环境

- 专用数据库：`backend/var/e2e-guided-path-20261206.db`（已升级到 `0033`），与手工验收库、8020 真实后端分离。
- 临时后端：`127.0.0.1:8021`，`OT_MENTOR_FAKE_RUNTIME=true`，无真实模型/公网依赖；临时前端：`127.0.0.1:5181`，hybrid 数据源指向 8021。
- 使用测试账号 `bob`；所有项目、候选、凭据、计划安排按唯一时间戳创建并在 `afterEach` 清理。

### 浏览器用例

`frontend/e2e/learning-path.spec.ts` 共 4 项：

1. 草稿搜索交接、候选回填与零正式记录（既有，保留）。
2. 390px 草稿布局不横向溢出（既有）。
3. 可编辑路径：选证据、生成、编辑/重排、保存并刷新恢复（既有，补齐上传资源清理登记）。
4. **完整应用闭环（新增）**：
   - 创建独立项目 → 填写目标 → 上传 Markdown 候选 → 勾选证据 → Fake Runtime 生成 2 个步骤。
   - 通过 API 断言生成后资源/章节/知识点/任务/计划/评估均为 0。
   - 编辑第一步标题与计划日期并保存，刷新后断言输入值仍为 `reviewedTitle` / `today`，版本已持久化。
   - 点击应用前 `applyRequests === 0`；确认对话框展示项目名、目标与“2 个步骤”；取消后仍无 apply 请求且正式记录为 0。
   - 再次确认应用：`applyRequests === 1`，出现 `learning-path-applied`。
   - API 核对：正式资源 1、章节 1、知识点 2、任务 2、计划安排 1（仅填写日期的步骤）、评估 0；知识点资源关联包含新导入资源。
   - GET 草稿返回 `status=applied` 与 `appliedResult`；资源/知识点/任务/计划 ID 与公开只读 API 结果逐一相等，artifact 数量 7。
   - 同版本重复 POST 返回 200 且结果对象与首次一致（幂等）。
   - 刷新页面后仍显示已应用、知识结构入口可见、目标输入禁用，应用按钮不再出现。

### 实际执行

```bash
cd frontend
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/learning-path.spec.ts --reporter=list
# 4 passed (25.7s)
```

- 新增完整闭环用例此前单独运行 1/1，再 `--repeat-each=2` 2/2 通过；本轮修正旧用例资源登记后整文件 4/4 通过。
- `node scripts/run-tests.mjs run src/pages/projects/LearningPathSection.test.tsx`：1 file / **15 tests passed**。
- `npm run typecheck`、`npm run lint`：通过（无输出错误）。

### 清理证据

测试结束后直接查询隔离库，以下表均为 0：`learning_projects`、`resources`、`resource_projects`、`learning_path_drafts`、`learning_path_candidates`、`learning_path_artifacts`、`mentor_credentials`、`tasks`、`knowledge_chapters`、`knowledge_nodes`、`knowledge_node_prerequisites`、`knowledge_node_resources`、`plan_entries`、`assessments`、`assessment_questions`、`assessment_answers`、`resource_files`、`review_items`、`activities`。

- 审计中曾发现旧“可编辑路径”用例上传的资源未登记清理，已在用例中补 `createdResources.push(resource.id)`，并手工删除该历史残留；本轮完整重跑后无新增残留。
- 仅剩 `users` 2 行与 `sessions` 23 行（测试账号与登录会话，属于账号夹具，不是学习数据）。

### 未验证项

- 数据库方言：全部为 SQLite；未实测 PostgreSQL。
- 未使用真实模型或公网搜索站点，生成内容来自 Fake Runtime。
- 5.4 的最终后端/前端整体回归、OpenSpec strict 与人工浏览器验收仍未执行。

## 5.4 自动化最终回归与验收（2026-12-06）

### 环境

- 隔离数据库：`backend/var/e2e-guided-path-final-20261206.db`（迁移到 `0033`，账号 `bob` / `demo`），与 8020 手工验收库分离。
- 隔离服务：后端 `127.0.0.1:8021`（`OT_MENTOR_FAKE_RUNTIME=true`）、前端 `127.0.0.1:5181`（hybrid 数据源指向 8021）。
- PostgreSQL：一次性容器 `opentutor-pg-lp-20261206`（`postgres:18`，`127.0.0.1:55432`），每个用例新建并销毁独立数据库；未复用或删除任何既有容器/数据库。
- 共享验收服务 `8020`（真实 runtime）与 `5180`：`5180` 全程未动；`8020` 在会话重启时被外部终止，随后用原环境变量（`OT_MENTOR_FAKE_RUNTIME=false`）在原端口重启并确认健康，未改动其数据库或账号数据。结束时两者均返回 200。

### 后端

```bash
cd backend
uv run pytest tests -q          # 810 collected, exit 0, 全绿
uv run mypy app                 # Success: no issues found in 103 source files
uv run ruff check               # All checks passed!
uv run ruff format --check      # 195 files already formatted
```

- `pytest.ini_options.addopts` 自带 `-q`，命令行再加 `-q` 后为 `-qq`，因此不打印逐项统计；用 `--collect-only` 确认共 **810** 项，整轮 100% 通过、退出码 0。
- 首次全量运行出现过 1 次 `test_question_bank_import.py::test_import_accepts_bom_and_rejects_bad_header` 的 **setup ERROR**：Windows 上 Alembic 迁移时临时 SQLite 文件被占用（`PermissionError`），未进入测试体；完整重跑所有 810 项通过，判定为环境瞬态，不是本变更缺陷。

### 前端

```bash
cd frontend
node scripts/run-tests.mjs run --maxWorkers=2   # 1015 passed (1015)
npm run typecheck                               # 通过
npm run lint                                    # 通过
npm run build                                   # 通过（仅有 chunk > 500 kB 提示）
```

- 修复了 3 处与当前 `SourceNotice` 契约不一致的旧断言：真实数据（`all-api`）按设计不再渲染来源页脚，`PlanPage.test.tsx`、`e2e/tasks.spec.ts`、`e2e/plan.spec.ts` 改为断言页脚不存在；这不是放宽断言，而是对齐已记录的产品行为。
- `e2e/plan.spec.ts` 的周视图断言改为从“明天”进入周视图，避免在周日运行时“明天不属于本周”的日期依赖。

### 浏览器自动化（Playwright）

```bash
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/learning-path.spec.ts
# 4 passed

OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/learning-path.spec.ts \
  -g "完整应用闭环" --repeat-each=2
# 2 passed

OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test \
  e2e/learning-path.spec.ts e2e/auth-and-projects.spec.ts e2e/project-delete.spec.ts \
  e2e/resources.spec.ts e2e/knowledge.spec.ts e2e/tasks.spec.ts e2e/plan.spec.ts
# 24 passed (2.3m)
```

- 覆盖：草稿零正式记录 → 显式确认 → 正式资料/章节/知识点/任务/计划/artifact 落库 → 刷新恢复；项目、资源、知识结构、任务、计划与项目删除页面均能正确显示学习路径创建或关联的记录。
- 自动化视觉检查（Playwright 脚本，非人工点测）：桌面 1440px 与移动 390px 截图存于 `.scratch/guided-learning-path/visual-5.4/`：
  - `desktop-confirm.png`：确认框展示项目、目标、reviewed version、步骤数与已填日期计划数；
  - `desktop-error.png`：注入 503 后显示“应用没有完成”和“重试应用”；
  - `desktop-applying.png`：提交期间显示“正在应用…”，编辑控件禁用；
  - `desktop-applied.png`：已应用卡片、资料/知识结构/任务入口可点击、页面只读；
  - `mobile-confirm.png`：390px 下确认框完整可读，横向溢出 0px。
- 控制台仅有登录前 401 与刻意注入的 503；无其它错误。

### PostgreSQL

- 新容器上 `alembic upgrade head` 成功，`ot_alembic_version = 0033_learning_path_applied_state`。
- 每个用例独立新建数据库并迁移，运行学习路径事务/并发定向套件：

```bash
uv run pytest -p ot_pg_plugin \
  tests/test_learning_path_apply_api.py tests/test_learning_path_source_race.py \
  tests/test_learning_path_apply.py -q
# 18 passed
```

- 覆盖：同版本幂等、双连接并发领取、应用与项目删除/资源解除关联/候选删除两种先后顺序、原子写入与失败回滚。
- 未在 PostgreSQL 上运行全部 810 项后端套件；SQLite 全量与 PostgreSQL 定向结果分别记录，未互相替代。

### 清理与工作区

- 组合 E2E 与视觉检查结束后查询隔离库：项目、资源、草稿、候选、artifact、凭据、任务、章节、知识点及关系、计划、评估、活动、资源文件均为 **0**；仅保留 `users` 2 行、`sessions` 与 `alembic_version`。
- 视觉脚本首次运行时，项目删除按产品语义保留了已导入资源；已通过 API 删除该两个资源并清理一次性数据库中的活动历史。该库为本次专用测试文件，未触碰手工验收库。
- 工作区保持原混合未提交状态（HEAD `b3ae81d`），未 reset/checkout/清理/暂存/提交/push。

### 未验证边界

- 全部生成使用 Fake Runtime，未验证真实模型输出质量、真实搜索站点内容或 Provider 行为。
- 自动化视觉检查只证明截图与控件状态，不等同于人工审美走查。
- PostgreSQL 仅验证学习路径定向路径，未覆盖全量后端套件。
