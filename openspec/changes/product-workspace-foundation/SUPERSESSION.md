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
