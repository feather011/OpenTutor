# OpenTutor 进度

更新：2026-12-07。本文件只记录当前真实状态，不写计划。实现、验证、验收是三个不同状态，不得混写。

## 检查基线

| 范围 | 命令 | 结果（2026-12-07） |
| --- | --- | --- |
| 后端静态检查 | `ruff check app tests` / `ruff format --check app tests` / `mypy app` | 通过（app 106 files） |
| 后端测试 | `uv run pytest tests` | 839 collected，exit 0，无失败/错误（SQLite） |
| 前端静态检查 | `npm run lint` / `npm run typecheck` | 通过 |
| 前端构建 | `npm run build` | 通过 |
| 前端测试 | `node scripts/run-tests.mjs run --maxWorkers=2` | 64 files / 1025 tests passed |
| 规格 | `openspec validate --all --strict` | 39 passed（36 个主规格 + 3 个进行中变更） |
| E2E | Playwright：导师既有回归 + 下一步建议（repeat 2） | 导师回归 15 passed；建议 8 passed；隔离数据库与 Fake Runtime |
| PostgreSQL | 真实 PG：执行视图并发读取、apply、来源竞争定向套件（2026-12-06） | 23 passed，1 skipped；本轮未重跑，全量后端套件未在 PostgreSQL 运行 |

> 2026-12-06 基线为后端 823（1 skipped）、前端 1023、OpenSpec 38；2026-12-03 基线为后端 751、前端 987、OpenSpec 31。两版保留作历史记录。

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
| 导师会话（历史、项目关联） | `mentor-session` | 已实现 | 自动化 + 人工走查记录 | 已于 2026-12-03 归档 |
| 导师会话归档与永久删除 | `mentor-session-archive-delete` | 已实现 | 自动化 + 人工验收记录 | 已于 2026-12-03 依赖归档后归档 |
| 学习主线精简 | `streamline-learning-experience` | 已实现 | 主线 E2E + 7.5 定向测试 | 已于 2026-12-03 用户验收并归档 |
| 导师辅助学习路径（首版） | `guided-learning-path` | 已实现草稿生成、审核、原子应用、执行视图、节点级证据与建议 | 后端全量 + Playwright 自动化验收 + 真实 PostgreSQL 定向 | 主规格与执行增量均于 2026-12-06 归档 |
| 导师下一步建议 | `mentor-study-guidance` | 已实现六类只读候选、服务端建议块、纯/复合问题分流、三范围统一候选、IANA 时区日期 | 后端全量 + 前端全量 + Playwright 隔离验收 | 已于 2026-12-07 归档 |
| 交互探索实验室 | 历史设计（已取消） | 未形成完整产品功能 | v1 Runtime 基础保留 | 2026-12-03 取消；不再实施 |
| Lab 交互与可视化 | 历史设计（已取消） | v2 运行时未实现 | 契约与验证入口保留 | 2026-12-03 取消；不再实施 |

## 已知缺口

- **语义检索未实现**：`backend/app/domain/resource_search.py` 是有界词法检索，不建索引、不使用 embedding。
- **学习者资料编辑未实现**：设置页只展示显示名、时区与每日目标，没有更新接口与表单。
- **PostgreSQL 只做定向验证**：学习路径执行读取（三种读写交错、只读隔离）、apply 与来源竞争在真实一次性 PostgreSQL 实例上通过 23 项、跳过 1 项；全量后端 823 项仍只在 SQLite 运行，不得把定向结果说成 PostgreSQL 全量兼容。
- **真实 Provider 未联调**：学习路径生成与现有导师流程默认使用 Fake Runtime；真实模型输出质量、真实搜索站点内容与 Provider 行为仍未验证。
- **E2E 为定向组合**：本轮 Playwright 运行导师既有回归 15 项与下一步建议 8 项（repeat 2），未运行仓库内全部 E2E 文件；学习路径/项目/资源/知识/任务/计划与执行视图的上一轮结果仍见 2026-12-06 记录。
- **自动化视觉检查的边界**：确认框、提交中、失败重试、已应用与 390px 布局由 Playwright 截图检查，不等同于人工审美走查。
- **学习路径执行首版已交付，但“掌握路径”阶段未完成**：执行视图已展示任务状态、节点级评估证据、练习记录与可解释建议；导师也已能基于任务、复习、评估证据与路径映射给出只读候选建议。自动生成评估/练习、跨路径汇总与自动调整计划仍未实现；建议不会自动改任务、计划或复习日期。题库题目暂无独立删除/移出项目 API。
- **导师正文与建议块的冲突只能约束、不能绝对保证**：建议块由服务端确定性生成并持久化，模型正文通过提示词要求“只解释、不枚举或重排”；脚本化冲突测试证明块不受正文影响，但真实模型仍可能写出与块不一致的表述。未使用真实 Provider 验证表述质量。
- **建议日期依赖客户端时区**：前端发送可选 IANA `clientTimezone`，服务端按收到请求时间计算本地日期；缺失时回退服务器日期并在块中标记 `dateBasis`。跨午夜行为由单元/集成测试覆盖，未在真实跨午夜时钟下等待验证。
- **交互实验室已取消**：现存 DSL、Runtime、合同与 OpenSpec 文件只作为历史材料，不计入已交付产品，也不继续安排实现。

## 归档记录

- 2026-12-03：归档 16 个变更（`openspec/changes/archive/2026-12-03-*`），
  主规格从 3 个增至 26 个。
- 2026-12-03：收口并归档 `mentor-session`、`mentor-session-archive-delete` 与
  `streamline-learning-experience`；学习主线 7.5 定向测试 49/49，8.7 用户验收通过。
- 上述归档同步新增/更新导师会话、日期、首页、导航、阅读、练习与复习主规格；本轮
  `openspec validate --all --strict` 为 36/36。
- 归档顺序：独立变更 → `product-workspace-foundation` → `backend-foundation` →
  `authentication-foundation`。
- 2026-12-06：归档 `guided-learning-path` 至
  `openspec/changes/archive/2026-12-06-guided-learning-path`，新增主规格
  `openspec/specs/guided-learning-path/spec.md`（6 条要求）；主规格共 35 个。
  归档后 `openspec validate --all --strict` 为 38/38。验证证据见
  `.scratch/guided-learning-path/verification-log.md` 的 5.1–5.4 节。
- 2026-12-06：归档 `learning-path-execution-evidence` 至
  `openspec/changes/archive/2026-12-06-learning-path-execution-evidence`。
  `guided-learning-path` 主规格增加执行视图、任务与证据分离、节点级证据、
  失效记录、练习关联、读取一致性和可解释建议共 7 条要求（现 13 条）。
  归档后 `openspec validate --all --strict` 为 38/38；验证证据见
  `.scratch/learning-path-execution-evidence/verification-log.md`。
- 2026-12-07：归档 `mentor-next-step-suggestions` 至
  `openspec/changes/archive/2026-12-07-mentor-next-step-suggestions`，新增主规格
  `openspec/specs/mentor-study-guidance/spec.md`（10 条要求）；主规格共 36 个。
  归档后 `openspec validate --all --strict` 为 39/39。验证证据见
  `.scratch/mentor-next-step-suggestions/verification-log.md`。
