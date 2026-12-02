# Tasks

## 1. 数据与迁移

- [x] 1.1 `mentor_credentials` 去掉单账号唯一约束，新增 `name` / `is_active` 与查询索引
- [x] 1.2 迁移 `0014_multi_credentials`：重建表、回填 `name=provider`、`is_active=1`
- [x] 1.3 降级保留每账号 active/最新一行并恢复唯一约束
- [x] 1.4 迁移测试：列/索引存在、同账号多行可写入、降级去重

## 2. 服务与 API

- [x] 2.1 `MentorCredentialService` 支持 list/create/update/delete/activate；首次创建为 active
- [x] 2.2 激活与删除在单事务内维护“至多一个 active”，删除 active 自动回退
- [x] 2.3 `load` 只读 active；无 active 返回 `mentor_credential_required`
- [x] 2.4 账号上限 5 条；凭据 id 跨账号一律 404
- [x] 2.5 `GET/POST/PATCH/DELETE/activate` 路由与响应模型；移除 `PUT /credentials`
- [x] 2.6 测试：多凭据激活/回退、更新轮换、跨账号 404、无凭据发送 409

## 3. 前端

- [x] 3.1 凭据列表（名称、Provider 标题、模型、active 标记）与使用/编辑/删除
- [x] 3.2 添加/编辑表单复用模型目录、默认 Base URL 与测试连接；编辑需重新输入密钥
- [x] 3.3 hooks 与 workspace “是否已配置”改为列表派生
- [x] 3.4 组件测试与 API 客户端测试

## 4. 验证

- [x] 4.1 后端全量 `pytest`（457 passed）与 ruff/mypy
- [x] 4.2 前端全量 `vitest`（589 passed）
- [x] 4.3 E2E mentor 2 passed / `--repeat-each=3` 6 passed；清理按凭据 id
- [x] 4.4 真实 Provider 验证：两条凭据、切换 active、删除回退、真实运行、删除后 409
- [x] 4.5 OpenSpec `validate --strict` 通过
