# OpenTutor Frontend

OpenTutor 的独立前端工程。React 19 + Vite 8 + TypeScript 6 + Tailwind CSS v4 + shadcn/ui。

## 命令

```bash
npm install      # 安装依赖
npm run dev      # 本地开发服务器
npm run typecheck# TypeScript 类型检查
npm run lint     # ESLint
npm run build    # 类型检查 + 生产构建
npm run preview  # 预览生产构建
```

## 目录结构

```
src/
  api/
    domain/   学习领域仓储层（唯一知道数据来源的地方，当前直接读 mock）
    runtime/  Agent Runtime 适配层（唯一允许知道 AgentScope 的地方）
  components/
    ui/       通用 UI 组件（shadcn/ui）
    layout/   应用外壳：AppLayout / AppSidebar / PageContainer / Breadcrumb / ThemeToggle
    markdown/ Markdown 渲染
    error/    全局错误边界与路由错误页
    common/   跨页面组合件：StatTile / ActivityList
    project/  项目卡片、项目页签、项目表单对话框
    task/     任务列表
    knowledge/ 知识结构树
    resource/ 资源列表
    navigation/ 全局导航结构（侧边栏与路由表共用的唯一事实来源）
  dev/
    components-showcase/  仅开发环境的组件展示页（不进入生产构建）
  domain/    学习领域类型（纯类型，不 import 任何包）
  mock/      演示数据集（唯一存放处；只有 api/domain 可以 import）
  hooks/     数据获取 hook（use-learning-data）与外观设置 hook
  lib/       与业务无关的工具（cn、query client、显示文案、格式化、外观持久化）
  pages/
    workbench/ 工作台（日常入口）
    projects/  学习项目：列表页 + 详情页（五个页签）
    library/   资源库列表 + 资源详情
    knowledge/ 全局知识结构页（章节树 + 节点详情）
    workspace/ 其余模块页面（当前为占位骨架，后续批次替换）
    not-found/ 404
  styles/    全局样式与设计 Token
```

## 数据流

```
src/domain/learning.ts   纯类型：学习项目、资源、知识节点、任务、评估、会话……
        ↓
src/mock/learning-data.ts  演示数据集（唯一存放处）
        ↓
src/api/domain/learning.ts 异步仓储函数；不发 HTTP，不含任何请求地址
        ↓
src/hooks/use-learning-data.ts  TanStack Query 封装
        ↓
页面与产品组件（只允许 import hooks，不允许 import mock）
```

约束：页面与产品组件不得直接 import `@/mock`，也不得 import `@/api/domain`；
数据只从 hook 进入界面。将来接入真实后端时只需替换 `api/domain` 的实现。

**演示数据与真实证据的区分**：所有派生数值（进度、掌握度、学习时长）都带
`EvidenceBasis` 标记，`mock` 表示模拟值而非测量结果；界面上以「演示数据」徽标
明确标出，不会当成真实学习成效展示。

## 路由

工作台 `/`；我的学习 `/projects`、`/projects/:projectId`（及其五个页签
`/resources`、`/knowledge`、`/tasks`、`/assessments`）、`/plan`、`/tasks`；
知识与资源 `/library`、`/library/:resourceId`、`/knowledge`；AI 导师 `/mentor`、
`/mentor/history`；学习实验室 `/lab`、`/lab/:experimentId`；设置 `/settings`、
`/settings/appearance`；另有 404 与仅开发环境的 `/dev/components`。

## 学习项目

项目是学习的容器：资源、知识结构、任务、评估与导师会话都挂在项目下面。
列表页提供状态筛选、名称搜索与创建入口；详情页用五个页签（概览 / 资源 /
知识结构 / 任务 / 评估）承载内部维度，**页签状态写在 URL 里**，刷新与深链接
都能回到同一位置。

写操作（创建项目、编辑项目、切换项目状态、修改任务状态）全部经由
`api/domain/learning.ts`，页面不直接接触演示数据集。

## 知识与资源

资源库 `/library` 汇总全部资料：分类按钮由数据动态推导，搜索同时匹配标题与来源名，
**筛选状态写在 URL 查询参数里**（`q` / `category`），刷新后恢复，浏览器前进/后退可回到
上一个筛选状态。分类切换产生历史条目，搜索输入用 replace 避免逐键写入历史。

资源详情 `/library/:resourceId` 把「原文」与「模型生成」分开呈现：原文摘录与模型摘要
各自成区，摘要标注 `summaryBasis`（演示数据）；来源位置只在资料确实提供时显示章节与
「第 N 页」，缺失时明确写「无可靠来源信息」，**不推断、不编造页码**。

知识结构 `/knowledge` 复用 `components/knowledge/KnowledgeTree`，左树右详情：章节可展开/收起，
节点详情含学习目标、前置知识点（可点击跳转）、关联资源（跳资源详情）、掌握度及其证据来源。
**节点选中与项目筛选写在 URL 里**（`node` / `project`），刷新后恢复；跨项目的前置知识点会自动
退出项目筛选范围，避免「点了却看不到」。没有知识结构数据或项目没有节点时明确说明，不伪造节点。

资源归属以 `Resource.projectIds` 为唯一权威来源，`LearningProject.resourceIds` 只是镜像，
不参与查询。

## 组件展示页（仅开发环境）

开发服务器启动后访问 **http://localhost:5180/dev/components**，可看到全部 40 个迁移组件的真实
渲染与可操作示例，并可在页面内切换浅色/深色主题。

该路由只在 `import.meta.env.DEV` 为真时注册并采用动态 `import`，因此生产构建产物中不含这部分代码。

## 依赖来源

本工程的依赖版本与 `agentscope/examples/web_ui/frontend` 中经过验证的版本对齐（版本号取自其
`pnpm-lock.yaml` 的解析结果），并去掉了本轮用不到的包。通用 UI 组件与 Markdown 组件自上游逐字
迁移，行为保持不变。

## 当前范围

已交付：独立前端工程与基础资产迁移（40 个通用 UI 组件已通过 `/dev/components`
的渲染与交互验收），以及产品级工作空间的前两批——学习领域类型、演示数据层、
数据获取 hook、六组全局导航与 18 条路由、工作台，以及学习项目模块（列表页
的筛选/搜索/创建，详情页的五个页签）；第三批交付知识与资源（资源库列表与
筛选、资源详情、知识结构页）。

尚未实现：学习计划与任务页、AI 导师对话工作区、学习实验室、
设置表单。这些页面的路由与导航入口已经就位，当前渲染
`src/pages/workspace/ModulePlaceholder.tsx` 提供的骨架（模块定位 + 计划能力
清单 + 数据层里已有的真实记录），后续批次逐个替换。

尚未接入 Chat 运行时，也未接入 AgentScope。资源库本轮是只读的：没有上传入口、
没有真实文档解析、没有向量索引，资源集合来自演示数据集。

**数据持久化**：除外观偏好写入 localStorage 外，所有数据（含任务完成状态、
新建与编辑的项目）都只存在于模块内存中，**整页刷新即回到初始数据**。接入
真实后端时替换 `api/domain` 的实现即可。
