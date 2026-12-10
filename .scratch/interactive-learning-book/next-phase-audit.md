# 互动学习书下一阶段审计与最小切片建议

日期：2026-12-10。范围：只做代码与文档审计、提出可评审方案；本轮不写产品代码、不调用付费模型、不修改用户数据。

## 1. 检查依据

- `docs/product/opentutor-v2-roadmap.md`：阶段 3 的目标是“指定章节、批量生成、局部协作，并逐步形成全局和项目内入口以及已有成果的统一发现”，同时明确不预建通用工作流或万能编辑器。
- `docs/PROGRESS.md`：学习书首版已归档，主规格 `learning-book` 19 条要求；保留真实 Provider、PostgreSQL 全量、多进程、跨设备位置等未验证边界。
- `.scratch/interactive-learning-book/verification-log.md`：SQLite 全量、PostgreSQL 定向 28、Playwright 闭环 1、前端 1068 的最近记录。
- 实际代码：
  - `frontend/src/pages/projects/LearningBookSection.tsx`
  - `frontend/src/components/project/project-tabs.ts`
  - `frontend/src/pages/projects/ProjectDetailPage.tsx`
  - `frontend/src/pages/projects/project-sections.tsx`
  - `backend/app/api/learning_books.py`
  - `backend/app/domain/learning_book_chapters.py`
  - `backend/app/domain/learning_book_practice.py`

本轮只读检查，未运行产品测试；学习书最近一次全量与浏览器结果见归档验证记录。文档修正后 `openspec validate --all --strict` 为 41/41。

## 2. 首版现状核对

### 2.1 章节生成、编辑与预览

- 章节按单章生成：`POST /api/learning-books/{id}/chapters/{chapterId}/generate`，每次生成先进入 pending preview，不直接改正文（`backend/app/api/learning_books.py:400`、`backend/app/domain/learning_book_chapters.py:220`）。
- 预览必须显式确认/放弃；确认带章节版本，版本变化 409；重复确认返回记录结果（`learning_book_chapters.py:503`）。
- 用户可直接编辑章节标题/正文，版本 CAS；含正文或待审预览的章节有删除保护（`learning_book_chapters.py:596`）。
- 当前 UI 在已确认书中可对任意章节点击“生成本章/重新生成”，并可编辑保存（`frontend/src/pages/projects/LearningBookSection.tsx:548`、`:558`）。因此“针对某一章重新生成”已经存在；不存在“按用户指令局部改写一段”的独立规则。

### 2.2 失败恢复与可观测

- 运行使用 claim token/lease/active 唯一列；失败、超时、旧 worker 均有 fencing 与稳定状态（`learning_book_chapters.py:220` 起）。
- 刷新可恢复 active run、pending preview 和章节内容；但失败 run 的持久原因不在阅读页持续展示，用户通常需要重新发起生成。失败历史/费用提示不是当前 UI 的一等状态。
- 没有成本/用量遥测；章节 `max_tokens=3000` 是配置，不是费用控制或长度保证。

### 2.3 入口与成果发现

- 学习书目前只有一个入口：项目详情页第七个页签“学习书”（`frontend/src/components/project/project-tabs.ts:14`、`frontend/src/pages/projects/ProjectDetailPage.tsx:227`）。
- 项目概览 `ProjectOverviewSection` 没有学习书状态、待审预览或“继续阅读”入口（`frontend/src/pages/projects/project-sections.tsx:133` 起）。
- 没有跨项目学习书列表；`GET /api/learning-books?projectId=` 仍要求项目 id。当前“单一入口”符合首版约束，但默认项目概览无法发现已有学习书。

## 3. 四项候选评估

| 候选 | 用户价值 | 现有能力复用 | 主要成本/风险 | 结论 |
| --- | --- | --- | --- | --- |
| 指定章节操作（含按指令改写） | 中：修正单章比重做整本更省时；但“重新生成某一章”已可用 | 可复用 run/preview/version/CAS；需要新增指令输入与提示规则 | 新提示规则、费用/质量不确定、可能诱导用户把模型改写当已核验事实 | 暂不作为第一切片；等真实使用显示整章重生成不够 |
| 批量生成 | 高（长书）；但当前每章逐个确认，成本与失败聚合未知 | 可复用单章 run/preview，但需要书级队列、进度、失败汇总、费用提示 | 真实 Provider 质量/费用/限流未验证；批量失败恢复与并发边界复杂 | 延后；批量前必须有独立真实 Provider 验证门 |
| 局部协作 | 低/未证实；没有共享、成员或邀请模型 | 目前只有单 owner 与版本 CAS，无法直接复用 | 身份/权限/数据隔离/并发编辑/审计都是新架构 | 暂不建设，等真实协作需求 |
| 成果发现 | 中高：用户回到项目概览时看不到已有书、待审预览或继续阅读入口 | 复用现有 `useLearningBook`/`GET learning-books` 与项目页签，只读 | 需避免重复入口、正确区分“无书/不可用/未接入后端” | **推荐作为最小下一切片** |

## 4. 建议的最小下一切片：项目概览“继续学习书”卡片

### 用户问题

用户完成一次学习书阅读后回到项目概览，默认页面没有学习书状态；必须记得并手动找到第七页签，才能继续阅读、处理待审预览或发现生成失败。

### 现有替代

- 项目页签“学习书”可用，但不在默认视图。
- 没有全局列表；首版不应为此新增第二个完整学习书页面。

### 建议范围

在 `ProjectOverviewSection` 增加一张只读卡片，链接到现有 `/projects/{projectId}/book`：

- 无书：说明学习书用途，提供“创建学习书”链接到现有页签；不在概览内嵌创建表单。
- 大纲草稿：显示“大纲待确认”、章节数、最后更新时间。
- 已确认：显示目标、章节数、已写章节数、待审预览数；提供“继续阅读”链接。
- 有 active run：显示“生成中”，不提供重复生成操作。
- 数据源不可用/未接入：显示不可用，不把失败当作“没有学习书”；保留来源提示。

不新增：
- 不新增全局学习书列表或侧边栏入口；
- 不新增批量按钮、指令输入、协作/分享；
- 不改变学习书 API、数据模型、锁序或生成状态机。

### 数据与并发影响

- 只读查询 `useLearningBook(project.id)`；复用现有用户维度查询键与数据源分派。
- 无写操作、无新迁移、无锁序变化；不触碰生成/预览/练习路径。
- 卡片只展示摘要，不读取章节正文，不触发模型。

### 失败恢复

- 查询失败时显示“学习书状态暂不可用”及重试/进入页签，不显示“还没有学习书”。
- 无书与 API/数据源不可用必须是两个状态。
- 不改变现有生成失败、pending preview、active run 的恢复语义。

### 可验证结果

1. 组件测试：无书、草稿、已确认且有待审预览、active run、查询失败五态；链接目标正确；不出现第二个学习书入口。
2. 项目概览现有测试回归；桌面与 390px 不横向溢出。
3. API 模式下未登录/功能关闭时显示不可用，不回退 Mock；Mock 模式可显示演示书摘要并明确演示来源。
4. 不运行模型、不产生费用。

### 非目标与后续门

- 本切片不解决章节按指令改写、批量生成或协作。
- 批量生成前必须单独完成真实 Provider 验证：至少覆盖章节质量、引用选择、长度稳定性、实际费用、限流/超时和失败恢复；未完成前不把批量生成列入实现范围。
- 全局成果发现只有在项目内入口被使用、且出现跨项目查找需求后再评估；不能以本切片自动推导全局入口。

## 5. 未验证边界（保持）

- 真实 Provider 的章节质量、长度稳定性、引用选择与费用/限流未验证。
- PostgreSQL 仅定向验证，不是全量兼容。
- 多进程部署、跨设备/跨浏览器阅读位置、长章节性能未验证。
- 本轮未运行产品测试；审计结论基于代码、已归档验证记录和 OpenSpec 主规格。

## 6. 本轮文档修正

- 归档任务第 1 节删除“本轮不勾选”和“页面/生成/练习未验证”的过期说明，改为归档时实际证据；2.3 更新为 `_complete_confirmation` 已复核 origin、书练习使用独立原子确认路径。
- 未补造新的评审或测试；历史验证边界保留。
- 修正提交：`f9cba5c docs(openspec): correct archived learning book review notes`。
