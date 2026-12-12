# 测试与验证规范

本文档定义 OpenTutor 中「改了什么 → 跑什么 → 什么时候算完成」的统一规则。

项目根目录 `CLAUDE.md` 第 10 节引用本文件；两者冲突时以本文件的具体命令为准。

## 0. 选择检查范围

| 修改范围 | 必跑 | 按需 |
| --- | --- | --- |
| 纯文档、注释、格式 | 无 | — |
| 后端 Python（`app/`、`tests/`） | Ruff 检查 + 格式检查 + mypy + 相关 pytest | 全量 pytest（触及共享层时） |
| 前端逻辑 / 组件（`src/`） | 相关 Vitest + ESLint + TypeScript 类型检查 | 全量 `npm test`；`npm run build`（构建配置或依赖变化时） |
| 跨前后端契约 | 后端相关 pytest + 前端相关 Vitest + 两侧静态检查 | 集成测试；E2E |
| 登录 / 会话 / 多用户 / 路由 / 真实 HTTP | 上述检查 + Playwright E2E | 手动 `playwright-cli` 探索 |
| 模型 / 迁移 | 相关 pytest（含 `test_migrations.py`）+ Alembic 升降级 | PostgreSQL 真库验证（当前未覆盖） |

「按需」不是「可选」：当改动确实触及对应风险时必须执行，并在交付报告中说明选择理由。没有把握时，选择更大的检查范围，而不是更小。

## 1. 环境前提

- 后端命令在 `backend/` 下执行，使用 `uv` 管理环境；依赖已装在 `backend/.venv/`。
- 前端命令在 `frontend/` 下执行，依赖已装在 `frontend/node_modules/`。
- Windows 上前端测试**必须**通过 `npm test` 进入 `scripts/run-tests.mjs` 包装器。该包装器用大写盘符启动 Vitest，避免 Node ESM 模块缓存因盘符大小写产生两个模块实例，导致 `Vitest failed to find the runner`。不要绕过它直接调用 `npx vitest`。
- 测试默认使用内存或临时 SQLite；E2E 会写入真实开发库，见第 5 节。

## 2. A. 后端修改

### 2.1 命令

```bash
cd backend

# 相关测试（推荐先跑）
uv run pytest tests/test_projects_api.py
uv run pytest tests/test_projects_api.py -k create

# 全量测试
uv run pytest

# 静态检查（每次后端改动都要跑）
uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
```

### 2.2 何时必须跑全量后端测试

改动以下任一共享位置时，不要只跑单文件：

- `app/core/`（应用装配、错误出口、身份解析、配置）
- `app/db/`（引擎、Session、基础元数据）
- `app/models/` 与 `alembic/versions/`（模型或迁移）
- `tests/conftest.py`（测试装置）
- `app/schemas/base.py` 等被多个模块复用的契约类型

其余情况可以只跑本次涉及的测试文件，但 Ruff、格式检查、mypy 仍然必须执行。

### 2.3 模块与测试文件对照

| 改动位置 | 对应测试 |
| --- | --- |
| 身份解析、认证模式 | `tests/test_identity.py`、`test_identity_injection.py` |
| 登录 / 登出 / 会话 | `test_auth_api.py`、`test_auth_hardening.py`、`test_session_tokens.py`、`test_accounts.py`、`test_passwords.py` |
| 学习项目 | `test_projects_api.py`、`test_projects_service.py`、`test_projects_delete.py`、`test_project_relations.py`、`test_project_transactions.py`、`test_real_constraint_failures.py` |
| 学习资源 | `test_resources_api.py` |
| 学习任务 | `test_tasks_api.py`（含创建/隔离/状态流转/删项目级联） |
| 知识结构 | `test_knowledge_api.py`（含章节/知识点 CRUD、资源与前置校验、删项目级联） |
| 评估与学习证据 | `test_assessments_api.py`（含评分、结果视图、掌握度推导、删项目级联） |
| 学习活动 | `test_activities_api.py`（含各领域生成、去重、排序、隔离、删除后历史） |
| 学习计划 | `test_plan_api.py`（含安排/移动/取消、唯一约束 409、区间与上限、摘要口径、任务与项目删除级联、隔离） |
| AI 导师 | `test_mentor_api.py`、`test_mentor_service.py`、`test_mentor_credentials.py`、`test_mentor_runtime.py`（会话/消息/SSE、停止、重试、心跳恢复、凭据加密、工具授权） |
| 探索文档契约（Python 校验） | `test_exploration_schema.py`（共享 golden vectors、默认值归一化、诊断码/路径、严格 JSON 边界、语义约束） |
| 探索文档契约（TypeScript 校验） | `src/runtime/exploration/validator.test.ts`（同一 fixtures；默认值、诊断、边界安全） |
| 应用装配 / 健康检查 / 生命周期 | `test_app.py`、`test_health.py`、`test_app_lifecycle.py`、`test_db_session.py`、`test_db_health.py` |
| 配置 / 错误契约 | `test_config.py`、`test_errors.py` |
| 模型 / 迁移 | `test_migrations.py`、`test_learning_project_model.py` |

### 2.4 迁移改动

除 pytest 外，还要验证 SQLite 上的往返：

```bash
cd backend
uv run alembic upgrade head
uv run alembic downgrade base
uv run alembic upgrade head
```

迁移测试通过不等于 PostgreSQL 兼容。涉及 PostgreSQL 特有行为时，必须在报告里明确「未在 PostgreSQL 验证」。

### 2.5 探索文档契约（Phase 1 增量 2A）

- 契约：`docs/architecture/interactive-exploration-lab-phase1-contract.md`（已冻结）。
- 共享 fixtures：`fixtures/exploration/`（Schema、三份参考文档、golden vectors）。
- 相关命令：

```bash
cd backend
uv run pytest tests/test_exploration_schema.py
uv run pytest tests/test_exploration_v2_schema.py
cd ../frontend
npm test -- src/runtime/exploration/validator.test.ts
npm test -- src/runtime/exploration/v2-validator.test.ts
npm test -- src/runtime/exploration/evaluator.test.ts
npm test -- src/runtime/exploration/simulation.test.ts
npm test -- src/runtime/exploration/chart-data.test.ts
npm test -- src/components/exploration
npm test -- src/dev/exploration
```

- Schema 有三份等价副本：`fixtures/exploration/schema/v1.json`、
  `backend/app/domain/exploration/schema/v1.json`、`frontend/src/runtime/exploration/schema-v1.json`。
  两侧测试都会与 review 副本比对，修改时必须同步。
- golden vectors 的期望值来自契约而不是实现；修改向量需要提升 `fixtureVersion` 并记录原因。
- 当前已覆盖结构/语义校验、默认值归一化、诊断、原始 JSON 边界、AST 求值、Simulation Runtime、
  受控组件渲染与开发预览宿主；持久化与 Lab AI 尚未实现，相关测试随后续增量补充。
- DSL v2 校验已落地：`fixtures/exploration/v2/` 独立 fixture、v2 schema 四份等价副本
  （docs review + fixture + backend + frontend）与双版本校验入口；Python/TypeScript 测试覆盖
  v2 文档、归一化、诊断、版本对和 v1 兼容。v2 Runtime（预设/固定轴/cases 执行）仍未实现，
  相关任务保持未勾选。
- 开发预览与真实浏览器验收：`OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/exploration.spec.ts`
  （预览不需要后端；用 `VITE_OT_AUTH_MODE=header` 启动前端可避免会话请求）。

## 3. B. 前端修改

### 3.1 命令

```bash
cd frontend

# 相关测试（推荐先跑）
npm test -- src/domain/project-rules.test.ts

# 全量测试
npm test

# 监听模式（开发时）
npm run test:watch

# 静态检查（每次前端改动都要跑）
npm run lint
npm run typecheck

# 构建检查（构建配置、依赖、入口或路由结构变化时）
npm run build
```

### 3.2 何时必须跑全量前端测试

改动以下任一共享位置时，不要只跑单文件：

- `src/api/http.ts`、`src/api/domain/source.ts`、`src/api/domain/learning.ts`（请求、数据源分派）
- `src/auth/`（身份模式、会话状态）
- `src/hooks/use-learning-data.ts`（查询键与缓存边界）
- `vitest.config.ts`、`vite.config.ts`、`tsconfig*.json`
- 被多个页面复用的领域类型 `src/domain/`

其余情况可以只跑相关测试文件，但 ESLint 与类型检查仍然必须执行。

### 3.3 模块与测试文件对照

| 改动位置 | 对应测试 |
| --- | --- |
| HTTP 客户端与错误处理 | `src/api/http.test.ts` |
| 数据源模式 / hybrid 分派 | `src/api/domain/source.test.ts`、`learning.test.ts`、`learning.api.test.ts` |
| 身份模式与会话 | `src/auth/mode.test.ts`、`session.test.ts`、`auth.test.ts` |
| 登录页、会话菜单、身份缓存边界 | `LoginPage.test.tsx`、`SessionMenu.test.tsx`、`IdentityCacheBoundary.test.tsx` |
| 项目规则与项目页面 | `src/domain/project-rules.test.ts`、`ProjectsPage.test.tsx`、`ProjectFormDialog.test.tsx` |
| 资源表单 | `ResourceFormDialog.test.tsx` |
| 任务页面与表单 | `TasksPage.test.tsx`、`ProjectTasksSection.test.tsx` |
| 知识结构页面与关联 | `KnowledgePage.test.tsx`、`ResourceNodesDialog.test.tsx` |
| 评估页面与页签 | `AssessmentPage.test.tsx`、`ProjectAssessmentsSection.test.tsx` |
| 活动展示 | `ActivityList.test.tsx`、`ProjectOverviewSection.test.tsx`、`WorkbenchPage.test.tsx`、`ProjectsPage.test.tsx` |
| 数据 hooks | `use-learning-data.test.tsx`、`use-learning-data.mock-mode.test.tsx` |
| 通用状态展示 | `source-state.test.ts`、`unavailable-text.test.ts`、`SourceNotice.test.tsx`、`QueryErrorState.test.tsx` |
| 工作台页面 | `WorkbenchPage.test.tsx` |
| 探索文档校验（TS，v1/v2） | `src/runtime/exploration/validator.test.ts`、`v2-validator.test.ts` |
| 探索表达式求值 | `src/runtime/exploration/evaluator.test.ts` |
| 探索模拟运行时 | `src/runtime/exploration/simulation.test.ts` |
| 探索文档校验（Python v2） | `tests/test_exploration_v2_schema.py` |
| 探索图表数据 | `src/runtime/exploration/chart-data.test.ts` |
| 探索展示格式化 / 公式文本 | `src/runtime/exploration/format.test.ts`、`expression-text.test.ts` |
| Markdown-lite 文本 | `src/components/exploration/MarkdownLite.test.tsx` |
| 受控组件渲染器 | `src/components/exploration/ExperimentRenderer.test.tsx` |
| 开发实验预览宿主 | `src/dev/exploration/ExplorationPreviewPage.test.tsx`、`e2e/exploration.spec.ts` |

## 4. C. 跨前后端修改

以下改动必须同时验证两端，不能只跑其中一侧：

- **API 契约**：字段名（camelCase）、必填/可选、错误码、HTTP 状态语义变化。
  - 后端：对应 API 测试 + `test_errors.py`。
  - 前端：对应 `*.api.test.ts` 与解析层测试。
- **身份注入与认证**：会话 Cookie、`X-User-ID` 开发开关、未认证/越权语义。
  - 后端：`test_identity*.py`、`test_auth_api.py`。
  - 前端：`src/auth/` 测试、登录与会话组件测试。
  - 触及真实浏览器行为（Cookie 属性、跳转）时补 E2E。
- **数据源分派**：mock / api / hybrid 的领域选择与回退语义。
  - 前端：`source.test.ts`、`learning.test.ts`。
  - 后端：确保对应端点确实存在且契约一致。
- **共享领域类型**：`frontend/src/domain/learning.ts` 与后端 schema 同步变化时，两侧类型/校验测试都要跑。

当单测无法覆盖跨层集成时（例如真实 HTTP + Cookie + 数据源切换），增加集成测试或 E2E，不要用 mock 测试替代。

## 5. D. Playwright E2E

### 5.1 必须运行 E2E 的情况

- 登录、登出、身份认证、Cookie 属性、会话过期或撤销。
- 多用户数据隔离（A 创建的数据 B 不可见）。
- 核心业务流程：创建/删除学习项目、创建/删除学习资源、创建/完成/重新打开/删除学习任务、
  创建章节与知识点、关联/解除知识点与资源、创建/作答/提交评估、
  业务操作后活动出现在工作台与项目页等。
- 页面路由与关键交互：受保护页面重定向、表单提交后的跳转。
- 涉及真实 HTTP 请求的数据源切换（尤其 hybrid 模式下领域逐项取真实后端）。

### 5.2 不强制运行 E2E 的情况

- 纯样式调整、文案调整。
- 纯文档修改。
- 只改与浏览器路径无关的纯函数（此时 Vitest 足够）。

判断标准是「这段行为只有在真实浏览器 + 真实 HTTP + 真实会话下才成立吗」。是，则跑 E2E；否，则单元/组件测试即可。

### 5.3 启动与运行（当前保持手动启动）

E2E 不会自动拉起服务。先准备环境：

```bash
# 终端 1：后端
cd backend
uv run uvicorn app.main:app --host 127.0.0.1 --port 8020

# 终端 2：前端（连接真实后端）
cd frontend
VITE_OT_DATA_SOURCE=hybrid \
VITE_OT_HYBRID_DOMAINS=projects,resources,tasks,knowledge,assessments,activities,studyPlan,mentorSessions \
VITE_OT_AUTH_MODE=session \
OT_API_TARGET=http://127.0.0.1:8020 \
npm run dev -- --port 5180
```

首次运行前，开发库中需要有 E2E 使用的两个账号：

```bash
cd backend
uv run python -m app seed-account bob
uv run python -m app seed-account demo
# 按提示输入密码；本地 E2E 固定测试密码见 frontend/e2e/README.md，仅用于本机测试
```

运行：

```bash
cd frontend
npm run test:e2e

# 只跑某个文件
npm run test:e2e -- e2e/auth-and-projects.spec.ts
```

默认地址 `http://127.0.0.1:5180`，可用 `OT_E2E_BASE_URL` 覆盖。注意 `localhost` 与 `127.0.0.1` 的 Cookie 不互通，前后端与测试必须使用同一主机名。

### 5.4 浏览器验证与 E2E 测试的区别

- `npm run test:e2e`：可重复的自动化断言，结果可以写进交付报告。
- 手动 `playwright-cli` 探索：用于排查或观察，不构成回归保障；若用它验证了关键行为，把步骤与结论记录到 `.scratch/<feature>/verification-log.md`。

E2E 会写入真实开发数据。用例会尽量自行清理，但中断运行可能留下数据，不要把它当作隔离测试环境。

## 6. 失败处理

1. **只修复本次改动引入的失败。** 不允许通过删除用例、跳过用例、放宽断言来「变绿」。
2. **修复后重跑同一范围。** 报告中说明修复前后的结果，而不是只贴最终通过。
3. **区分既有失败。** 与本改动无关的失败要单独记录：文件、用例名、错误摘要。是否顺手修复先说明，不要混进本次结论。
4. **无法执行时如实说明。** 写明计划执行的命令、实际错误、缺失的是哪一层验证（单元 / 集成 / 浏览器）。
5. **判断相关性。** 不确定失败是否相关时，先看失败位置是否落在本次 diff 触及的模块；无法判断时按「相关」处理。

## 7. 完成标准

在声称任务完成前，必须满足：

- 本次改动要求的检查已实际执行，并全部通过；或
- 明确说明哪些检查未执行、原因是什么、剩余风险是什么。

必须区分以下状态，不得混用：

| 状态 | 含义 |
| --- | --- |
| 代码已实现 | 代码已写入，未必运行过 |
| 自动化测试通过 | 对应命令实际执行且通过 |
| 浏览器验证通过 | E2E 通过，或有记录的浏览器操作验证 |
| 人工验收通过 | 用户已确认结果 |

编译或类型检查通过不等于功能验证通过。

### 交付报告模板

```text
修改文件：
实现内容：
执行的命令与结果：
未验证内容及原因：
是否仍需人工验收：
```
