# Resource Domain 第一阶段 · 验证记录

**日期**：2026-11-21
**对应**：`openspec/changes/archive/2026-12-03-resource-domain/tasks.md` 7.6

## 环境

| 项 | 值 |
| --- | --- |
| 后端 | `uv run uvicorn app.main:app --port 8020`，开发库 `backend/var/opentutor.db`（已迁移到 `0007_resource_projects`） |
| 前端 | `npm run dev -- --port 5180`，`VITE_OT_DATA_SOURCE=hybrid`、`VITE_OT_HYBRID_DOMAINS=projects,resources`、`VITE_OT_AUTH_MODE=session` |
| 账号 | `demo`（已有 2 个项目）、`bob`（无项目、无资源） |

## 浏览器步骤与断言

1. **未创建时**：`/library` 显示「共 0 个资源 · 真实数据」，空态文案「资源库还是空的」，
   「新建资源」入口存在 ✔
2. **新建**：填写标题「线性代数讲义」、分类「教材」、来源「MIT OCW」、页码 42，
   勾选「demo 的私有项目」→ 列表变为「共 1 个资源」，分类筛选出现「教材 1」✔
3. **详情**：显示「第 42 页」、关联项目「demo 的私有项目」，
   摘要区显示「暂无模型摘要」——真实资源没有模型产出，界面如实说明 ✔
4. **编辑**：把标题改为「线性代数讲义（修订）」→ 详情页立即显示新标题 ✔
5. **项目关系镜像**（HTTP 直查）：`GET /api/projects` 中
   `demo 的私有项目.resourceIds` 含该资源 id，`relationsAvailability.resourceIds = available`；
   另一个项目的 `resourceIds = []` 且同为 `available`（空 = 确实没有）✔
6. **删除**：点「删除」→ 出现应用内确认对话框「确定删除「…」吗？此操作不可撤销。」
   → 确认后列表回到「共 0 个资源」，项目侧 `resourceIds` 变为 `[]` ✔
7. **跨账号**：登出、用 `bob` 登录 → 资源库「共 0 个资源」；
   直接访问 `demo` 的资源详情 URL → 显示「未找到该资源」，**页面不含资源标题** ✔

## 截图

- `e2e-bob-resource-404.png` —— bob 直接访问 demo 的资源详情，显示未找到。

## HTTP 直查补充

- `POST /api/resources` 只带 `title` → 201，响应 `summaryBasis: "none"`、`sourceLocation: null` ✔
- 创建时带 `sourcePage: 42` → 响应 `sourceLocation: {"chapter": null, "page": 42}` ✔
- 删除后 `GET /api/projects` 的 `resourceIds` 为空 ✔

## 未覆盖

- 真实 PostgreSQL 上的迁移与 JSON 列（按架构文档 §10.1 的清单验证）。
- 文件上传、文档解析、RAG 不在本阶段范围。
- 删除确认使用的是应用内对话框（`ConfirmDialog`），不是浏览器原生 `window.confirm`——
  后者无法在组件测试中断言。
