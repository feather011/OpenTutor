# Design

## Context

导师会话表是项目删除后仍可读的历史快照。当前永久删除服务会在同一事务中删除 `mentor_messages` 和 `mentor_sessions`；消息中包含回答、失败状态、工具记录、引用、检索覆盖和上下文资料 ID。`mentor_exercise_drafts.session_id` 没有外键，因此删除会话时需要显式清理。会话确认后创建的评估则有独立的作答与学习证据，不应被聊天清理隐式删除。

## Decisions

### D1. 归档是可恢复状态，不是删除

- `mentor_sessions.archived_at` 为 nullable timestamp；`NULL` 表示活跃，非空表示已归档。
- 归档/恢复只改变该字段，不改消息、项目快照、更新时间、引用或评估。
- 既有数据迁移后全部为活跃状态；不根据年龄、项目是否删除或消息数自动归档。
- 对正在运行的会话，归档请求返回 `409 mentor_run_conflict`，避免隐藏仍在产出的对话；运行完成后用户可重试归档。
- 已归档会话只读：可以查看消息和引用，禁止发送、重试、停止、切换本轮资料、生成导师练习；恢复后恢复正常操作。

### D2. 入口与列表

- `/mentor/history` 保持活跃历史列表；每项提供「归档」与「永久删除」。
- 设置新增「已归档会话」入口，列出当前账号归档会话，可打开只读查看、恢复或永久删除；支持项目筛选，也能显示项目已删除的快照。
- 最近会话下拉、导师工作区的会话选择与项目概览只返回活跃会话。
- 会话列表 API 增加 `status=active|archived`（默认 `active`），保证旧客户端仍只看到活跃项；`projectId` 与分页规则在两个状态下相同。
- 打开已归档会话不会自动恢复；页面显示「已归档」状态与明确的「恢复会话」按钮。

### D3. 永久删除清理边界

删除保留现有 `DELETE /api/mentor/sessions/{id}` 作为永久删除操作，按调用方所有权和活动运行保护执行；在一个事务里显式删除：

1. 与该会话关联的所有导师练习草稿（`origin='mentor'`、`session_id` 匹配），包括未确认草稿、确认状态和请求幂等记录；
2. 该会话全部消息，涵盖用户/助手内容、失败/中断正文、引用、工具调用、检索覆盖和上下文来源 ID；
3. 会话行本身。

事务提交成功后，列表、消息、最近会话和会话详情均不可再读取；失败时全部回滚。删除不存在或不属于调用账号的会话统一返回 `404`。正在运行时继续返回 `409`，不部分清理。

已确认草稿创建的 assessment、assessment questions、attempts 和 learning evidence 是独立学习记录，永久删除会话时保留；草稿行删除后，不再保留指向会话的记录。其题目来源快照按 assessment 既有规则保留，不影响答题/结果页。

### D4. 确认与误操作保护

- 「归档」为即时可逆操作，成功后从当前活跃列表移除，并提示可在设置的已归档列表恢复。
- 「永久删除」使用二次确认对话框，清楚说明会话消息、引用与该会话的导师练习记录都将永久移除，无法恢复；独立评估及作答会保留。确认按钮使用「永久删除」。
- 归档列表的永久删除也使用相同确认；恢复操作不弹破坏性确认。
- 不提供批量永久删除，避免误选造成大范围数据丢失。

### D5. 并发与一致性

- 归档、恢复和删除均校验账号归属。
- 归档/恢复采用带当前状态条件的更新；重复归档或恢复视为幂等成功。
- 删除复用现有运行锁/删除 guard，先确认为没有活动运行，再清理依赖记录；若项目删除并发，操作不得留下草稿或消息孤儿。
- SQLite 不依赖 `PRAGMA foreign_keys` 做清理；依赖删除在事务中显式执行。

## Data/API Shape

Session response adds `archivedAt: string | null`. Session list query adds `status`, defaulting to `active`.

New endpoints:

- `POST /api/mentor/sessions/{id}/archive` → 归档；重复调用幂等。
- `POST /api/mentor/sessions/{id}/restore` → 恢复；重复调用幂等。
- Existing `DELETE /api/mentor/sessions/{id}` remains permanent deletion.

All new endpoints are owner-scoped and return `404` for another account's session.

## Migration

Add nullable `archived_at` and an index supporting owner/status/update-time listing. No backfill is needed: `NULL` means active. Choose the migration revision at implementation time from the actual Alembic head; update Lab migration handoff documents in the same implementation increment.

## Risks

- Permanent deletion is destructive; explicit confirmation and transactional cleanup are required.
- A forgotten session-owned table could leave residual data. The implementation inventory and tests must cover all session-keyed records, including tables without foreign keys.
- Preserving confirmed assessments is intentional: deleting chat history must not silently erase submitted work or learning evidence.
