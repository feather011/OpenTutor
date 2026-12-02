# study-plan 代码审查记录

审查方式：项目级 `.claude/skills/code-review`，两组子代理并行（Standards / Spec），
基线 `HEAD = 008021c`，只审查 study-plan 变更集。

## Standards 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | **契约漂移**：后端候选任务字段叫 `id`，前端/条目叫 `taskId`，解析层用 `raw.taskId ?? raw.id` 掩盖；测试夹具按前端形状写，真实后端形状没被测到 | **已修复**：`PlanTaskResponse` 改为 `task_id`（JSON `taskId`），前端解析改为严格 `raw.taskId`；后端用例断言同步 |
| 2 | `openspec/changes/study-plan/tasks.md` 全部未勾选，与已交付状态矛盾 | **已修复**：按实际完成情况勾选 |
| 3 | 验证记录缺少迁移往返与 `npm run test:e2e` | **已修复**：补跑并写入 `verification-log.md` |
| 4 | `possible Duplicated Code`：half-up 百分比在 `plan.py` 与 `evidence.py` 各一份 | **已修复**：提取 `app/domain/percentages.py::percent_half_up`，两处共用 |
| 5 | `possible Duplicated Code`：日期键工具在页面、Mock、E2E 各一份 | **保留**：页面与 Mock 依赖方向不同（API 层不 import 页面）；跨平台/跨测试共享的收益不足以抵消新建公共模块的耦合，记录为判断项 |
| 6 | `possible Speculative Generality`：`isBeforeToday` 只有自己的测试在用 | **已修复**：删除函数与对应用例 |
| 7 | `possible Primitive Obsession`：按 `projectName` 分组，同名项目会合并 | **已修复**：日视图与候选对话框都改用 `projectId` 作键，展示仍用名称；补同名项目用例 |
| 8 | `IsoDatetime` 第五份拷贝 | **保留**：跨 schemas 提取属于全仓重构，超出本变更；记录为后续整理项 |
| 9 | `lib/labels.ts` 残留孤立注释 | **已修复**：删除 |
| 10 | 并发 `IntegrityError → 409` 分支无测试 | **已修复**：新增 `tests/test_plan_service.py`，用替身会话命中该分支并断言回滚；同时补 `/api/plan` 未认证 401 用例 |

## Spec 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | design D6 的「Calendar 弹层」缺失，只有 ‹ / › / 今天 | **已修复**：工具栏增加日历弹层（`Calendar` + `Popover`），选择后写回 `date` 参数；补单测 |
| 2 | tasks 4.3 只测了「完成任务」的失效，创建/更新/删除/删除项目/重新打开无断言 | **已修复**：补齐五种写路径的计划键失效用例（含项目改名——条目展示项目名） |
| 3 | tasks 2.6 并发/重复提交用例缺失；2.4 未认证 401 缺失 | **已修复**：见 Standards #10 |
| 4 | tasks.md 未勾选 | **已修复** |
| 5 | `completedAt` 在条目/候选上不对称（非需求项） | **保留**：条目需要完成时间；候选是未完成任务，不需要。无产品风险 |
| 6 | Mock 的缺省 `today` 用区间末端，后端用服务器当天 | **已修复**：改为 `options.today ?? 今天`，并截断到区间末端；补用例 |
| 7 | Mock 同日期 tie-break 用 `taskId`，后端用 `createdAt → id` | **已修复**：按 `createdAt → id` 排序；补创建顺序用例 |
| 8 | Mock 日期校验接受 `2026-02-30`，后端 422 | **已修复**：按日历回读校验，非法日期同样 422；补用例 |

## 额外发现（审查之外）

- 运行 Mock 计划排序用例时发现 `createTask` 的 Mock id 用 `Date.now()`，同一毫秒内两次创建会得到同一个
  id，进而触发「任务已经安排过了」。已改为本地自增计数器（与项目/章节/知识点一致）。
- `PlanPage` 的任务完成 / 状态修改原先失败时无提示；已补 `toast.error` 并加用例。

## 未处理

- PostgreSQL 实机验证（本地只有 SQLite）。
- 活动领域的既有用例 `activities.spec.ts:136` 依赖 demo 账号没有历史活动；当前开发库里存在用户早先的
  7 条活动，导致该用例失败。**不是本次变更造成的**，未删除用户数据、未修改该用例，见
  `verification-log.md` 第 4 节。
