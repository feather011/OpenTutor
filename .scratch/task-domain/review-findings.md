# task-domain 代码审查记录

审查方式：项目级 `code-review` Skill，两条轴并行（Standards / Spec），
变更集 = `HEAD` 以来工作区（含未跟踪文件），聚焦 task-domain 改动面。
规格来源：`openspec/changes/archive/2026-12-03-task-domain/`。

本文件记录**发现与处理**，不重复规格内容。

## Standards 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | 项目任务页签没有任何来源标注，hybrid 下 tasks 未连后端时会「在真实页面上展示并修改演示数据」 | **已修**：页签底部加 `SourceNotice`（`project-sections.tsx`） |
| 2 | 完成任务 / 切换状态时失效 `projects(userId)`，而查询侧键是 `identityDimension(...)`；tasks 走 api、projects 走 mock 时键不一致，项目计数不刷新 | **已修**：两个 hook 改用 `identityDimension`；同类问题一并修了项目的创建/更新 hook |
| 3 | 验证记录声称 `test_tasks_api.py` 有「重启后」用例（审查时读到的是尚无该用例的版本） | **已核实**：用例确实存在且通过（21 passed）；记录中的数字已校正 |
| 4 | `knowledgeNodeIds` 回退成 `[]`，把「关系未持久化」写成「确实没有知识点」 | **已澄清**：注释明确「空数组 = 未知」，并在领域类型上写明；当前没有任何界面消费该字段。未改成可选字段（会牵动多处类型），风险已在注释中钉死 |
| 5 | `TasksPage` 与 `ProjectTasksSection` 重复了对话框 / 删除确认的接线 | **接受**：两处调用、逻辑短；出现第三处时再抽公共 hook，避免现在就引入一层薄封装 |
| 6 | 项目领域取数失败时筛选静默消失，`TaskList` 回退显示原始 `projectId` | **已修**：任务页显示「项目列表未能载入，按项目筛选暂不可用。」；回退文案改为「所属项目暂不可用」，不回显 id |
| 7 | `TaskService.set_status` 无调用方；`listPendingTasks` / `usePendingLearningTasks` 仅被一致性用例使用 | `set_status` **已删除**；`listPendingTasks` 保留（仓储层的公开查询，与其它 `listXxx` 同构），`usePendingLearningTasks` 为既有导出，不在本次删除范围 |
| 8 | Mock 的任务写路径不做状态 / 优先级 / 时长校验，与 API 不同形 | **已修**：Mock 补齐与后端逐条一致的校验（含整数与上限），新增 6 条用例 |

## Spec 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | Mock 的 `deleteProject` 不删除该项目的任务，与「Deleting a project removes the tasks bound to it」不一致 | **已修** + 用例 |
| 2 | 删除项目后不失效任务缓存（`staleTime: Infinity`），`/tasks` 会继续显示已删除项目的任务 | **已修** + 用例 |
| 3 | `tasks.md` 的 `[x]` 高估覆盖：任务键的身份维度、更新/删除的失效范围、Mock 写路径缺用例 | **已修**：补 3 条 hook 用例、6 条 Mock 写路径用例、7 条任务页/页签用例 |
| 4 | 「A task SHALL survive a service restart」没有对应用例 | **已修**：`test_任务在应用重启后仍然存在`（新建应用实例 + 新引擎，同一数据库文件） |
| 5 | `PATCH {"projectId": ...}` 被静默忽略后返回 200，与 D2「不允许改 projectId」不符 | **已修**：显式 422「任务不能更换所属项目」+ 用例 |
| 6 | 工作台的按领域来源重构被列为越界 | **不属于本变更**：那是资源 / 认证分组留下的未提交改动，本变更没有触碰其逻辑 |
| 7 | 任务页写着「已完成的任务会记为学习证据」，而后端项目进度里 `evidence_count` 不含任务 | **已改为**「已完成的任务计入工作台的证据计数」——只陈述界面实际做的事 |

## 复验

修复后重跑（全部通过）：

- 后端：`uv run pytest` → **303 passed**；`ruff check` / `ruff format --check` / `mypy app tests` 全绿
- 前端：`npm test` → **367 passed / 23 files**；`npm run lint`、`npm run typecheck` 通过
- E2E：`npx playwright test` → **13 passed**（含任务 4 条）
