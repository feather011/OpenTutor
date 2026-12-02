# activity-domain 代码审查记录

审查方式：项目级 `code-review` Skill，两条轴并行（Standards / Spec），
变更集 = `HEAD` 以来工作区（含未跟踪文件），聚焦 activity-domain 改动面。
规格来源：`openspec/changes/archive/2026-12-03-activity-domain/`。

本文件记录**发现与处理**，不重复规格内容。

## Standards 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | 多份文档仍写「活动领域尚未接入后端」「只有 projects 接了后端」 | **已修**：架构 §4.7/§10、前端 API README、domain README、`ApiNotImplementedError` 示例、GLOSSARY 的活动说明 |
| 2 | `domain/activities.py` 文档说"不依赖其它领域"，但会查项目名快照 | **已修**：改为"唯一跨领域读取是项目名快照" |
| 3 | `learning.api.ts` 契约表漏了 `/api/activities` | **已修** |
| 4 | **活动查询键没有包含 `limit`**：工作台取 20、项目列表取 100 共用同一缓存，先挂载的页面决定另一页的条数 | **已修**：`activitiesFeed(user, limit)` / `activitiesByProject(user, project, limit)`；公共前缀键只用于失效；补键用例 |
| 5 | `ActivityList` 默认空态文案提到"导师对话"，但 API 不产生 session 活动 | **已修**：改为"完成一次任务或评估后……" |
| 6 | 六个地方各写一份 kind 列表（模型 / schema / 领域类型 / 解析 / 标签 / 图标） | **接受**：跨进程边界的枚举只能在每一层各有一份；TS 侧由类型系统约束，后端由 `ACTIVITY_KINDS` 常量约束 |
| 7 | `project_id` + `project_name` 成对出现，多数调用方不传名字，需要再查一次 | **接受**：一次按主键的项目名查询，换取的是一致快照；传名反而容易在删除流程里漏改 |
| 8 | 测试里把 delete 的响应变量命名为 `read` | **已修**：重命名为 `remove` |

## Spec 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | 评估**草稿编辑**没有产生活动，与 spec「meaningfully changed」不符（design 只把无变化 PATCH 列为排除项） | **已修**：`AssessmentService.update` 比较标题/说明/类型/覆盖知识点/题目内容，有变化才记一条「更新了评估」；补用例；design / proposal 同步 |
| 2 | 项目概览的活动卡片**没有加载态**，加载期间显示成"这个项目还没有活动记录" | **已修**：加载时显示加载文案，补用例 |
| 3 | 项目卡片"最近一条活动"只覆盖**最近 100 条账户活动** | **记录为已知限制**（架构 §10 + design）：再早的活动不回填到卡片；不为此新增"每项目最近一条"接口 |
| 4 | 多项目共享的资源只归到**第一个关联项目** | **记录为已知限制**：活动只带一个 `project_id`；按项目各记一条会让同一动作在流里重复出现 |
| 5 | 验证记录的数字早于最后一轮修改（388 / 14 条） | **已刷新**：390 passed / 16 条活动用例 / 前端 474 |

## 审查前后主动加固（未等报告先修）

- **活动标题只截断、不拒绝**：标题由服务端拼接，若校验失败会把一次成功的业务写入
  一起回滚（同一事务）。补一条"200 字符项目名仍能创建成功"的回归用例。
- **纯排序不记活动**：章节 / 知识点的上移下移会产生两条无意义事件，已从变化判断中
  排除 `position`（design D2 已写明）。
- **资源项目关联比较排序**：`_project_ids_for` 不带排序，比较前先排序，避免无变化
  PATCH 因顺序差异误记一条活动。
- **没有项目上下文与项目已删除分开显示**：`projectId = null` 显示「未归属项目」，
  项目被删才显示「项目已删除」。

## 复验

修复后重跑（全部通过）：

- 后端：`uv run pytest` → **390 passed**（活动 16 条）；`ruff check` / `ruff format --check` / `mypy` 全绿
- 前端：`npm test` → **474 passed / 30 files**；`lint` / `typecheck` / `build` 通过
- E2E：`npx playwright test` → **24 passed**（活动 3 条），连续多轮活动残留为 0
- `openspec validate activity-domain --strict` → exit 0
