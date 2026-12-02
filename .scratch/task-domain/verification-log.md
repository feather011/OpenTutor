# task-domain 执行证据

对应规格：`openspec/changes/archive/2026-12-03-task-domain/`（proposal / specs / design / tasks）。
本文件只记录**实际执行过什么、结果如何**，不重复规格内容。

环境：Windows 11 · Python 3.x（`backend/.venv`）· Node 24 · Chrome（Playwright `channel: chrome`）
后端 `http://127.0.0.1:8020`，前端 `http://127.0.0.1:5180`
前端环境：`VITE_OT_DATA_SOURCE=hybrid`、`VITE_OT_HYBRID_DOMAINS=projects,resources,tasks`、`VITE_OT_AUTH_MODE=session`

## 1. 后端

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **303 passed**, 1 warning（starlette TestClient deprecation，既有） |
| `uv run pytest tests/test_tasks_api.py` | **21 passed**（含「重启后仍存在」持久化与 PATCH 拒绝更换项目） |
| `uv run ruff check .` | All checks passed |
| `uv run ruff format --check .` | 81 files already formatted |
| `uv run mypy app tests` | Success: no issues found in 71 source files |

迁移往返（**临时库**，不触碰开发库）：

```bash
OT_DATABASE_URL="sqlite+aiosqlite:///./var/migration-check.db" \
  uv run alembic upgrade head && uv run alembic downgrade base && uv run alembic upgrade head
uv run alembic current   # 0008_tasks (head)
```

开发库只做了 `upgrade head`（新增 `tasks` 表，不改既有表）。

## 2. 前端

| 命令 | 结果 |
| --- | --- |
| `npm test`（经 `scripts/run-tests.mjs`） | **367 passed / 23 files** |
| `npm run lint` | 无输出（通过） |
| `npm run typecheck` | 通过 |
| `npm run build` | 通过（既有 chunk > 500 kB 警告） |

分文件（JSON reporter 实测）：

```text
TasksPage.test.tsx 20 · ProjectTasksSection.test.tsx 4 · learning.api.test.ts 66
learning.test.ts 70 · use-learning-data.test.tsx 16 · use-learning-data.mock-mode.test.tsx 5
SourceNotice.test.tsx 9 · source.test.ts 35 · 其余 15 个文件合计 139
```

## 3. Playwright E2E

```bash
npm run test:e2e                         # 13 passed (41.2s)；修复收口后再跑一次 13 passed (42.5s)
npx playwright test e2e/tasks.spec.ts    # 4 passed (15.2s)，三轮运行均通过
```

覆盖：任务完整工作流（创建 → 进行中 → 完成 → 刷新 → 重新打开 → 编辑 → 删除）、
状态/项目筛选、跨账号隔离（列表不可见 + API 读/改/删 404）、删除项目时任务级联消失。

### 第一轮失败与修复（如实记录）

| 失败 | 原因 | 修复 |
| --- | --- | --- |
| `expect(locator).toBeVisible()` 找不到 `0/1` | 用例访问 `/projects/<id>/overview`，而**概览就是项目根路由**，该 URL 命中 404 页 | 改用 `/projects/<id>` |
| `locator.check: Clicking the checkbox did not change its state` | 完成动作要等服务端往返后复选框才变选中；Playwright 的 `check()` 要求点击后**立即**变选中 | 改为 `click()` + 等待复选框进入禁用态（`toBeDisabled`），并把状态断言锚定到具体任务行而非筛选条上的同名文案 |

### 数据清理验证

E2E 结束用创建者账号独立登录，按「任务 → 资源 → 项目」删除本次创建的数据。
多轮运行（全量 2 次 + 任务用例 3 次）后通过 API 复查 `GET /api/projects` 与
`GET /api/tasks`：**0 条残留**
（仅剩人工调试时创建的 1 个项目 / 1 个任务，已手动删除）。

## 4. 浏览器验证（playwright-cli）

在 `hybrid` + `projects,resources,tasks` 环境下，用 bob 登录：

- `/tasks` 底部来源标注为「真实数据 · 数据来自 OpenTutor 后端，是真实记录」；
- 点击任务复选框后，复选框变为选中且禁用、状态徽标变「已完成」，刷新后保持；
- 项目的任务页签与 `/tasks?project=` 显示同一份任务；
- 调试数据（1 项目 + 1 任务）用 API 删除后 `GET /api/projects` 为 `[]`。

## 5. TDD 记录（含偏差）

| 范围 | 做法 | 结果 |
| --- | --- | --- |
| `TasksPage` | 先写 19 条用例（后续补到 20 条） → 运行：模块不存在，1 file failed / 0 test | 红 |
| 同上 | 实现页面 → 再跑：2 条失败（加载中计数显示 `0`；「清除筛选」出现两次） | 红 |
| 同上 | 修 `countFor` 在加载时返回「—」、删除空状态里的重复按钮 → 19 passed | 绿 |
| `ProjectTasksSection` | 先写 4 条用例 → 4 failed（找不到新建/编辑/删除入口） | 红 |
| 同上 | 实现页签写操作 → 4 passed | 绿 |

**偏差（如实说明）**：后端（模型、迁移、领域、API）与前端 API 客户端 / Mock / 分派
在本轮会话中**先实现、后补测试**，没有先经历红灯。补齐的用例是 `test_tasks_api.py`（21 条）
与 `learning.api.test.ts` 的任务段落（11 条），它们验证的是已经写好的行为——这属于回归
覆盖，不是 TDD 的红绿循环。后续前端页面与项目页签部分严格按红 → 绿执行。

## 6. 未执行 / 未验证

- **PostgreSQL**：未在真实 PostgreSQL 上验证（迁移只在 SQLite 往返）。见
  `docs/architecture/backend-foundation.md` §10.1 清单。
- **多用户并发**：E2E 串行执行（`workers: 1`），没有验证并发写入。
- 人工验收：尚未由用户完成。

## 7. 代码审查

按项目级 `code-review` Skill 跑了两条轴（Standards / Spec），发现与处理记录见
`review-findings.md`。审查后修复的问题包括：Mock 删项目不删任务、删项目不失效任务缓存、
Mock 缺后端同款校验、`PATCH projectId` 静默忽略、项目任务页签缺来源标注、
任务缓存失效的身份维度错配、`TaskService.set_status` 死代码；并补了重启持久化用例。
