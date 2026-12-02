# study-plan 验证记录

日期：2026-11-23（本地开发环境，Windows + SQLite）

本文件记录**实际执行过**的检查与结果。未执行的检查会明确标注；测试通过不等同于人工验收通过。

## 1. 后端

| 命令 | 范围 | 结果 |
| --- | --- | --- |
| `uv run pytest` | 全量 | **411 passed, 1 warning**（Starlette/httpx 弃用警告，非本变更） |
| `uv run ruff check .` | 全量 | 通过 |
| `uv run ruff format --check .` | 全量 | 108 files already formatted |
| `uv run mypy app tests` | 全量 | Success: no issues found in 94 source files |
| `uv run alembic upgrade head` | 开发库 | `0011_activities → 0012_plan_entries`，`alembic current` 显示 `0012_plan_entries (head)` |
| `uv run alembic upgrade head → downgrade base → upgrade head` | 临时库 `var/plan-roundtrip.db` | 往返成功，最终 `0012_plan_entries (head)`；临时库已删除 |

计划相关用例（`backend/tests/test_plan_api.py` 19 条 + `test_plan_service.py` 1 条）：安排派生字段、跨账号 404、已完成 422、
重复安排 409、移动、取消后任务保留且回到候选、区间过滤与非法区间 422、候选排除、
摘要只统计已到日期、未来不拉低完成率、0 分母为 `null`、half-up、任务状态/编辑反映、
截止日期不同步、删除任务/项目级联、重启持久化。

## 2. 前端静态检查

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过（0 error / 0 warning） |
| `npm run build` | 成功；仅有既有的单 chunk >500 kB 提示 |

## 3. 前端单元测试

| 命令 | 结果 |
| --- | --- |
| `node scripts/run-tests.mjs run` | **34 files / 560 tests passed** |

新增计划相关：`learning.test.ts`（Mock 计划语义 15 条）、`learning.api.test.ts`（计划契约 12 条）、
`use-learning-data.test.tsx`（键与失效 9 条）、`PlanPage.test.tsx` 25 条、`PlanEntryRow.test.tsx` 10 条、
`date-utils.test.ts` 9 条、`ScheduleTaskDialog.test.tsx` 6 条。

## 4. 端到端（真实浏览器 + 真实后端 + SQLite）

环境：后端 `uvicorn app.main:app --port 8020`，前端 `npm run dev --port 5180`，
`VITE_OT_DATA_SOURCE=hybrid`，`VITE_OT_HYBRID_DOMAINS` 含 `studyPlan`，账号 bob / demo。

| 命令 | 结果 |
| --- | --- |
| `npm run test:e2e -- e2e/plan.spec.ts` | 2 passed |
| `npm run test:e2e -- e2e/plan.spec.ts --repeat-each=3` | **6 passed（连续三轮）** |
| `npm run test:e2e` | 25 passed / 1 failed（见下） |
| 运行后 API 复核 | bob 在 11-01–12-31 区间内计划条目 **0**；标题含 `E2E ` 的任务 **0**、项目 **0** |

`plan.spec.ts` 覆盖：安排（默认日期、候选消失、重复 409）、跨项目同日、周视图与点入日视图、
移动（截止日期不变）、完成（任务侧 `completedAt`）、重新打开、编辑任务同步、刷新与重新登录持久化、
移除后任务保留、删除任务/项目清理、摘要只统计已到日期、跨账号隔离与 404。

**唯一失败的 E2E**：`activities.spec.ts:136 跨账号隔离：看不到别人的活动`。
失败原因是 demo 账号里存在**用户已有的 7 条历史活动**（2026-11-22 的「创建了任务「1664」」等），
而该用例断言 demo 的 `/api/activities` 必须为空。这些记录不是本次测试创建的（本次计划用例以
demo 身份只做登录与读取，写入均为 404），因此未删除用户数据、未改动该用例。属于既有用例对环境
的假设缺陷，与 study-plan 无关。

## 5. 代码审查

项目级 `.claude/skills/code-review` 两轴并行审查；发现与处理逐条记录在
`review-findings.md`。实质修复（契约字段、Mock 语义、分组、失效用例、并发分支、
缺省日期、日历弹层、错误提示）后已复跑上述检查。

## 6. 浏览器验证（人工可复现路径）

已通过 Playwright 驱动真实浏览器完成，见第 4 节；未另行做人工点击验收。

## 7. 未验证事项

- 未在 PostgreSQL 上验证 `0012_plan_entries`（本地只有 SQLite）。
- 未做人工验收；交付后需用户确认产品语义与交互。
- 未测试真实移动端触摸交互，仅验证了周视图的横向滚动样式。
