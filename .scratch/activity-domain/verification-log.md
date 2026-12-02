# activity-domain 执行证据

对应规格：`openspec/changes/archive/2026-12-03-activity-domain/`。
本文件只记录**实际执行过什么、结果如何**，不重复规格内容。

环境：Windows 11 · Python 3.x（`backend/.venv`）· Node 24 · Chrome（Playwright `channel: chrome`）
后端 `http://127.0.0.1:8020`，前端 `http://127.0.0.1:5180`
前端环境：`VITE_OT_DATA_SOURCE=hybrid`、
`VITE_OT_HYBRID_DOMAINS=projects,resources,tasks,knowledge,assessments,activities`、
`VITE_OT_AUTH_MODE=session`

## 1. 后端

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **390 passed**, 1 warning（starlette TestClient deprecation，既有） |
| `uv run pytest tests/test_activities_api.py` | **16 passed**（含评估草稿编辑、超长名称截断） |
| `uv run pytest tests/test_migrations.py` | **17 passed**（含 0011 建表、无外键断言、逐条回退） |
| `uv run ruff check .` | All checks passed |
| `uv run ruff format --check .` | 100 files already formatted |
| `uv run mypy app tests` | Success: no issues found in 87 source files |

迁移往返（**临时库**，不触碰开发库）：

```bash
OT_DATABASE_URL="sqlite+aiosqlite:///./var/migration-check.db" \
  uv run alembic upgrade head && uv run alembic downgrade base && uv run alembic upgrade head
```

开发库只做了 `upgrade head`（新增 `activities`，不改既有表）。

## 2. 前端

| 命令 | 结果 |
| --- | --- |
| `npm test`（经 `scripts/run-tests.mjs`） | **474 passed / 30 files** |
| `npm run lint` | 通过 |
| `npm run typecheck` | 通过 |
| `npm run build` | 通过（既有 chunk > 500 kB 警告） |

新增用例：

```text
ActivityList.test.tsx 6 · ProjectOverviewSection.test.tsx 4
WorkbenchPage.test.tsx 6（+2：活动展示与失败态）
ProjectsPage.test.tsx 17（+2：项目卡片最近活动）
learning.api.test.ts 101（+5：活动请求与解析）
use-learning-data.test.tsx 26（+2：活动键与失效；limit 进入键）
```

## 3. Playwright E2E

```bash
npx playwright test e2e/activities.spec.ts   # 3 passed (9.9s)，首次运行即通过
npm run test:e2e                              # 24 passed (1.4m)，连续两轮
```

覆盖：真实操作（建项目 → 加资源 → 建任务并完成 → 建评估并提交）产生六条活动 →
工作台 / 项目概览 / 项目卡片一致 → 刷新后仍在 → 跨账号不可见 →
删除项目后历史活动仍可读且不再渲染链接。

### 首次全量运行发现的问题（如实记录）

第一次全量 E2E 后，bob 账号残留 **37 条 `E2E ...` 活动**。原因有两个：

1. 清理函数在**业务删除之前**回收活动，而清理过程本身（删资源 / 任务 / 节点 / 项目）
   又会写新的"删除了……"活动；
2. 没有项目上下文的资源活动（`projectId = null`）按项目 id 匹配不到。

修复：清理改为在**所有业务删除之后**按「项目 id 或标题里的 `E2E ` 标记」循环回收
（列表单次最多 100 条，最多 5 轮）。修复后连续两轮全量 E2E，活动残留均为 **0**。

## 4. 浏览器验证

E2E 在真实浏览器完成工作台、项目概览、项目卡片三处展示与交互；另外用真实会话确认：

- 工作台「最近发生了什么」显示六条真实活动（创建项目 / 添加资源 / 创建并完成任务 /
  创建并完成评估），来源标注为「真实数据」；
- 项目概览只显示本项目的活动，项目卡片显示该项目最近一条；
- 删除项目后，工作台仍显示「删除了项目「…」」与更早的活动，且该行不再是链接。

## 5. TDD 记录（含偏差）

| 范围 | 做法 | 结果 |
| --- | --- | --- |
| 后端（模型 / 迁移 / 领域 / 写入点） | 先实现，后补 `test_activities_api.py`（14 条） | **偏差**：没有红灯 |
| 前端数据层与展示 | 先实现后补用例；E2E 首轮抓出清理顺序缺陷 | 部分红灯 |

## 6. 未执行 / 未验证

- **PostgreSQL**：迁移只在 SQLite 往返；`project_id` 无外键是设计选择，仍需在
  PostgreSQL 上确认删除项目不会误删活动。
- **并发**：同一业务操作并发提交时活动的写入顺序未做专门测试。
- 活动中心页面、筛选、统计按边界未实现。
- 人工验收：尚未由用户完成。

## 7. OpenSpec 校验

```bash
openspec validate activity-domain --strict   # Change 'activity-domain' is valid（exit 0）
```

## 8. 代码审查

按项目级 `code-review` Skill 跑了两条轴（Standards / Spec），发现与处理见
`review-findings.md`。修复的关键问题：

- 活动查询键漏了 `limit`，工作台（20）与项目列表（100）会共用同一份缓存；
- 评估草稿编辑不产生活动，与规格「meaningfully changed」不符；
- 项目概览活动卡片没有加载态，加载中会显示"还没有活动记录"；
- 多处「活动尚未接入后端 / 只有 projects 接了后端」的过期文档；
- 测试与审查前主动加固：活动标题只截断不拒绝、纯排序不记活动、资源关联比较先排序。
