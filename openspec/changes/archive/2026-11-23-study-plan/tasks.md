# Tasks

## 1. 后端 · 数据层

- [x] 1.1 新增 `app/models/plan_entry.py`：`PlanEntryRow`（`id` / `user_id` 索引 / `task_id` 外键 + `(user_id, task_id)` 唯一 / `planned_date` 索引 / 时间戳）；验证：模型注册进 `Base.metadata`
- [x] 1.2 新增迁移 `0012_plan_entries`；不改既有表；验证：SQLite 往返、唯一约束存在
- [x] 1.3 `app/models/__init__.py` 注册

## 2. 后端 · 领域与 API（测试先行）

- [x] 2.1 先写 `tests/test_plan_api.py`：安排 / 越权 / 已完成 / 重复 / 移动 / 取消 / 区间与上限 / 候选 / 摘要口径 / 任务状态联动 / 删除级联 / 隔离 / 持久化；先跑出红灯
- [x] 2.2 新增 `app/domain/plan.py`：`PlanService.view / schedule / move / unschedule` + `delete_plan_entries_for_tasks`；摘要按 D5 计算（整数 half-up）
- [x] 2.3 日期区间校验：`from <= to`、跨度 ≤ 62 天；非法日期 422；重复安排 409
- [x] 2.4 新增 `app/schemas/plan.py` 与 `app/api/plan.py` 的 `create_plan_router(identity_resolver)`：`GET /api/plan`、`POST/PATCH/DELETE /api/plan/entries`；验证：未认证 401
- [x] 2.5 `app/core/app.py` 装配；`TaskService.delete` 与 `delete_tasks_for_project` 显式清理安排；验证：删除任务/项目后条目消失（同事务）
- [x] 2.6 唯一约束冲突映射为 409；补并发/重复提交用例
- [x] 2.7 迁移测试更新（head、建表、回退）

## 3. 前端 · 类型、API、Mock、分派

- [x] 3.1 `domain/learning.ts`：新增 `PlanEntry` / `PlanSummary` / `PlanTaskCandidate` / `PlanView` / `PlanQueryOptions`；移除旧 `StudyPlanDay` / `StudyPlanItem` / `StudyPlanItemKind`
- [x] 3.2 `api/domain/learning.api.ts`：`listPlan` / `scheduleTask` / `movePlanEntry` / `unschedulePlanEntry`，严格解析（完成率可缺省）
- [x] 3.3 `api/domain/learning.mock.ts`：`planEntries` store、同形 CRUD、摘要与排序、任务/项目删除级联；移除 `mockStudyPlan`
- [x] 3.4 `api/domain/learning.ts`：`studyPlan` 接 api 实现并登记 `API_BACKED_DOMAINS`；验证：漂移护栏

## 4. 前端 · Hooks

- [x] 4.1 `learningKeys.plan(userId, from, to, today)`；`usePlan(options)`；验证：键用例（区间与身份进入键）
- [x] 4.2 `useScheduleTask` / `useMovePlanEntry` / `useUnschedulePlanEntry`；成功后失效 plan
- [x] 4.3 **任务与项目的写操作失效 plan 键**（完成 / 重新打开 / 创建 / 编辑 / 删除 / 删除项目）；验证：失效用例

## 5. 前端 · `/plan` 页面

- [x] 5.1 新增 `pages/plan/PlanPage.tsx`，路由改为新页面；URL `view` / `date`
- [x] 5.2 日视图：日期切换、摘要、条目（完成复选框、项目、截止日期、预计时长、移动/移除）、安排任务对话框（未安排候选按项目分组）
- [x] 5.3 周视图：7 列概览、每日计数、点击进入日视图；移动端横向滚动
- [x] 5.4 加载 / 空 / 错误态、来源标注（`studyPlan`）、移动/移除的确认与提示
- [x] 5.5 完成动作复用现有任务 mutation；完成后计划、任务页、工作台同步

## 6. 收口 · 测试、文档与验证

- [x] 6.1 前端单测：API、Mock、hooks、页面（日/周/对话框/三态）
- [x] 6.2 E2E：`plan.spec.ts`（安排 → 完成 → 移动 → 取消 → 删除任务/项目 → 隔离 → 刷新），连续三轮无残留
- [x] 6.3 迁移往返（临时库）
- [x] 6.4 后端：pytest / ruff / format / mypy；前端：test / lint / typecheck / build
- [x] 6.5 浏览器实际验证并记录 `.scratch/study-plan/verification-log.md`
- [x] 6.6 更新架构文档（§2/§4.11/§5/§6/§10）、`backend/README.md`、前端 API README、E2E README、`docs/engineering/testing.md`、`GLOSSARY.md`
- [x] 6.7 代码审查（项目级 skill）并修复实质问题
- [x] 6.8 `openspec validate study-plan --strict`

## Workflow follow-up

- 多计划、周期任务、拖拽、提醒、AI 排期不在本阶段。
- 摘要不包含实测学习时长；任务完成已有活动，计划不接活动领域。
