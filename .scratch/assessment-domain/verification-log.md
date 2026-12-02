# assessment-domain 执行证据

对应规格：`openspec/changes/archive/2026-12-03-assessment-domain/`。
本文件只记录**实际执行过什么、结果如何**，不重复规格内容。

环境：Windows 11 · Python 3.x（`backend/.venv`）· Node 24 · Chrome（Playwright `channel: chrome`）
后端 `http://127.0.0.1:8020`，前端 `http://127.0.0.1:5180`
前端环境：`VITE_OT_DATA_SOURCE=hybrid`、
`VITE_OT_HYBRID_DOMAINS=projects,resources,tasks,knowledge,assessments`、`VITE_OT_AUTH_MODE=session`

## 1. 后端

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **373 passed**, 1 warning（starlette TestClient deprecation，既有） |
| `uv run pytest tests/test_assessments_api.py` | **33 passed**（含四舍五入、阈值边界、章节删除断开关联） |
| `uv run pytest tests/test_migrations.py` | **16 passed**（含 0010 建表与逐条回退） |
| `uv run ruff check .` | All checks passed |
| `uv run ruff format --check .` | 94 files already formatted |
| `uv run mypy app tests` | Success: no issues found in 82 source files |

迁移往返（**临时库**，不触碰开发库）：

```bash
OT_DATABASE_URL="sqlite+aiosqlite:///./var/migration-check.db" \
  uv run alembic upgrade head && uv run alembic downgrade base && uv run alembic upgrade head
uv run alembic current   # 0010_assessments (head)
```

开发库只做了 `upgrade head`（新增评估四张表，不改既有表）。

## 2. 前端

| 命令 | 结果 |
| --- | --- |
| `npm test`（经 `scripts/run-tests.mjs`） | **453 passed / 28 files** |
| `npm run lint` | 通过 |
| `npm run typecheck` | 通过 |
| `npm run build` | 通过（既有 chunk > 500 kB 警告） |

新增用例：

```text
AssessmentPage.test.tsx 8 · ProjectAssessmentsSection.test.tsx 5 · AssessmentFormDialog.test.tsx 3
learning.api.test.ts 96（+15：评估请求、解析、掌握度解析）
learning.test.ts 88（+7：Mock 全流程、掌握度派生与四舍五入、删除清理）
use-learning-data.test.tsx 24（+4：键与失效范围）
```

## 3. Playwright E2E

```bash
npx playwright test e2e/assessments.spec.ts   # 4 passed (15.0s)
npm run test:e2e                              # 21 passed (1.2m)
```

覆盖：评估完整闭环（创建 → 作答 → 结果 → 掌握度 100% 掌握 → 证据可跳转 → 刷新 →
删除后回到未评估）、答错时结果与掌握度（0% 学习中）、跨账号隔离（页面「未找到」+
API 读/改/删/提交/结果 404）、删除项目连带删除评估与知识点。

### 首次失败与修复（如实记录）

| 失败 | 原因 | 修复 |
| --- | --- | --- |
| 作答页找不到选项 | 后端题号从 0 开始，界面显示「第 0 题」 | 题号改为 1 起始（后端 `position = offset + 1`） |
| 结果页断言匹配到 2 个元素 | 页头得分与题目得分文案相同 | 断言改用 `.first()` |
| 知识点仍显示「未评估」 | **前端解析层丢弃了 `mastery` 字段**（知识结构阶段只解析了基础字段） | 补齐 `parseMastery` / `parseEvidenceRef`，并加 3 条解析用例 |

第三处是这一轮最重要的发现：后端算对了，前端没读——只测 API 是看不出来的。

### 数据清理验证

E2E 结束用创建者账号独立登录，按「评估 → 知识点 → 章节 → 任务 → 资源 → 项目」删除。
多轮运行后复查 `GET /api/projects|assessments|tasks|resources|knowledge/*`：
没有 `E2E ...` 残留（开发库里有 1 个手工项目「67」与任务「1664」，时间戳早于本轮，
属于用户数据，**未删除**；调试期间我自己创建的两个 `dbg/debug` 项目已删除）。

## 4. 浏览器验证（playwright-cli / E2E）

- 项目评估页签：草稿显示「开始作答」，已完成显示得分与「查看结果」；
- 作答页：选项可点、未答完时提交按钮禁用并说明原因；
- 结果页：正确答案与本人选择分别标出，得分与总分一致；
- 知识点详情：「掌握 100% · 1 条证据」，证据来源是「评估「…」」并可跳到结果；
- 删除评估后知识点回到「未评估」。

## 5. TDD 记录（含偏差）

| 范围 | 做法 | 结果 |
| --- | --- | --- |
| 后端（模型 / 迁移 / 领域 / API） | 先实现，后补 `test_assessments_api.py`（29 条） | **偏差**：没有红灯 |
| 前端数据层（API / Mock / hooks） | 先实现，后补用例 | **偏差**：同上 |
| 页面与组件 | 实现后补 `AssessmentPage` / `ProjectAssessmentsSection` 用例；E2E 抓到题号从 0 开始与 mastery 未解析两个真实缺陷，修复后复跑 | 部分红灯 |

如实说明：与 task-domain / knowledge-domain 相同，后端与数据层是"先实现、后测试"。

## 6. 未执行 / 未验证

- **PostgreSQL**：未在真实 PostgreSQL 上验证（迁移只在 SQLite 往返）。
- **并发**：双人同时提交同一评估的竞争行为未验证（SQLite 串行写，未做并发测试）。
- 主观题、AI 批改、重考/多次尝试不在本阶段，未实现也未伪测。
- 人工验收：尚未由用户完成。

## 7. OpenSpec 校验

```bash
openspec validate assessment-domain --strict   # Change 'assessment-domain' is valid（exit 0）
```

## 8. 代码审查

按项目级 `code-review` Skill 跑了两条轴（Standards / Spec），发现与处理见
`review-findings.md`。修复的关键问题：

- 编辑草稿「只改标题」会静默重置所有正确答案（改为 `questionsDirty` 跟踪）；
- 后端 `round()` 与前端 `Math.round` 在 84.5 处不一致，等级会翻转（改为整数 half-up）；
- 前端解析层曾丢弃 `mastery`（首轮 E2E 发现，已补解析与用例）；
- 删除项目 / 删除知识节点未失效评估缓存；
- 演示评估的证据被标成「实测记录」；来源标注漏标项目 / 知识点领域；
- 多处「评估尚未接入 / 不含 mastery」的过期注释与文档；
- `correctIndex` 默认值兜底、阈值边界与章节删除缺用例。
