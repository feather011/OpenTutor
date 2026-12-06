# mentor-workspace-consolidation 验证记录

日期：2026-12-04。范围：导师工作区首轮改版、合并后的“本轮依据”、输入区控制与响应式行为。

## 实现

- 顶栏显示项目 / 会话；新会话从顶栏选择项目，发送第一条消息才创建会话。
- 新项目会话默认“搜索项目资料”；资源详情入口继续通过 `scope=selected` 默认“只搜索已选资料”；显式 `scope=general` 保持普通对话。
- 回答方式、模型切换集中到输入区上方；资料选择默认折叠，展开后才能增删本轮资料。
- 每条回答的活动与引用合并为一个默认折叠的“本轮依据”；展开后显示范围、预检索、预先传入证据、引用、工具调用与失败信息；单条原文仍单独折叠并保留服务端核验。
- 用户消息改为浅绿气泡，导师回答使用白色卡片；导师页移除重复的数据源提示。
- 普通对话没有活动时不显示空依据；工具摘要只显示白名单字段，无法识别时使用通用提示。

## 实际执行

| 命令 | 结果 |
| --- | --- |
| 受影响 Vitest（MessageItem / SourcesPanel / Workspace / CitationList / ReadingPanel） | 58 项通过 |
| 前端全量 Vitest `--maxWorkers=2` | 999 通过 / 1000；唯一失败为既有 `PlanPage.test.tsx:463` 的 `source-notice` 断言 |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `npm run build` | 通过（仅既有 chunk size 警告） |
| Playwright `mentor.spec.ts` + `immersive-reading.spec.ts` + `learning-mainline.spec.ts` | 23/23 通过 |
| `openspec validate --all --strict` | 37/37 通过 |

## 浏览器检查

- Fake Runtime 下 1280×900 检查导师工作区：顶栏项目/会话、输入区控制、合并依据展开和引用行均正常；文档无横向溢出。
- 390×844 检查导师工作区：回答方式、模型、输入框可用；依据展开后无横向溢出。
- 390×844 检查阅读页导师面板：选段提问、依据展开、引用行和输入区正常，文档与依据区域无横向溢出。
- 页面截图位于本机临时目录：`mentor-activity-project.png`、`mentor-activity-general.png`、`mentor-activity-mobile.png`、`reading-panel-desktop.png`、`reading-panel-mobile.png`。

## 回归调整

- 新会话默认项目资料后，原有依赖默认普通对话的 Playwright 用例显式选择“不主动搜索”。
- 引用现在位于“本轮依据”内部，阅读页与主线 E2E 先展开依据，再展开单条原文。
- 选段 E2E 在 `selectText()` 后派发 `pointerup`，与阅读页当前的选段入口一致。

## 未完成

- `tasks.md` 5.4 人工验收仍待用户确认；本轮只完成自动化、浏览器布局与阅读面板检查。
- 工作区原有未提交改动未暂存、未提交。

## 验收 Playwright（2026-12-04）

- 新增 `frontend/e2e/mentor-acceptance.spec.ts`，对应用户验收清单 6 项：新会话默认项目资料、资源详情入口默认已选资料、三种范围说明与重试范围、单一“本轮依据”和两级折叠、切换会话/归档只读、手机工作区与阅读页无横向溢出。
- 验收套件 6/6 通过；`mentor.spec.ts` 12/12、`learning-mainline.spec.ts` 2/2、`immersive-reading.spec.ts` 9/9 通过；阅读套件 `--repeat-each=3` 27/27 通过。
- 四套件合并运行时阅读套件有一次位置恢复用例失败，单独重跑与 3 次重复均通过，未复现；不把该次失败记作通过。

## 浏览器验收复跑（2026-12-05）

- 按六项验收清单运行 `mentor-acceptance.spec.ts`：**6/6 通过**。
- 使用独立备用端口 `8021/5182` 与 Fake Runtime，避免改变现有真实模型服务 `8020/5180`。
- 验收覆盖新会话创建时机与项目身份、资源详情入口的已选资料范围、范围切换与重试快照、活动/引用折叠、历史切换与归档只读、390 px 阅读页和导师工作区布局。
- 测试结束后检查最近 10 分钟创建的验收项目、资料和会话：**0 条残留**；备用服务已关闭，原服务仍返回 HTTP 200。
- 为避免验收资料残留，`mentor-acceptance.spec.ts` 的清理登记补充了上传资源 ID；没有修改产品运行代码。
- 本次结果是浏览器自动化验收，不代表真实模型回答质量评估。
