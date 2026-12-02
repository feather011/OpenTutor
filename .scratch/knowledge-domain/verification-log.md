# knowledge-domain 执行证据

对应规格：`openspec/changes/archive/2026-12-03-knowledge-domain/`（proposal / specs / design / tasks）。
本文件只记录**实际执行过什么、结果如何**，不重复规格内容。

环境：Windows 11 · Python 3.x（`backend/.venv`）· Node 24 · Chrome（Playwright `channel: chrome`）
后端 `http://127.0.0.1:8020`，前端 `http://127.0.0.1:5180`
前端环境：`VITE_OT_DATA_SOURCE=hybrid`、
`VITE_OT_HYBRID_DOMAINS=projects,resources,tasks,knowledge`、`VITE_OT_AUTH_MODE=session`

## 1. 后端

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **339 passed**, 1 warning（starlette TestClient deprecation，既有） |
| `uv run pytest tests/test_knowledge_api.py` | **34 passed** |
| `uv run pytest tests/test_migrations.py` | **15 passed**（含 0009 建表与逐条回退） |
| `uv run ruff check .` | All checks passed |
| `uv run ruff format --check .` | 87 files already formatted |
| `uv run mypy app tests` | Success: no issues found in 76 source files |

迁移往返（**临时库**，不触碰开发库）：

```bash
OT_DATABASE_URL="sqlite+aiosqlite:///./var/migration-check.db" \
  uv run alembic upgrade head && uv run alembic downgrade base && uv run alembic upgrade head
uv run alembic current   # 0009_knowledge (head)
```

开发库只做了 `upgrade head`（新增四张知识结构表，不改既有表）。

## 2. 前端

| 命令 | 结果 |
| --- | --- |
| `npm test`（经 `scripts/run-tests.mjs`） | **411 passed / 25 files** |
| `npm run lint` | 通过 |
| `npm run typecheck` | 通过 |
| `npm run build` | 通过（既有 chunk > 500 kB 警告） |

新增/改写的用例：

```text
KnowledgePage.test.tsx 10 · ResourceNodesDialog.test.tsx 4
learning.api.test.ts 81（+15：章节/知识点请求与解析）
learning.test.ts 81（+11：Mock 知识结构写路径、排序位置与"拒绝时不落半成品"）
use-learning-data.test.tsx 20（+4：键与失效范围）
```

## 3. Playwright E2E

```bash
npx playwright test e2e/knowledge.spec.ts   # 4 passed (17.2s)
npm run test:e2e                            # 17 passed (58.5s)
```

覆盖：知识结构完整工作流（章节 → 知识点 → 关联资源 → 双向可见 → 解除 → 编辑 →
删除）、章节上移/下移的顺序写回后端、跨账号隔离（页面不可见 + API 读/改/删 404）、
删除项目连带删除知识结构（资源保留）。

### 数据清理验证

E2E 结束用创建者账号独立登录，按「知识点 → 章节 → 任务 → 资源 → 项目」删除本次创建的数据。
全量跑完后通过 API 复查 `GET /api/projects|tasks|resources|knowledge/chapters|knowledge/nodes`：
没有 `E2E ...` 残留（开发库里有 1 个手工创建的项目「67」与任务「1664」，时间戳早于本轮
E2E，属于人工调试数据，**未删除**）。

## 4. 浏览器验证（playwright-cli）

在 `hybrid` + 四个真实领域的环境下用 bob 登录，逐页确认：

- `/knowledge`：底部来源标注为「真实数据」；章节标题旁的 + / 编辑 / 删除 / 上下移入口可见；
- 项目知识结构页签：新建章节默认落到该项目，节点详情显示「未评估」与「掌握度需要评估记录」；
- 资源详情：右上角「管理关联」打开知识点多选框，保存后「关联知识点」立即出现该节点；
- 删除章节的确认框写明「它下面的 N 个知识点会一并删除；关联的学习资源本身会保留」。

## 5. TDD 记录（含偏差）

| 范围 | 做法 | 结果 |
| --- | --- | --- |
| 后端（模型 / 迁移 / 领域 / API） | 先实现，后补 `test_knowledge_api.py`（32 条） | **偏差**：没有红灯，属于回归覆盖 |
| 前端数据层（API / Mock / 分派 / hooks） | 先实现，后补用例 | **偏差**：同上 |
| 页面与组件 | `KnowledgePage.test.tsx` 在页面实现之后补写；运行时抓到 2 个真实问题（Radix 需要 `ResizeObserver`、树/详情重复标题断言），随后修正 | 部分红灯 |

如实说明：本轮与上一轮（task-domain）一样，后端与数据层是「先实现、后测试」，
只有页面测试在调试中经历了「先红后绿」。

## 6. 未执行 / 未验证

- **PostgreSQL**：未在真实 PostgreSQL 上验证（迁移只在 SQLite 往返）。
- **并发写入**：E2E 串行执行（`workers: 1`），没有验证并发。
- 人工验收：尚未由用户完成。

## 7. OpenSpec 校验

```bash
openspec validate knowledge-domain --strict   # Change 'knowledge-domain' is valid（exit 0）
```

## 8. 代码审查

按项目级 `code-review` Skill 跑了两条轴（Standards / Spec），发现与处理见
`review-findings.md`。审查后修复的问题包括：删章节残留入边前置引用、Mock 更新节点的
部分写入、知识结构页来源标注漏了资源领域、跨数据源时的误导性空候选、资源查询失败
拖垮整个工作区、三处排序兜底不一致、若干过期的实现状态描述；并补齐了同 position
确定性排序与跨章节前置清理的用例。
