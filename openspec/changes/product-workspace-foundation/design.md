# Design

## Context

现状（本变更开始前）：

- 前端只有外壳：`AppLayout` + 单条导航（工作台 → `/`）+ 首页一张说明卡片 + 404；
- 40 个通用 UI 组件已迁移并完成渲染/交互验收（见 `/dev/components`），但没有任何业务页面在用；
- `src/domain/`、`src/api/domain/`、`src/api/runtime/` 只有约束文档，没有代码；
- 没有后端，没有任何 API 契约；
- 主 spec `frontend-foundation` 中仍有一条"业务页面延后"的场景，与本次范围冲突（已在 delta 中以
  REMOVED + ADDED 处理）。

产品约束（来自项目 CLAUDE.md）：LearningProject 是长期业务实体，不等于 Agent 会话；学习进度必须
有可观察证据支撑；资源必须可追溯来源；AI 导师贯穿学习过程而不是独立聊天产品。

## Goals / Non-Goals

**Goals**

- 建立一套能承载真实产品信息的页面结构：导航 → 页面 → 页面内分区，三级可达。
- 让"以项目为中心"在界面上真实成立：项目是入口、是上下文、是 AI 会话的归属。
- 全部数据来自 Mock，但数据形状与访问方式按"未来会换成真实 API"设计。
- 最大化复用已迁移的 40 个组件，新增组件控制在必要范围。

**Non-Goals**

- 不实现真实后端、鉴权、持久化（除外观设置写 localStorage）。
- 不实现题目作答、评分算法、证据计算逻辑——评估页只展示既有记录。
- 不引入图表库、日历库、状态管理库。
- 不改动 40 个迁移组件，不改动 `agentscope/`。

## Decisions

### D1：三层信息架构（全局 → 项目 → 内容）

**选择**：全局导航只到"功能区"；项目是一个有独立内部导航的实体页；资源有独立详情页；Lab 只保留占位路由。

```
全局（侧边栏）               项目内（页签）            内容详情
├─ 工作台                     概览                     资源详情  /library/:id
├─ 我的学习                   资源                     Lab 占位  /lab/:spaceId
│  ├─ 学习项目 ───────────→   知识结构
│  ├─ 学习计划                 任务
│  └─ 学习任务                 评估
├─ 知识与资源
│  ├─ 资源库
│  └─ 知识结构
├─ AI 导师
│  ├─ 对话工作区
│  └─ 历史会话
├─ 学习实验室（占位，行为已移交）
└─ 设置
```

**理由**：如果所有内容都平铺在侧边栏，导航会退化成"后台管理系统菜单"；把项目内部的五个维度收进
项目页签，既体现"项目是容器"，也保证侧边栏稳定不膨胀。

> `/lab` 与 `/lab/:spaceId` 的页面行为由
> `openspec/changes/interactive-exploration-lab/` 定义；本变更只保留导航入口与占位路由，
> 不再定义实验列表/详情。交接记录见本目录 `SUPERSESSION.md`。

### D2：路由表

| 路由 | 页面 | 说明 |
|---|---|---|
| `/` | 工作台 | 欢迎区 + 5 个信息区 |
| `/projects` | 项目列表 | 筛选、搜索、创建入口 |
| `/projects/:projectId` | 项目概览 | 默认页签 |
| `/projects/:projectId/resources` | 项目资源 | |
| `/projects/:projectId/knowledge` | 项目知识结构 | |
| `/projects/:projectId/tasks` | 项目任务 | |
| `/projects/:projectId/assessments` | 项目评估 | |
| `/plan` | 学习计划 | 周视图 |
| `/tasks` | 学习任务 | 跨项目聚合 |
| `/library` | 资源库 | 分类 + 搜索 |
| `/library/:resourceId` | 资源详情 | 来源可追溯 |
| `/knowledge` | 知识结构 | 树 + 节点详情 |
| `/mentor` | 对话工作区 | 三栏 |
| `/mentor/history` | 历史会话 | 按项目筛选 |
| `/lab` | 学习实验室 | 路由占位；空间列表由 interactive-exploration-lab 定义 |
| `/lab/:spaceId` | Lab 工作区 | 路由占位；行为由 interactive-exploration-lab 定义 |
| `/settings` | 基础个人设置 | |
| `/settings/appearance` | 外观设置 | 主题：浅色/深色/跟随系统 |
| `*` | 404 | |
| `/dev/components` | 组件展示 | 仅开发环境 |

页签状态放在 URL 中，保证可深链、可刷新恢复。

### D3：数据层——类型在 domain，样本在 mock，入口在 api/domain

```
src/domain/learning.ts        纯类型：LearningProject / Resource / KnowledgeNode / LearningTask /
                              Assessment / ActivityEvent / MentorSession / ChatMessage / ToolCall /
                              Experiment / StudyPlanDay / LearnerProfile
src/mock/learning-data.ts     样本数据（唯一存放处）
src/api/domain/learning.ts    异步函数，返回 domain 类型；当前直接读 mock，不发 HTTP
src/hooks/use-learning-data.ts   TanStack Query 封装（缓存、加载态）
```

**约束**：页面与产品组件只允许 import `@/hooks/*`；只有 `api/domain` 可以 import `@/mock`。
这条约束由 grep 检查（见 tasks 的验收步骤），未来接真实后端时只替换 `api/domain` 的实现。

**理由**：用户明确要求"不要为了展示页面提前建立虚假的后端 API"。仓储函数不是 API 客户端——它
没有 URL、没有网络调用，但保留了异步签名，使替换成本收敛到一个目录。

### D4：组件复用优先，新增限定 9 个组合件

**复用**（不新增）：Card、Button、Badge、Progress、Tabs、Item、Table、Avatar、Separator、Empty、
Skeleton、Spinner、Input、Textarea、Select、Checkbox、Switch、Label、Field、InputGroup、Dialog、
Sheet、DropdownMenu、Collapsible、Tooltip、Popover、Sonner、MessageScroller、Message、Bubble、
Markdown、Calendar、ScrollArea（无此组件，用 overflow 容器）。

**新增判据**：同一组合在 ≥2 个页面出现，或承担明确产品语义且内部结构复杂。

| 新组件 | 被谁使用 |
|---|---|
| `common/StatTile` | 工作台、项目概览 |
| `project/ProjectCard` | 工作台、项目列表 |
| `project/ProjectNav` | 项目详情（页签） |
| `common/ActivityList` | 工作台、项目概览 |
| `task/TaskList` | 工作台待办、任务页、项目任务 |
| `knowledge/KnowledgeTree` | 知识结构页、项目知识结构 |
| `resource/ResourceList` | 资源库、项目资源 |
| `mentor/MentorComposer` | 对话工作区 |
| `mentor/ToolCallPanel` | 对话工作区消息内 |

只用一个页面的结构一律内联（例如实验卡片、设置表单），不提取组件。

### D5：三种页面骨架

- **列表页**：页头（标题/描述/主操作）→ 过滤条 → 网格或列表 → 空状态。用于项目列表、资源库、实验室。
- **详情页**：面包屑 → 页头（标题/元信息/操作）→ 页签或分栏 → 内容区。用于项目详情、资源详情、实验详情。
- **工作区页**：全高 flex，区域独立滚动。仅用于对话工作区（左：会话列表；中：消息；右/下：输入与工具详情）。

列表与详情都不使用"一屏一卡片 + 几行文字"的写法；每个区域必须有可操作入口或可读数据。

### D6：桌面优先，移动端基本可用

侧边栏沿用 `collapsible="icon"`，窄视口由 Sheet 承载；两栏布局在窄屏降为单栏；表格允许横向滚动；
对话框在窄屏占满宽度。不做移动端专属交互设计。

### D7：不新增依赖

进度用 `Progress` 与 CSS 条形实现；日历用现有 `Calendar`（react-day-picker）而非排期库；
不引入图表库、不引入状态管理库（TanStack Query 已在）；表单用受控 state，不引入表单库。

### D8：AI 导师归属于学习项目

每个 `MentorSession` 带 `projectId`；会话工作区头部与历史列表都显示所属项目；历史列表支持按项目
筛选。在工作区之外不提供"全局聊天"入口。

### D9：与既有 spec 冲突的处理

`frontend-foundation` 的「Migrated assets preserve upstream behaviour」含"业务页面延后"场景，
本次以 `REMOVED Requirements`（附 Reason / Migration）+ 新要求「Migrated assets are reused by
product pages」替换，而不是在实现中绕开它。

## Risks / Trade-offs

- **Mock 形状与未来 API 不一致** → 用 domain 类型约束 mock；替换时以类型为契约，必要时改类型而非页面。
- **页面数量大（18 条路由）** → 分阶段实施，每阶段可独立验收（见 tasks）。
- **40 组件缺少图表与分页** → 用 Progress、CSS 条形与"加载更多/全量列表"代替，不引入依赖。
- **视觉容易退化成后台管理系统** → 通过 D1 的项目中心结构与 D5 的三种骨架约束；工作台强调"今天做什么"。
- **移动端"基本可用"的边界模糊** → 以"无横向滚动、主要入口可点击、内容不溢出"为验收线。
- **项目详情页签与知识结构树的数据量** → 沿用 Mock，数据量受控，不提前做虚拟滚动。

## Migration Plan

1. 先落地数据层（domain → mock → api/domain → hooks），页面才有稳定契约。
2. 按"工作台 → 项目 → 资源与知识 → 导师 → 实验室 → 设置"顺序增量替换页面，每一步都可构建、可浏览。
3. `HomePage` 由 `WorkbenchPage` 取代；404 与 `/dev/components` 保持不变。
4. 回滚方式：本次只新增文件并把 `/` 指向新页面，回滚只需还原 `App.tsx` 的路由与删除新增目录。

## Open Questions

- 学习计划的时间粒度是否就是"周"？是否需要在后续引入月视图（本轮按周实现）。
- 评估页是否需要作答交互（本轮只展示记录与得分）。
- 资源详情是否需要在后续支持内嵌阅读器（本轮为结构化信息 + 摘要）。
- 何时引入图表库（本轮明确不引入）。
