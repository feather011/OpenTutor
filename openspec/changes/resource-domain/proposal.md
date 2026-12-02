# Proposal

## Why

资源库目前是一条**只读且只走 Mock** 的展示链路：前端有完整的 `Resource` 领域类型、12 条演示数据、
资源库与详情页、按项目过滤的 hook，但后端没有任何资源表、模型或接口。结果是：

- 用户无法创建、编辑、删除资源——资源库只能看演示数据；
- 资源与学习项目没有真实关联，项目响应里的 `resourceIds` 恒为空且标记为
  `relationsAvailability.resourceIds = unavailable`；
- 资源数据没有用户隔离可言，因为根本没有落库的数据。

这使"资源是学习的事实"这条产品语义停留在界面上。资源领域是知识结构与评估的前置，
不先把它变成真实持久化的业务实体，后续的解析、知识提取与检索都没有可依附的对象。

## What Changes

- **新增两张表**：`resources`（资源元数据）与 `resource_projects`（资源 ↔ 项目的多对多）。
  不建文件表、不建解析结果表——本阶段不做上传与解析。
- **新增资源 CRUD API**：`GET/POST /api/resources`、`GET/PATCH/DELETE /api/resources/{id}`。
  全部按 `user_id` 隔离，越权一律 404。
- **资源可以独立创建**，不强制关联项目；一个资源可关联多个项目；关联通过 `PATCH` 的
  `projectIds` **全量替换**（提供即替换，不提供则不变）。
- **项目关系改为真实派生**：`derive_project_relations()` 从 `resource_projects` 查
  `resourceIds`，并把该类关系的可用性从 `unavailable` 改为 `available`；其余四类不变。
- **前端资源领域接入真实后端**：`dispatch` 为 resources 提供 api 实现，
  `API_BACKED_DOMAINS` 登记 `resources`，Mock 补齐写方法，查询键补上用户维度。
- **新增资源表单**：新建 / 编辑（含项目多选）/ 删除确认。
- **不伪造来源**：资源没有可靠的章节/页码时这两列为空；没有模型摘要时
  `summaryBasis` 取新值 `none`，界面显示"暂无摘要"，不把用户填写的内容说成模型生成。

## Capabilities

### New Capabilities

- `resource-management`: 学习资源的创建、查看、编辑、删除，资源与学习项目的多对多关联，
  `user_id` 级别的数据隔离，以及"来源信息绝不被编造"的约束。

### Modified Capabilities

无。现有项目关系规格只要求"身份解析集中在唯一入口"，本变更不动它；资源相关的展示需求
写在未归档的 `product-workspace-foundation` 变更里，本变更只新增管理能力，避免对不存在的主规范
写 MODIFIED（那会让归档被阻断）。

## Impact

- **新增数据表**：`resources`、`resource_projects`（两条 Alembic 迁移）。
  `learning_projects` 表结构不变——关系只存在关联表里，不写回项目表。
- **新增依赖**：**无**（不引入 `python-multipart`；本阶段没有文件上传）。
- **新增运行时配置**：无。存储目录与上传上限属于下一阶段。
- **改动的既有代码**：
  - 后端：`app/models/__init__.py`（注册模型）、`app/core/app.py`（装配路由）、
    `app/domain/project_relations.py`（唯一的关系读取入口改为查关联表）。
  - 前端：`api/domain/learning.{ts,api.ts,mock.ts}`、`hooks/use-learning-data.ts`、
    `domain/learning.ts`（`ResourceSummaryBasis`）、`components/resource/`、`pages/library/`、
    `lib/labels.ts`。
- **改动的既有测试**：`test_migrations.py`（head 版本）、`learning.test.ts`（导出清单与
  分派断言）、若干资源相关页面测试。**改写而非删除**，用例总数只增不减。
- **归档顺序**：本变更只新增能力，可独立归档，不受 PWF → BF → authentication 的顺序影响。
