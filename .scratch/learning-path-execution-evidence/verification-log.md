# 学习路径执行与证据回流验证记录

## 环境

- 隔离数据库：`backend/var/e2e-guided-path-final-20261206.db`（迁移到 `0033`，账号 `bob`/`demo`）。
- 隔离服务：后端 `127.0.0.1:8021`（`OT_MENTOR_FAKE_RUNTIME=true`）、前端 `127.0.0.1:5181`。
- 一次性 PostgreSQL：`postgres:18` 容器，`127.0.0.1:55432`，每个用例新建并销毁独立数据库；结束后删除容器。
- 未使用真实模型或公网搜索。

## 后端

```bash
uv run pytest tests/test_learning_path_execution.py tests/test_learning_path_apply_api.py \
  tests/test_learning_path_source_race.py tests/test_learning_path_drafts.py -q
# 40 passed, 1 skipped
```

- 定向套件共 40 项通过、1 项跳过（SQLite 环境跳过 PostgreSQL 隔离专项）。
- 全量后端：`uv run pytest tests -q` 收集 **823** 项，exit 0，无 FAILED/ERROR；1 项跳过（SQLite 环境跳过 PostgreSQL 隔离专项）。
- `tests/test_learning_path_execution.py` 覆盖：已应用步骤/任务/资料、原始与当前计划日期、改期/移除、未评估、任务完成不产生掌握、单评估、共享评估（含路径外节点）、练习不计掌握、节点删除、任务删除、资源移出项目、跨账号 404、未应用 422、非法 `today` 422。
- SQLite 快照测试（资源解除关联、任务删除、项目删除三种交错）：`PRAGMA journal_mode=delete`、`busy_timeout=5000ms`。读事务持有 SHARED 锁时，写事务提交被阻塞；读事务内两次查询看到同一快照，读事务结束后新连接看到新提交。测试用 0.2s 有界等待和 5s 超时，不无限挂起。
- PostgreSQL 定向（真实 PG，临时 conftest 为每个用例新建并迁移数据库）：**23 passed, 1 skipped**。执行视图套件覆盖资源解除关联、任务删除、项目删除三种读/写交错，并断言 `SHOW transaction_isolation=serializable`、`transaction_read_only=on`；`postgresql_readonly=True` 与 `SERIALIZABLE` 同时设置，应用代码不按方言分支。
- 跳过的 1 项是既有 `test_apply_waits_for_unlink_transaction_and_then_fails`：它用绕过项目锁的裸 DELETE 模拟解除关联，在 PostgreSQL MVCC 下 apply 看到旧快照会成功；真实解除关联服务会先锁项目行。该用例保留在 SQLite 语义下验证等待，PostgreSQL 以顺序场景和锁序测试覆盖。全量后端套件未在 PostgreSQL 运行。
- `GET /api/learning-path/drafts/{id}/execution?today=`：显式快照事务、camelCase 响应；未应用 422、跨账号/不存在 404、非法日期 422；不返回资源原文。端点写入 `backend/README.md`。

## 前端

```bash
node scripts/run-tests.mjs run --maxWorkers=2   # 1023 passed
npm run typecheck                               # 通过
npm run lint                                    # 通过
npm run build                                   # 通过（仅 chunk 体积提示）
```

- 新增解析测试：执行响应、练习题目与未知证据状态拒绝；组件测试覆盖未评估、共享聚合、评估完成时间、练习题目链接与最近结果、节点删除、资源移出、任务删除、错误重试；评估页 `nodeId/create` 预选测试。
- 执行区提供“针对本步骤做评估”和“管理本步骤练习”入口；未关联时只显示通用提示。

## 浏览器自动化

```bash
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/learning-path-execution.spec.ts --repeat-each=2
# 6 passed
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test \
  e2e/learning-path.spec.ts e2e/assessments.spec.ts e2e/tasks.spec.ts
# 12 passed
```

- 完整链路：应用路径 → 执行区（未评估）→ 任务页完成 → 从步骤入口打开评估页并确认预选知识点 → **界面录入题目并创建** → 作答提交 → 执行区显示“本知识点掌握 100%” → 刷新恢复。
- 边界：改期后当前日期更新且原日期保留、移除后不再产生到期提示；资源移出项目后无阅读入口；任务与节点删除后显示明确状态；390px 无横向溢出。
- 清理：项目、资源、草稿、候选、artifact、凭据、任务、知识点、计划、评估、题库、复习、资源文件均为 0；一次性数据库中按产品语义保留的活动历史随后删除，仅保留账号/会话。

## 未验证

- 真实模型质量、真实搜索站点内容。
- PostgreSQL 全量后端套件；仅学习路径执行/应用/来源竞争定向通过。
- 自动化测试与截图不等同于人工验收。

## 复核回修（2026-12-06）

- 读取交错：SQLite 与真实 PostgreSQL 均覆盖资源解除关联、任务删除、项目删除三种读写交错；读事务内看到同一旧快照，结束后新读取看到新提交。SQLite `journal_mode=delete`、`busy_timeout=5000ms`，读事务阻塞写提交；PostgreSQL 分支先用 `asyncio.wait_for(commit_task, 5s)` 断言写事务已提交，再执行读事务内第二次查询，证明是快照隔离而非时序巧合。
- 只读：PostgreSQL 连接同时设置 `SERIALIZABLE` 与 `postgresql_readonly=True`，测试断言 `transaction_isolation=serializable`、`transaction_read_only=on`；应用代码仍不按方言分支。
- 低分建议：原因包含聚合总得分/满分（如“1/2 分（50%）”）并在共享评估时注明整份成绩。
- 执行视图：评估显示完成时间；练习按题返回题干、作答次数、答对次数、最近结果与题库链接。
- 题库题目当前没有独立删除或“移出项目”的 API；可验证的操作是解除知识点关联，解除后题目与尝试不再出现在执行视图。题目删除属于题库领域缺口，不在本变更内。
