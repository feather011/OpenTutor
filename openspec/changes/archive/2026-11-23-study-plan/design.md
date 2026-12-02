# Design

## Context

- `/plan` 是 `ModulePlaceholder`，数据来自 `mockStudyPlan`（按周轮转的演示条目，含 task /
  resource / mentor 三类），与真实任务无关。
- 任务领域已完整：`tasks(project_id, title, detail, status, priority, due_date,
  estimated_minutes, completed_at)`，CRUD + 状态流转 + 越权 404 已有测试。
- 任务必须归属项目；任务与知识节点之间没有关系。计划因此只按任务排期。
- 活动领域已落库，但活动由业务写入自动产生。

## Goals / Non-Goals

**Goals**

- 把已有任务安排到日期；跨项目；日视图与周视图可真实使用。
- 安排 / 移动 / 取消 / 完成四个动作形成闭环，状态与任务页、工作台一致。
- 摘要口径明确、可测试，不伪造进度。
- 删除任务 / 删除项目时计划绝不留下悬空条目。

**Non-Goals**

- 不做计划实体（名称 / 周期 / 多计划）、周期任务、拖拽、提醒、AI 排期。
- 不做实际学习时长统计（没有计时数据）。
- 不接入活动领域。
- 不修改任务的状态、标题、截止日期或预计时长语义。

## Decisions

### D1：只建 `plan_entries`，不建计划头表

```text
plan_entries(
  id String(36) PK,
  user_id String(100) 非空索引,
  task_id String(36) 非空 + 外键 tasks.id,
  planned_date Date 非空 + 索引,
  created_at / updated_at,
  UNIQUE (user_id, task_id)
)
```

- 一个账号一份**隐式计划**：全部安排就是这份计划，不需要"计划名称 / 起止日期"这类暂无需求
  的字段。将来出现"学期计划 / 冲刺计划"时再加头表与 `plan_id`。
- **只存 `task_id` 与日期**。标题、状态、优先级、截止日期、预计时长、项目全部读任务侧，
  计划表里存任何一项都会变成第二处写法。
- `planned_date` 是日期（`YYYY-MM-DD`），不是时刻：与任务 `dueDate` 同一语义。
- 唯一约束放在**数据库层**：同一任务只能安排一次；并发重复提交由约束兜底，业务层
  映射为 409 `conflict`（"任务已经安排过了"）。

### D2：任务与项目是唯一事实源

- 完成 / 重新打开：只改任务状态；计划条目原样保留，展示与摘要随任务状态变化。
- 编辑标题 / 优先级 / 预计时长 / 截止日期：计划不缓存，读取时联表派生。
- `dueDate` 与 `plannedDate` **互不同步**：截止日期是"最晚做完"，安排日期是"打算哪天做"。
  界面同时显示两者；`plannedDate > dueDate` 时给一个提示，但不自动改任何一边。
- 取消安排只删条目，不删任务。

### D3：删除一致性

| 操作 | 行为 |
| --- | --- |
| `TaskService.delete` | 同一事务内删除该任务的 `plan_entries`，再删任务 |
| 删除项目（`delete_tasks_for_project`） | 先删项目下任务的 `plan_entries`，再删任务 |
| 删除评估 / 资源 / 知识节点 | 与计划无关 |
| 删除计划条目 | 任务保留 |

SQLite 默认不启用外键级联，全部显式删除；外键仍然写上，给 PostgreSQL 多一层保护。

### D4：查询、摘要与"今天"

`GET /api/plan?from=&to=&today=`：

- `from <= to`，且 `to - from <= 62` 天（两个月），否则 422——避免无界查询。
- `today` 由前端按用户本地日期传入；缺省用服务端日期。服务端只做日期比较，
  不存时刻，因此不会出现 UTC 跨日把"今天"算错。
- 返回三部分：
  - `entries`：区间内的安排，联表派生任务与项目名，按 `planned_date`、
    `task.status != done` 优先、`due_date`、`created_at` 排序；
  - `summary`：见 D5；
  - `unscheduledTasks`：当前账号**未完成且尚未安排**的任务（按项目分组由前端完成），
    避免修改任务 API，也避免"只取本周计划就误判其他任务未安排"。

`POST /api/plan/entries {taskId, plannedDate}`：任务必须属于当前账号（否则 404）；
已完成的任务拒绝安排（422，避免把已完成的事重新排进日程）；重复安排 409。
`PATCH /api/plan/entries/{id} {plannedDate}`：只改日期，不能换任务。
`DELETE /api/plan/entries/{id}`：取消安排。

### D5：摘要口径

```text
asOf              = min(today, to)
到期安排  duePlanned          = planned_date ∈ [from, asOf] 的条目数
已完成    dueCompleted        = 上述条目中 task.status == done
完成率    completionRate      = duePlanned == 0 ? null : round(dueCompleted / duePlanned * 100)
预计时长  duePlannedMinutes   = 上述条目 estimated_minutes 之和
已完成时长 dueCompletedMinutes = 上述条目中已完成项的 estimated_minutes 之和
逾期未完成 overdue            = planned_date < asOf 且 task.status != done
未来安排  futurePlanned       = planned_date > asOf 的条目数
```

- 分母只含**已到日期**的安排：不把明天的计划算成"未完成"。
- 完成率在分母为 0 时是 `null`，界面显示「—」——0/0 不是 0%。
- 时长是用户填写的预计值，不是实测；界面上要标「预计」。
- 百分比用整数运算 half-up（与评估掌握度同一算法），前后端一致。

### D6：前端

- 路由 `/plan` 指向新的 `PlanPage`；URL 保存 `view=day|week`、`date=YYYY-MM-DD`。
- 数据：`plan(userId, from, to, today)` 查询键；`usePlan / useScheduleTask /
  useMovePlanEntry / useUnscheduleTask`。安排 / 移动 / 取消成功后失效 plan 键。
- **任务写操作失效 plan 键**：完成 / 重新打开 / 编辑 / 删除、以及项目删除都会改变
  计划页的展示与摘要；在现有任务与项目 mutation 的失效范围里补上 plan 前缀。
- 完成动作复用 `useCompleteLearningTask` / `useSetLearningTaskStatus`，不引入"计划完成"。
- 日视图：日期切换（Calendar 弹层）、摘要、按项目分组的条目、完成复选框、
  移动 / 移除；「安排任务」对话框列出未安排候选并默认选中当前日期。
- 周视图：7 列（周一至周日）紧凑条目 + 每日计数；点条目进入该天的日视图操作。
- 三态与来源标注沿用现有口径；失败不显示成空。移动端周视图横向滚动。
- Mock 同形：store 里维护 `planEntries`，同一套校验、排序与摘要；种子数据把演示任务
  安排到本周；删除任务 / 项目时同步清理。旧的 `mockStudyPlan` 与 `StudyPlanDay` 类型移除。

### D7：测试策略

- 后端 `test_plan_api.py`：安排（越权 404 / 已完成 422 / 重复 409）、移动、取消、
  区间校验、排序、候选任务、摘要口径（0 分母、未来、逾期、half-up）、任务完成/重开、
  删除任务与删除项目的级联、重启持久化、迁移 0012。
- 前端：API 解析、Mock 全流程、hooks 键与失效、页面日/周视图与对话框、三态与来源。
- E2E：安排 → 完成 → 移动 → 取消 → 删除任务 / 项目；跨账号；连续三轮无残留。
