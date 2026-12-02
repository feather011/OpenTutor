# Proposal: 导师凭据支持多行与 active 切换

## Why

MVP 只允许一个账号保存一条 Provider 凭据。实际使用中用户会同时持有多个供应商或多个账号
（工作/个人），当前实现要么反复覆盖、要么无法保留备用，设置页也没有「当前使用哪条」的概念。
同时，原有表结构在 0013 中写死了 `uq_mentor_credentials_user`，限制了后续扩展。

## What Changes

- `mentor_credentials` 去掉单账号唯一约束，新增 `name` 与 `is_active`。
- 一个账号可保存最多 5 条凭据；任意时刻至多一条 `is_active`，运行只使用 active。
- 新增列表、创建、更新、激活、按 id 删除的 API；移除原 `PUT /credentials`。
- 设置页改为「凭据列表 + 添加/编辑表单」：显示 active 标记，可切换使用、编辑与删除。
- 迁移 `0014_multi_credentials`：既有行回填 `name = provider`、`is_active = 1`；
  降级时每个账号只保留 active/最新的一行。

## Impact

- 受影响能力：mentor 凭据管理、导师运行取凭据、设置页。
- 数据迁移：`mentor_credentials` 重建；加密信封格式不变（AAD 已绑定 credential id）。
- 不改变：Provider/模型目录契约、SSE、会话与消息、项目隔离。
