# 阶段 2 首批实现记录（错题收藏 → 待复习 → 复练）

日期：2026-11-28
状态：已实现并完成 API/浏览器验证；6.4 人工验收待确认。

## 实现

- 迁移 `0020_question_bank`：`question_bank_items`（快照 + 原始错答 + 来源）、`review_items`、
  `question_bank_attempts`，唯一约束与索引按设计。
- `app/domain/question_bank.py`：收藏（仅已提交错题、快照、重复/并发返回同一条）、列表/详情
  （首次复练前 `revealed=false`，隐藏答案/解析/来源）、复练尝试、加入待复习与改期。
- 删除：`delete_question_bank_for_project`（尝试 → 复习 → 题库）接入 `ProjectService.delete_project`；
  `detach_question_bank_from_assessment` 接入 `AssessmentService.delete`，清空引用保留快照。
  不依赖 SQLite 外键级联。
- 共享规则：`app/domain/grading.py` 的 `grade_single_choice` 同时用于评估提交与复练；
  `app/domain/source_access.py` 统一来源失效规则，结果与题库共用。
- 计划：`GET /api/plan` 增加 `reviewEntries`，任务条目与摘要不变（`review_entries` 独立投影）。
- 前端：结果页错题「收藏到题库」、`/question-bank` 题库页（筛选、加入待复习、改期、去复练）、
  `/question-bank/:itemId` 复练页（首次提交前隐藏答案，提交后显示原始错答/各次尝试/解析/来源），
  计划页待复习区。导航新增「题库」。

## 验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **682 passed**（题库 API 5、来源快照 1、迁移 0020、既有评估/计划回归） |
| `ruff check` / `ruff format --check` / `mypy app` | 通过（90 文件） |
| `npm run lint` / `npm run typecheck` | 通过 |
| `node scripts/run-tests.mjs run --maxWorkers=4` | **939 passed / 54 文件** |
| `npm run build` | 通过 |
| `npx openspec validate --changes --strict` | 17 passed / 0 failed |
| `npx playwright test e2e/question-bank.spec.ts --workers=1` | **2 passed**（fixme 已移除） |

浏览器用例实际断言：错题收藏后入口不可重复点击、API 重复收藏同 id；加入待复习/重复加入同 id、
改期后计划摘要与加入前一致；复练前无解析/来源，先错后对两次尝试 `[false, true]`、原始错答选项一致；
刷新后历史仍在；移出资料后来源失效；跨项目列表为空、跨账号按 id 404 且不泄露标题。

## 验收环境

- 前端：http://localhost:5180，账号 `qa-mentor` / `qa-mentor-pass`
- 后端：http://127.0.0.1:8020（`OT_MENTOR_FAKE_RUNTIME=true`，出题使用确定性假运行时）
- 测试数据：项目「Tensor Reading Acceptance」；评估 `39b3d240-7c36-494b-bef1-e469de97eda1`
  （1 / 2 分，第 2 题错，来源为 `photosynthesis-note.md`）。
  打开该评估结果即可收藏第 2 题，再进入「题库」加入待复习、从计划打开并复练。

## 未验证 / 后续

- PostgreSQL 未实机验证；删除与唯一约束按 SQLite 行为实现并在 SQLite 上验证。
- CSV 批量导入与知识点关联属于阶段 2 下一批，未实现。

## 复核回修（2026-11-28）

1. **并发收藏/复习不再 500**：唯一冲突（含 SQLite busy）后回滚，轮询直到看见已提交的赢家记录，
   两个请求都成功并返回同一 id；修复了回滚后访问已过期 ORM 属性导致的 `MissingGreenlet`。
2. **复练响应返回本次写入**：`add_attempt` 改为一条条件 `INSERT ... SELECT`（同时校验条目归属），
   直接返回本次尝试；不再取「最后一条」尝试（并发时会拿到别人的成绩）。SQLite busy 时重试。
3. **删除交错不再留孤儿**：项目清理先删题库条目，再按先前收集的 id 删尝试与复习；复练插入的条件
   SELECT 在条目已删时插入 0 行并返回 404。新增交错并发回归与孤儿行断言。
4. **结果页收藏状态来自服务端**：题库条目暴露 `assessmentId`/`assessmentQuestionId`；结果页读取项目
   题库列表恢复「已收藏」，并链接到对应题库条目；刷新后仍在。E2E 增加刷新后的入口断言。

复核后验证：后端 **686 passed**（含 4 条并发/删除交错用例）、前端 **940 passed / 54 文件**、
`npm run build` 通过、Playwright `question-bank.spec.ts` **2 passed**、OpenSpec strict 17/17。

## 删除交错一致性回修（2026-11-28，第二轮）

- 收藏与加入复习改为**单条条件 `INSERT ... SELECT`**：插入语句自身要求所属项目、已完成评估、
  题目与错答（或题库条目）仍存在且归当前账号，且尚无重复记录。删除先完成时插入 0 行并返回 404，
  零残留；写入先完成时，删项目按既有清理删除，删评估清空引用保留快照。
- 移除依赖 `IntegrityError` 的「插入失败再查」路径，消除回滚后访问过期 ORM 属性的问题。
- 新增三条交错回归（用内部写入口暂停首个插入）：删项目 vs 收藏、删评估 vs 收藏、删项目 vs 加入复习，
  均断言 404 且目标表零行。

复核后验证：后端 **689 passed**（并发/交错 7 项）、前端 940 passed / 54 文件、`npm run build` 通过、
Playwright `question-bank.spec.ts` **2 passed**、OpenSpec strict 17/17。


## PostgreSQL 18 验证与回修（2026-11-28，第三轮）

- **迁移 0014**：PostgreSQL 的主键约束会创建 schema 级唯一索引，新旧临时表不能同名。
  临时表主键改为 `pk_mentor_credentials_multi` / `pk_mentor_credentials_single`；升级后表名仍是
  `mentor_credentials`。临时 PG18 库上 `upgrade head`（含 0014 → 0020）与 `downgrade base` 往返通过。
- **并发唯一冲突**：PostgreSQL 下两个请求可能同时通过 `NOT EXISTS` 再撞 `23505`。收藏与复习在
  捕获唯一冲突后回滚并读取已提交的赢家，两个请求返回同一条记录。
- **未提交删除的隔离**：收藏/复练/加入复习在插入前对项目、评估或题库条目取 `FOR UPDATE`；
  项目与评估删除也在清理前取同一行锁。删除先执行未提交时，写入等待，提交后看到依赖已消失并
  返回 404、零残留。
- 临时 PG 容器内验证脚本：`.scratch/question-bank-and-review/pg_verification.py`，结果全部 PASS：
  并发收藏同一 ID/单行、并发复习同一 ID、删除项目未提交时收藏等待且最终 404 无孤儿、
  删除评估未提交时同样 404 无快照。
