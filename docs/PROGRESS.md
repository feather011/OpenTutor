# OpenTutor 进度

更新：2026-12-03。本文件只记录当前真实状态，不写计划。实现、验证、验收是三个不同状态，不得混写。

## 检查基线

| 范围 | 命令 | 结果（2026-12-03） |
| --- | --- | --- |
| 后端静态检查 | `ruff check` / `ruff format --check` / `mypy app tests` | 通过（144 files） |
| 后端测试 | `uv run pytest` | 751 passed |
| 前端静态检查 | `npm run lint` / `npm run typecheck` | 通过 |
| 前端构建 | `npm run build` | 通过 |
| 前端测试 | `npm test` | 61 files / 987 tests passed |
| 规格 | `openspec validate --all --strict` | 31 passed |
| E2E | `npm run test:e2e` | 本次未执行（需前后端运行时） |

## 能力状态

| 能力 | 主规格 | 实现 | 验证 | 归档 |
| --- | --- | --- | --- | --- |
| 认证、会话与身份边界 | `authentication`、`backend-service-baseline` | 已实现 | 单测 + 集成 | 已归档 |
| 学习项目与数据接缝 | `learning-projects`、`learning-project-api`、`product-data-foundation` | 已实现 | 单测 + 集成 | 已归档 |
| 学习资源管理 | `resource-management`、`resource-file-import` | 已实现 | 单测 + 集成 | 已归档 |
| 沉浸式阅读 | `resource-reading` | 已实现 | 单测 + E2E（既有） | 已归档 |
| 知识结构 | `knowledge-structure`、`knowledge-resources` | 已实现 | 单测 + 集成 | 已归档 |
| 学习任务 | `task-management` | 已实现 | 单测 + 集成 | 已归档 |
| 评估与学习证据 | `assessment-evidence` | 已实现 | 单测 + 集成 | 已归档 |
| 学习活动 | `activity-feed` | 已实现 | 单测 + 集成 | 已归档 |
| 学习计划 | `study-plan` | 已实现 | 单测 + 集成 | 已归档 |
| 题库、练习与复习 | `question-bank` | 已实现 | 单测 + 集成 | 已归档 |
| 导师对话与工具 | `mentor-chat-experience`、`mentor-credentials`、`mentor-workspace` | 已实现 | 单测 + 集成 | 已归档 |
| 导师资源问答与练习 | `mentor-resource-learning`、`mentor-project-resource-search` | 已实现 | 单测 + 集成 | 已归档 |
| 工作区外壳与导航 | `frontend-foundation`、`frontend-shell`、`workspace-navigation`、`workspace-settings`、`learning-overview` | 已实现 | 单测 + 构建 | 已归档 |
| 导师会话（历史、项目关联） | `mentor-session`（未归档） | 已实现 | 自动检查完成 | **待人工验收**（74/75） |
| 导师会话归档与永久删除 | 依赖 `mentor-session` | 已实现 | 自动检查完成 | 待 `mentor-session` 归档后归档 |
| 学习主线精简 | `streamline-learning-experience`（未归档） | 已实现 | 自动检查完成 | **待人工验收**（59/60） |
| 交互探索实验室 | `interactive-exploration-lab`（未归档） | 进行中（24/69） | 部分 | 未归档 |
| Lab 交互与可视化 | `exploration-interaction`（未归档） | 进行中（14/29） | 部分 | 未归档 |

## 已知缺口

- **语义检索未实现**：`backend/app/domain/resource_search.py` 是有界词法检索，不建索引、不使用 embedding。
- **学习者资料编辑未实现**：设置页只展示显示名、时区与每日目标，没有更新接口与表单。
- **PostgreSQL 未验证**：所有测试跑在 SQLite；不得声称 PostgreSQL 兼容。
- **真实 Provider 未联调**：默认使用 Fake Runtime；真实模型路径需要单独验证。
- **E2E 未随本次检查执行**：`frontend/e2e` 需要按 README 启动前后端并准备两个账号。

## 归档记录

- 2026-12-03：归档 16 个变更（`openspec/changes/archive/2026-12-03-*`），
  主规格从 3 个增至 26 个。
- 归档顺序：独立变更 → `product-workspace-foundation` → `backend-foundation` →
  `authentication-foundation`。
