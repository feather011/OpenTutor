# Lab 能力交接：learning-lab → interactive-exploration-lab

日期：2026-11-25
状态：`interactive-exploration-lab` 是 Lab 能力的唯一权威规格；本变更不再定义或实施 Lab 行为。

## 移交内容

- 原 `specs/learning-lab/spec.md`（实验列表、实验详情、交互容器、未实现类型说明）已从本变更移除。
- 原任务 8.1–8.3（实验列表、实验详情/交互容器、未实现活动类型）一并移除；本目录 `tasks.md`
  只保留“已移交、不在本变更实施”的说明。
- `/lab` 导航入口与当前占位路由保留，作为工作区外壳的一部分；页面行为、路由参数和实验空间
  语义改由 `openspec/changes/interactive-exploration-lab/` 定义。

## 保留内容

本变更继续拥有并负责：

- 全局导航结构、路由表、面包屑与页面外壳（`workspace-navigation`）；
- 工作台、项目、资源、知识、AI 导师工作区、设置与 Mock/API 接缝；
- `/lab` 仅作为导航入口存在，不定义实验列表、实验详情或实验 Runtime。

不得在本变更中重新定义或实现 `/lab`、探索空间、实验 Runtime、Lab AI 或探索证据。

## 单一权威与主规格

- 不创建 `learning-lab` 主规格；`openspec/specs/` 中不得出现 `learning-lab` 能力定义，Lab 定义
  只来自 `interactive-exploration-lab` 归档后的主规格。
- `interactive-exploration-lab` 归档时创建/更新它的能力主规格；在此之前只存在变更内 delta。
- 禁止两个变更同时定义 `/lab` 行为。

## 归档顺序

1. `mentor-credentials-multi`：多凭据基线；人工验收后归档，使 `mentor-credentials` 主规格反映现状。
2. `product-workspace-foundation`：完成其余未完成产品任务后可归档；它不再含 Lab 能力，因此不依赖
   `interactive-exploration-lab`，但归档前必须确认本交接文件与移除结果仍在。
3. `interactive-exploration-lab`：实现并通过人工验收后归档；凭据平台化是既有
   `mentor-credentials` 能力的内部重构，不新增凭据主规格。

不归档其他未完成变更；不移除它们无关的能力；不恢复此处删除的占位规格。

---

# 任务状态移交：2026-12-03

产品已从 Mock 外壳演进为真实后端 + 认证 + 导师会话。本变更第 5、7、9 组的能力由后续变更
交付，部分任务的具体实现约束已不再适用。`tasks.md` 保留逐条状态，此处汇总移交关系。

| tasks.md 范围 | 状态 | 交付方 / 说明 |
| --- | --- | --- |
| 5.1 | 已交付 | `study-plan`（主规格已归档） |
| 5.2 / 5.3 | 已交付 | `task-domain` |
| 6.5 / 6.6 | 已交付 | `import-resource-files`（PDF / UTF-8 TXT / Markdown） |
| 6.7 | 未实现，移交 | 当前检索是有界词法检索，不建索引、不使用 embedding；语义检索另行提案 |
| 7.1–7.6 | 已交付，具体实现不同 | `mentor-chat-experience` / `mentor-session`；消息区使用 `MentorMessageItem`，未使用 `MessageScroller` |
| 9.1 | 未实现，移交 | 设置页只展示显示名、时区与每日目标，没有编辑/保存接口 |
| 9.2 | 已交付 | 外观设置，localStorage 持久化 |
| 10.1 / 10.4 / 10.5 | 已执行 | 2026-12-03 复核，结果见 `.scratch/product-workspace-foundation/verification-log.md` |
| 10.2 / 10.3 / 10.6 | 未在本变更复跑 | 对应验收由当前 E2E 套件与浏览器验收承担 |

## 归档理由

本变更不再拥有 Lab、语义检索或学习者资料编辑。剩余未勾选项都已有明确的移交记录或
后续验收路径，不存在「声称完成但未实现」的条目，因此可以归档。归档后它继续作为
Mock → 真实后端过渡期的历史规格保留。
