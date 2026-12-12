# OpenTutor 进度

更新：2026-12-11。本文件只记录当前真实状态，不写计划。实现、验证、验收是三个不同状态，不得混写。

## 最近体验与验收

- 2026-12-10 隔离体验环境使用 MiniMax-M2.7 完成六项核心流程的小样本验收；具体操作、调用范围与限制见 `.scratch/interactive-learning-book/experience-acceptance-2026-12-10.md`。这不是 PostgreSQL 全量、多进程或长期模型质量验证。
- 2026-12-11 用户在实际体验中提出导师模拟回答、资料范围、文件渲染和外链问题；后续修复覆盖导师演示回答禁用、常见 Markdown 渲染、PDF 原件预览与外链规范化。学习书章节及待审预览的 Markdown 渲染另行修复，组件测试 15 项与隔离 Playwright 闭环 1 项通过。
- 2026-12-11 资料阅读页改为文档级 Markdown 显示：服务端仍按空行与 2000 字符切分并保留段落 ID 与原文；前端只把跨空段围栏代码块、loose list 和硬切续段组合显示，引用、选段映射与位置恢复仍按原 ID。相对链接保留文字、不拼接本站；超过 5000 段提示只显示部分原文。组件 10 项、前端全量 1093 项、隔离 Playwright 12 项（桌面与 390px）与后端资源定向 38 项通过；记录见 `.scratch/immersive-reading-first-batch/markdown-document-rendering-2026-12-11.md`。
- 2026-12-11 同日回修引用边界：分组单元的 Enter 优先使用当前选区映射到单个原段落，无选区时明确提示、不再绑定首段；文本接口新增段落 `continues` 标记（默认 false，`pN` 不变）替代按长度推断硬切，文本/PDF/网页快照同步。后端定向 42 项、前端全量 1097 项、隔离 Playwright 阅读 15 项、网页快照 3 项与资源 5 项通过；细节见同一记录第 6 节。
- 2026-12-12 选区归属改为 DOM 位置判定，不再按选中文字匹配：代码块按 Range 字符偏移、列表按 `li` 索引、硬切散文要求渲染文字与原文完全一致；无法唯一确定时拒绝并清空旧焦点。前端全量 1105 项与隔离 Playwright 阅读 17 项通过；细节见同一记录第 7 节。
- 2026-12-12 列表归属改为结构证明：要求唯一顶层列表、直接 `li` 与段落一一对应、每段仅一个列表项；单段多列表项、混合列表类型与嵌套列表明确拒绝。前端全量 1109 项与隔离 Playwright 阅读 18 项通过；细节见同一记录第 8 节。
- 2026-12-12 首版验收复测：真实公网网页导入仍因本机 fake-IP DNS 被安全策略拒绝（未放宽校验）；学习书第 2 章首次生成成功（32.3 秒，17 条引用，刷新/重启保留），学习路径在复测项目首次生成成功（9.5 秒，9 步并应用）。本轮 2 次模型调用均成功，无代码修改；详见验收报告第 9 节。
- 2026-12-12 首版最终验收（隔离 SQLite/独立端口，真实 MiniMax-M2.7）完成：自编 Markdown 与公开教材 PDF 项目走通阅读/选段引用、导师、学习书、评估/题库/复习、学习路径/任务/建议、资料移出失效与重启恢复；网页快照因本机 fake-IP DNS 被安全策略拒绝，未放宽校验。真实模型偶发无效 JSON 2 次（章节）与 1 次（路径），界面可重试后成功；调用费用未知。报告见 `.scratch/final-acceptance-2026-12-12/report.md`，用户人工验收待定。
- 用户随后确认“其他的部分验收通过”，并同意继续后续阶段；该表述不自动证明学习书渲染修复已获用户单独复验，也不扩大到未验证的环境。

## 检查基线

| 范围 | 命令 | 结果（2026-12-08） |
| --- | --- | --- |
| 后端静态检查 | `ruff check .` / `ruff format --check .` / `mypy app tests` | 通过（247 files formatted；206 source files） |
| 后端测试 | `uv run pytest tests` | 1005 collected，974 passed，31 skipped（SQLite；3 项既有条件跳过 + 28 项 PostgreSQL 定向在无 `OT_TEST_POSTGRES_URL` 时跳过） |
| 前端静态检查 | `npm run lint` / `npm run typecheck` | 通过 |
| 前端构建 | `npm run build` | 通过 |
| 前端测试 | `node scripts/run-tests.mjs run --maxWorkers=2` | 67 files / 1068 tests passed |
| 规格 | `openspec validate --all --strict` | 41 passed（39 个主规格 + 2 个已取消的 Lab 变更） |
| E2E | Playwright：网页快照 3 项（repeat 6）、导师/建议 19 项、既有沉浸阅读 9 项、学习书 1 项 | 2026-12-10 学习书闭环 **1 passed**（隔离 SQLite/Fake Runtime：资料→大纲→章节→预览→练习→实际作答→刷新恢复→390px）；2026-12-09 导师教学方式、导师、建议与学习主线 **20 passed**；更早结果见历史记录 |
| PostgreSQL | 真实 PG：执行视图并发读取、apply、来源竞争定向套件（2026-12-06）；网页导入重复确认、项目删除重放与 quota 跨 TTL 定向（2026-12-08） | 2026-12-06 套件 23 passed、1 skipped（本轮未重跑）；2026-12-08 网页导入定向 2 passed（PostgreSQL 18，独立库，`pg_blocking_pids` 证实等待）；不是 PG 全量 |

> 2026-12-09 基线为后端 914 passed（3 skipped）、前端 1050、OpenSpec 40、导师/建议/教学方式/主线 E2E 20 passed。
> 2026-12-08 基线为后端 900 passed（3 skipped）、前端 1040、OpenSpec 39、网页快照 E2E 3/3（本轮复跑）。
> 2026-12-07 基线为后端 897、前端 1036、OpenSpec 40、网页快照 E2E 6/6。
> 2026-12-06 基线为后端 823（1 skipped）、前端 1023、OpenSpec 38；2026-12-03 基线为后端 751、前端 987、OpenSpec 31。两版保留作历史记录。

## 能力状态

| 能力 | 主规格 | 实现 | 验证 | 归档 |
| --- | --- | --- | --- | --- |
| 认证、会话与身份边界 | `authentication`、`backend-service-baseline` | 已实现 | 单测 + 集成 | 已归档 |
| 学习项目与数据接缝 | `learning-projects`、`learning-project-api`、`product-data-foundation` | 已实现 | 单测 + 集成 | 已归档 |
| 学习资源管理 | `resource-management`、`resource-file-import` | 已实现 | 单测 + 集成 | 已归档 |
| 沉浸式阅读 | `resource-reading` | 已实现 | 单测 + E2E（既有） | 已归档 |
| 知识结构 | `knowledge-structure`、`knowledge-resources` | 已实现 | 单测 + 集成 | 已归档 |
| 学习任务 | `task-management` | 已实现 | 单测 + 集成 | 已归档 |
| 评估与学习证据 | `assessment-evidence` | 已实现 | 单测 + 集成 | 已归档 |
| 学习活动 | `activity-feed` | 已实现 | 单测 + 集成 | 已归档 |
| 学习计划 | `study-plan` | 已实现 | 单测 + 集成 | 已归档 |
| 题库、练习与复习 | `question-bank` | 已实现 | 单测 + 集成 | 已归档 |
| 导师对话与工具 | `mentor-chat-experience`、`mentor-credentials`、`mentor-workspace` | 已实现 | 单测 + 集成 | 已归档 |
| 导师资源问答与练习 | `mentor-resource-learning`、`mentor-project-resource-search` | 已实现 | 单测 + 集成 | 已归档 |
| 工作区外壳与导航 | `frontend-foundation`、`frontend-shell`、`workspace-navigation`、`workspace-settings`、`learning-overview` | 已实现 | 单测 + 构建 | 已归档 |
| 导师会话（历史、项目关联） | `mentor-session` | 已实现 | 自动化 + 人工走查记录 | 已于 2026-12-03 归档 |
| 导师会话归档与永久删除 | `mentor-session-archive-delete` | 已实现 | 自动化 + 人工验收记录 | 已于 2026-12-03 依赖归档后归档 |
| 学习主线精简 | `streamline-learning-experience` | 已实现 | 主线 E2E + 7.5 定向测试 | 已于 2026-12-03 用户验收并归档 |
| 导师辅助学习路径（首版） | `guided-learning-path` | 已实现草稿生成、审核、原子应用、执行视图、节点级证据与建议 | 后端全量 + Playwright 自动化验收 + 真实 PostgreSQL 定向 | 主规格与执行增量均于 2026-12-06 归档 |
| 导师下一步建议 | `mentor-study-guidance` | 已实现六类只读候选、服务端建议块、纯/复合问题分流、三范围统一候选、IANA 时区日期 | 后端全量 + 前端全量 + Playwright 隔离验收 | 已于 2026-12-07 归档 |
| 导师教学方式 | `mentor-teaching-approaches` | 已实现 auto / 直接解释 / 先给提示 / 引导思考、每轮记录、重试沿用、工作区与阅读面板控件、请求标签与练习入口说明 | 后端定向 + 前端全量 + Playwright 定向 + DeepSeek 真实模型 12 会话独立对照（15 次调用，观测支出 0.04 CNY） | 已于 2026-12-09 归档 |
| 网页快照导入与阅读 | `web-resource-import`、`resource-reading`、`mentor-project-resource-search` | 已实现预览/确认快照、容量/TTL、阅读与检索接入、引用核验、网页导入界面 | 后端全量 + 前端全量 + Playwright 桌面/390px | 已于 2026-12-08 归档 |
| 互动学习书首版 | `learning-book` | 已实现资料选择/来源快照、大纲生成与结构编辑、章节生成/预览/确认/编辑、引用过滤与页面内重新核验、章内滚动恢复、书练习、删除边界与项目页入口 | 后端全量 + 真实 PG 定向（28 passed，含两连接并发确认与删除锁序）+ Playwright 闭环（编辑/滚动/引用核对与变化/实际作答/390px） | 已于 2026-12-10 归档 |
| 交互探索实验室 | 历史设计（已取消） | 未形成完整产品功能 | v1 Runtime 基础保留 | 2026-12-03 取消；不再实施 |
| Lab 交互与可视化 | 历史设计（已取消） | v2 运行时未实现 | 契约与验证入口保留 | 2026-12-03 取消；不再实施 |

## 已知缺口

- **语义检索未实现**：`backend/app/domain/resource_search.py` 是有界词法检索，不建索引、不使用 embedding。
- **学习者资料编辑未实现**：设置页只展示显示名、时区与每日目标，没有更新接口与表单。
- **PostgreSQL 只做定向验证**：学习路径执行读取（三种读写交错、只读隔离）、apply 与来源竞争在真实一次性 PostgreSQL 实例上通过 23 项、跳过 1 项（2026-12-06）；网页导入的重复确认、项目删除重放与 quota 跨 TTL 另有 2 项定向通过（2026-12-08，PostgreSQL 18，独立库）。全量后端仍只在 SQLite 运行，不得把定向结果说成 PostgreSQL 全量兼容。
- **真实 Provider 未全面联调**：学习路径生成与部分导师流程默认使用 Fake Runtime；真实模型输出质量、真实搜索站点内容与 Provider 行为仍未全面验证。教学方式已在 DeepSeek `deepseek-flash` 上完成 12 个独立会话对照（15 次调用，观测支出 0.04 CNY），12 条均判定符合，但仍是单一模型小样本，不构成准确率或稳定性结论（见 `.scratch/mentor-teaching-approaches/real-run-2026-12-09.md`）。
- **网页快照只做受控传输验收**：端到端测试用测试连接工厂返回固定 HTML；本机 DNS 把公网域名解析到非公网 fake-IP，真实公网抓取、真实站点提取质量和公网页面变化未验证。
- **网页快照的 PostgreSQL 行锁只做定向验证**：容量与确认在 SQLite 上覆盖并发；PostgreSQL 18 上另有重复确认/项目删除重放与 quota 跨 TTL 两项定向通过（`pg_blocking_pids` 证实等待），但未覆盖全部竞争组合，也不是 PG 全量；网页快照不支持快速练习。
- **E2E 为定向组合**：本轮 Playwright 运行导师既有回归 15 项与下一步建议 8 项（repeat 2），未运行仓库内全部 E2E 文件；学习路径/项目/资源/知识/任务/计划与执行视图的上一轮结果仍见 2026-12-06 记录。
- **自动化视觉检查的边界**：确认框、提交中、失败重试、已应用与 390px 布局由 Playwright 截图检查，不等同于人工审美走查。
- **学习路径执行首版已交付，但“掌握路径”阶段未完成**：执行视图已展示任务状态、节点级评估证据、练习记录与可解释建议；导师也已能基于任务、复习、评估证据与路径映射给出只读候选建议。自动生成评估/练习、跨路径汇总与自动调整计划仍未实现；建议不会自动改任务、计划或复习日期。题库题目暂无独立删除/移出项目 API。
- **导师正文与建议块的冲突只能约束、不能绝对保证**：建议块由服务端确定性生成并持久化，模型正文通过提示词要求“只解释、不枚举或重排”；脚本化冲突测试证明块不受正文影响，但真实模型仍可能写出与块不一致的表述。未使用真实 Provider 验证表述质量。
- **建议日期依赖客户端时区**：前端发送可选 IANA `clientTimezone`，服务端按收到请求时间计算本地日期；缺失时回退服务器日期并在块中标记 `dateBasis`。跨午夜行为由单元/集成测试覆盖，未在真实跨午夜时钟下等待验证。
- **学习书首版已归档，但验证边界保留**：实现、SQLite 全量、真实 PG 定向与 Playwright 闭环已通过；MiniMax 已完成一次资料、大纲、章节、引用和练习小样本体验，长期章节质量、长度稳定性和引用选择仍未充分验证。PG 仍非全量，多进程部署、跨设备阅读位置与长章节性能未测；位置只保证同浏览器 localStorage。
- **交互实验室已取消**：现存 DSL、Runtime、合同与 OpenSpec 文件只作为历史材料，不计入已交付产品，也不继续安排实现。

## 归档记录

- 2026-12-03：归档 16 个变更（`openspec/changes/archive/2026-12-03-*`），
  主规格从 3 个增至 26 个。
- 2026-12-03：收口并归档 `mentor-session`、`mentor-session-archive-delete` 与
  `streamline-learning-experience`；学习主线 7.5 定向测试 49/49，8.7 用户验收通过。
- 上述归档同步新增/更新导师会话、日期、首页、导航、阅读、练习与复习主规格；本轮
  `openspec validate --all --strict` 为 36/36。
- 归档顺序：独立变更 → `product-workspace-foundation` → `backend-foundation` →
  `authentication-foundation`。
- 2026-12-06：归档 `guided-learning-path` 至
  `openspec/changes/archive/2026-12-06-guided-learning-path`，新增主规格
  `openspec/specs/guided-learning-path/spec.md`（6 条要求）；主规格共 35 个。
  归档后 `openspec validate --all --strict` 为 38/38。验证证据见
  `.scratch/guided-learning-path/verification-log.md` 的 5.1–5.4 节。
- 2026-12-06：归档 `learning-path-execution-evidence` 至
  `openspec/changes/archive/2026-12-06-learning-path-execution-evidence`。
  `guided-learning-path` 主规格增加执行视图、任务与证据分离、节点级证据、
  失效记录、练习关联、读取一致性和可解释建议共 7 条要求（现 13 条）。
  归档后 `openspec validate --all --strict` 为 38/38；验证证据见
  `.scratch/learning-path-execution-evidence/verification-log.md`。
- 2026-12-07：归档 `mentor-next-step-suggestions` 至
  `openspec/changes/archive/2026-12-07-mentor-next-step-suggestions`，新增主规格
  `openspec/specs/mentor-study-guidance/spec.md`（10 条要求）；主规格共 36 个。
  归档后 `openspec validate --all --strict` 为 39/39。验证证据见
  `.scratch/mentor-next-step-suggestions/verification-log.md`。

- 2026-12-08：归档 `web-immersive-reading` 至
  `openspec/changes/archive/2026-12-08-web-immersive-reading`，新增主规格
  `openspec/specs/web-resource-import/spec.md`（15 条要求），并更新
  `resource-reading`（+2）与 `mentor-project-resource-search`（+1、~1）。
  主规格共 37 个，归档后 `openspec validate --all --strict` 为 40/40。
  验证证据见 `.scratch/web-immersive-reading/verification-log.md`。

- 2026-12-08：归档 `mentor-workspace-consolidation` 至
  `openspec/changes/archive/2026-12-08-mentor-workspace-consolidation`。归档前按
  `review-spec-merge.md` 修正与现有布局冲突的 delta：`mentor-workspace` 增加
  组合式工具活动/引用披露与安全摘要要求，`learning-navigation` 允许紧凑 header
  显示项目/会话身份，`mentor-session` 明确原始工具输入/结果不得原样展示。
  主规格同步更新 `mentor-workspace`（+2、~1、-1）、`learning-navigation`（~2）、
  `mentor-session`（~2）、`mentor-answer-scope`（+2）。主规格仍为 37 个；
  归档后 `openspec validate --all --strict` 为 39/39（37 个主规格 + 2 个已取消的
  Lab 变更）。验证证据见 `.scratch/v2-baseline-closeout/verification-log.md`。

- 2026-12-09：归档 `mentor-teaching-approaches` 至
  `openspec/changes/archive/2026-12-09-mentor-teaching-approaches`，新增主规格
  `openspec/specs/mentor-teaching-approaches/spec.md`（10 条要求）；同步更新
  `mentor-workspace`（composer 增加教学方式，~1）、`reading-workspace`（阅读面板控件，+1）、
  `mentor-resource-learning`（工作区练习入口无资料说明，+1）。主规格共 38 个；
  归档后 `openspec validate --all --strict` 为 40/40（38 个主规格 + 2 个已取消的 Lab 变更）。
  验证证据见 `.scratch/mentor-teaching-approaches/verification-log.md` 与
  `real-run-2026-12-09.md`。

- 2026-12-10：归档 `interactive-learning-book-v1` 至
  `openspec/changes/archive/2026-12-10-interactive-learning-book-v1`，新增主规格
  `openspec/specs/learning-book/spec.md`（19 条要求、75 个场景）。主规格共 39 个；
  归档后 `openspec validate --all --strict` 为 41/41（39 个主规格 + 2 个已取消的 Lab 变更）。
  验证证据见 `.scratch/interactive-learning-book/verification-log.md`。
