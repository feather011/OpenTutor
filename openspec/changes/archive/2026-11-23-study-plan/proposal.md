# Proposal

## Why

`/plan` 目前是占位页：数据来自 `buildStudyPlan()` 按"今天所在的一周"轮转生成的演示条目，
与真实任务、真实完成状态无关；api / hybrid 模式下 `studyPlan` 领域没有后端实现，
页面只能显示「尚未接入真实后端」。用户无法把已经建好的任务放进日程，也无法看到
"今天该做什么、这周做得怎么样"。

任务、知识结构、评估与活动都已落库。学习计划缺的不是又一个业务对象，而是**任务在时间轴上的
放置**：一条记录回答"哪个任务安排在哪一天"。状态、标题、时长、截止日期仍然只属于任务。

## What Changes

- **新增 `plan_entries` 表**：`id / user_id / task_id / planned_date / created_at /
  updated_at`，`(user_id, task_id)` 唯一——一个任务最多安排一次。**不建计划头表**：
  一个账号一份隐式计划。
- **新增学习计划 API**：
  - `GET /api/plan?from=&to=&today=`：区间内的安排 + 摘要 + 未安排任务候选；
  - `POST /api/plan/entries`、`PATCH /api/plan/entries/{id}`、
    `DELETE /api/plan/entries/{id}`：安排、移动、取消。
- **摘要在服务端计算**：只统计已到日期的安排项；分母为 0 时完成率为 `null`（界面显示「—」），
  未来安排单列；不统计"实际学习时间"。
- **删除一致性**：删除任务时在同一事务里删除它的安排；删除项目走现有任务级联路径，
  一并清理。取消安排不删除任务，完成任务不删除安排。
- **前端 `/plan` 升级**：日视图（安排 / 移动 / 取消 / 完成，候选任务按项目分组）、
  周视图（7 列概览）、摘要条、URL 状态（`view` / `date`）、三态与来源标注。
- **数据源**：`studyPlan` 领域接入真实 API 并登记 `API_BACKED_DOMAINS`；Mock 实现
  真实的安排、移动、取消与级联，行为与 API 同形；Hybrid 逐领域生效。
- **不接入活动领域**：安排 / 移动 / 取消是规划动作，不是学习行为；任务完成已有活动记录。

## Capabilities

### New Capabilities

- `study-plan`: 任务在日期上的安排（创建 / 移动 / 取消）、区间查询、执行摘要、
  任务与项目删除时的一致性清理、按账号隔离。

### Modified Capabilities

无。

## Impact

- **新增数据表**：`plan_entries`（迁移 `0012_plan_entries`）。
- **新增依赖**：无（日期选择复用已有的 `react-day-picker`）。
- **改动的既有代码**：
  - 后端：`app/models/__init__.py`、`app/core/app.py`、`app/domain/plan.py`（新）、
    `app/domain/tasks.py`（删任务时清理安排、项目级联清理）。
  - 前端：`domain/learning.ts`（计划类型，移除旧的 `StudyPlanDay`）、
    `api/domain/learning.{ts,api.ts,mock.ts}`、`hooks/use-learning-data.ts`、
    `pages/plan/`（新页面）、`pages/workspace/module-pages.tsx`（移除占位页）、`App.tsx`。
- **改动的既有测试**：`test_migrations.py`（head 版本）、`learning.test.ts`（导出清单）、
  任务接口测试补充"删除任务清理安排"、页面测试。**改写而非删除**。
- **归档顺序**：依赖任务领域（`tasks`）与项目归属；只新增能力。
