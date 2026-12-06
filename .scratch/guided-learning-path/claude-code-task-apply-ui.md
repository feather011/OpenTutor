# Claude Code 任务：Guided Learning Path 4.4 前端确认与应用状态

## 目标

完成 `openspec/changes/guided-learning-path/tasks.md` **4.4**：把已存在的版本绑定 apply API 接入项目学习路径页面，实现用户明确确认、提交中状态、错误后的安全重试，以及成功后可访问新建记录的入口。

后端 3.3/3.4 已实现 apply 与来源竞争保护。此任务只做前端/API 客户端和必要的只读响应契约，不改应用事务、锁序或数据库迁移；完整 Playwright 主线验收仍属于 5.3/5.4。

## 当前代码基础（开始前重新核对）

- 页面：`frontend/src/pages/projects/LearningPathSection.tsx`，已有草稿、来源选择、步骤编辑、重新生成确认。
- API 客户端与类型：`frontend/src/api/domain/guided-learning-path.api.ts`、`frontend/src/domain/guided-learning-path.ts`。
- hooks：`frontend/src/hooks/use-guided-learning-path.ts`。
- apply API：`POST /api/learning-path/drafts/{draftId}/apply`，请求 `{version}`；成功返回 `draftId/version/chapterId/resourceIds/nodeIds/taskIds/planEntryIds/artifactIds`。
- Draft 已有 `status: draft | applying | applied`、`appliedVersion`、`appliedAt`；GET 草稿目前可能未返回稳定应用结果，需对照实际 schema/响应确认。
- 使用现有 `ConfirmDialog`、项目内资源/知识/任务/计划路由与 query invalidation 约定，不另造导航体系。

## 交互要求

1. **确认前预览**：明确显示将导入的资料数量、将创建的章节/知识点/任务、实际安排日期数量；注明没有填写日期的任务不会进入日历；说明应用后会创建正式项目记录，不能通过撤销草稿删除它们。
2. **显式确认**：用户点击“确认应用”后再显示确认对话框；对话框展示当前草稿目标/项目和 reviewed version。确认时发送该版本号，不从界面临时状态重建或修改 payload。
3. **提交状态**：确认后按钮防重复提交；显示清晰的“正在应用”状态，页面离开/刷新后可根据服务端 draft 状态恢复显示。不要伪造百分比进度，后端是单事务接口，没有阶段进度事件。
4. **错误与重试**：
   - 网络错误或 5xx：保留草稿与页面内容，给出“重试应用”入口，重试同一 draft/version，利用后端幂等语义。
   - `learning_path_draft_conflict`：提示草稿已变化并刷新服务端草稿，不自动替用户确认新版本。
   - `learning_path_steps_stale`：提示需重新生成/审核步骤。
   - 来源失效/项目已删除：说明具体需要重新选择或返回项目，不循环自动重试。
   - apply 成功但后续刷新失败：保留成功响应并显示成功状态，不能再次创建新路径；后续读取同一版本应可恢复结果。
5. **成功状态**：显示“已应用”与服务端确认的结果；提供到项目资料、知识结构、任务、计划安排的真实链接（有对应记录才显示）；刷新后仍能看到状态与入口。
6. **只读状态**：`applying`/`applied` 时禁用目标、来源、候选上传/删除、重新生成、步骤编辑和再次应用；`draft` 且无 stale 状态才允许确认。服务端仍是最终权限边界。

## 应用结果的持久读取

先核对 3.3 的 API：如果成功 POST 返回完整 ID，但刷新后的 GET draft 不含这些 ID，不要只把结果留在 React state。为实现“刷新后仍可进入生成记录”，选择最小契约之一：

- 在账号/项目权限校验后的 draft response 中返回解析过的 `appliedResult`；或
- 增加仅返回该草稿应用结果的只读 API。

复用迁移 `0033` 已保存的 `applied_result`，不要新增 schema/migration，也不要暴露其他用户数据。同步更新前端运行时解析与类型。若当前 GET 已经返回完整稳定结果，则不改后端。

## 测试要求

在 `LearningPathSection.test.tsx` 或相邻测试覆盖：

- 确认对话框出现前没有 apply 请求；取消确认不提交。
- 确认发送当前 draft version，成功后显示已应用状态与正确结果链接。
- 请求期间按钮禁用且重复点击不会发出第二个请求。
- 503/网络失败保留草稿并可重试；重试仍用相同版本，成功后只显示一份结果。
- 版本冲突、步骤 stale、来源失效显示对应信息，不自动套用新版本。
- `applying`/`applied` 时编辑与候选操作不可用。
- 刷新/重新加载草稿后，若后端已应用，仍显示状态与结果入口。
- 既有草稿创建、候选、步骤编辑、重新生成确认测试保持通过。

按项目习惯运行受影响 Vitest、`npm run typecheck`、`npm run lint` 和 build；实际记录命令与结果。不要为追求通过删减既有断言。

## OpenSpec 与边界

- 仅在 4.4 交互和指定自动化验证完成后勾选 4.4；不要勾选 5.1、5.3 或 5.4。
- 更新 `.scratch/guided-learning-path/verification-log.md`，记录交互、错误映射、刷新恢复契约、测试结果和未验证项。
- 不改 3.3/3.4 后端锁/事务逻辑；发现真实后端缺陷时先记录最小复现与建议，避免把 UI 切片扩大成重写。
- 保持混合工作区，不 reset/checkout/清理、不暂存无关改动；不提交或 push。
- 汇报具体文件、实际测试、HEAD/Git 状态，以及尚待 5.1、5.3、5.4 的事项；自动化测试不等于人工验收。
