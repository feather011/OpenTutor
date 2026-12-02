# Proposal

## Why

学习活动目前是**纯演示数据**：工作台的「最近发生了什么」、项目概览的活动列表、
项目卡片上的「最近活动」都读 `learning.mock.ts` 里写死的几条记录。用户实际做的
事——建项目、加资源、完成任务、搭知识结构、提交评估——在活动流里完全看不到；
而活动流恰恰是把这些分散操作串成"我最近做了什么"的唯一视图。

项目、资源、任务、知识结构、评估都已经落库。活动只差一件事：**在成功的业务写入
发生时，顺手留下一条可追溯的记录**。

## What Changes

- **新增 `activities` 表**：`id / user_id / project_id / project_name / kind / title /
  detail / outcome / related_id / occurred_at`。
  - `project_id` **不加外键**：项目被删除后，历史活动仍要能读、能看懂；
  - `project_name` 是**发生时的快照**，项目删除后展示不依赖已不存在的行。
- **活动由业务操作自动产生**（与业务写入同一个事务）：
  - 学习项目：创建、状态变更、删除；
  - 学习资源：创建、编辑（含项目关联变化）、删除；
  - 学习任务：创建、编辑、完成、重新打开、删除；
  - 知识结构：章节 / 知识点的创建、编辑、删除（含知识点资源关联变化）；
  - 评估：创建、编辑草稿（有变化时）、提交完成、删除。
- **不记录只读操作、失败请求与无变化的重复 PATCH**：更新事件只在该次请求真的
  改变了字段时写入；重复提交评估本身就是 409，不会产生第二条活动。
- **新增只读 API**：`GET /api/activities?projectId=&limit=`；`DELETE /api/activities/{id}`
  仅用于回收自己的历史记录（前端不暴露入口，E2E 清理需要）。
- **三处展示读同一份真实数据**：工作台（跨项目）、项目概览（按项目）、项目卡片
  （该项目最近一条）。活动列表按发生时间倒序，时间相同按 id 倒序兜底。
- **删除后的可读性**：项目被删后，活动仍显示项目名快照；前端不再把已删项目渲染成
  可点击链接。
- **Mock 保持不变**：演示数据继续提供活动流示例（来源标注为演示数据）；API 模式
  使用真实活动，不回落 Mock。**本阶段不为 Mock 写操作伪造活动。**

## Capabilities

### New Capabilities

- `activity-feed`: 由真实业务操作自动产生的学习活动记录、按用户/项目的查询与隔离、
  活动的时间排序与删除后仍可读的展示语义。

### Modified Capabilities

无。

## Impact

- **新增数据表**：`activities`（一条迁移 `0011_activities`）。既有表结构不变。
- **新增依赖**：无。
- **改动的既有代码**：
  - 后端：`app/models/__init__.py`、`app/core/app.py`、`app/domain/activities.py`（新）、
    `app/domain/projects.py` / `resources.py` / `tasks.py` / `knowledge.py` /
    `assessments.py`（在写入成功后记录活动）。
  - 前端：`domain/learning.ts`（`ActivityKind` 增加 project / knowledge，活动带项目名快照）、
    `api/domain/learning.{ts,api.ts}`、`hooks/use-learning-data.ts`（活动键带用户维度、
    所有写操作失效活动缓存）、`components/common/ActivityList.tsx`（已删项目不可点击、
    新图标）、`pages/...`（三处展示与来源标注）。
- **改动的既有测试**：`test_migrations.py`（head 版本）、`learning.test.ts`（导出清单与
  分派）、各业务测试补充“活动是否产生”的断言（只增不减）。
- **归档顺序**：依赖既有五个业务领域的写入点；本变更只新增能力。
