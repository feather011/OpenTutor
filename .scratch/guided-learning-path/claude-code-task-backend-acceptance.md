# Claude Code 任务：Guided Learning Path 5.1 后端测试收口

## 目标

完成 `openspec/changes/guided-learning-path/tasks.md` **5.1**：对学习路径完整后端链路做一次覆盖审计，补齐真实缺口，并运行该功能的聚焦回归套件。重点确认草稿生成/校验、安全取回、权限隔离、一次性原子应用、幂等并发、来源竞争和迁移保护共同成立。

这是一项测试收口任务，不是重写领域服务。很多覆盖已分散在多个测试文件中，先盘点再决定是否要新增测试，不能为了“新增数量”重复已有断言。

## 已有测试入口（执行前重新核对）

- `backend/tests/test_learning_path_drafts.py`
- `backend/tests/test_learning_path_generation.py`
- `backend/tests/test_safe_public_fetch.py`
- `backend/tests/test_transactional_create_primitives.py`
- `backend/tests/test_learning_path_apply.py`
- `backend/tests/test_learning_path_apply_api.py`
- `backend/tests/test_learning_path_source_race.py`
- `backend/tests/test_migrations.py` 中学习路径迁移用例

3.3/3.4 的状态、API、锁序、来源最终复核和双连接测试已有近期实现；先读其现有断言与验证日志，避免重复制造同名用例或覆盖其夹具。

## 覆盖矩阵

逐项确认已有断言是否真实覆盖以下行为；仅在缺失、断言不够强或测试没进入真实 API/service 路径时补测：

1. **生成与确定性校验**：模型输出格式错误、题步数量/日期/先修/来源无效、引用不是服务端证据时拒绝；生成失败不写正式资源、知识点、任务、计划或评估。
2. **草稿/候选权限**：跨账号和跨项目 404；普通 JSON 不泄露候选 bytes；未经验证的外链不能作为生成/应用证据；乐观版本冲突不覆盖新数据。
3. **安全取回**：本机/私网/重定向/DNS 重绑定/大小/总超时/格式边界有稳定拒绝断言；合法 PDF/TXT/Markdown 候选能保存为草稿候选但不创建正式资源。
4. **原子应用**：候选导入、章节、节点与两类关系、任务、可选计划、活动和 artifact 同事务；中途失败回滚所有正式行；未安排任务没有计划行。
5. **幂等及失败恢复**：同版本重放返回同一完整结果；过期版本、stale 步骤、已应用其他版本按稳定错误码拒绝；故障后草稿仍可按原版本重试。
6. **并发和来源竞争**：两个独立连接并发只写一份；项目删除、资源解除关联、候选删除与 apply 的两种先后顺序符合 3.4 锁序；等待有超时，不无限挂起。
7. **迁移**：从当前基线升级到实际 head；应用结果/artifact/候选/草稿存在时，相关降级保护拒绝且不丢数据；无数据的可逆迁移正确往返。

## 执行要求

1. 输出一张简短覆盖表：行为、已有测试文件/测试名、是否缺口、采取动作。遇到只是测试名称不同但断言等价，记录等价依据，不重复增加测试。
2. 先运行新增/修改用例，再运行所有学习路径定向套件；建议入口：

   ```powershell
   cd backend
   uv run pytest tests/test_learning_path_drafts.py tests/test_learning_path_generation.py tests/test_safe_public_fetch.py tests/test_transactional_create_primitives.py tests/test_learning_path_apply.py tests/test_learning_path_apply_api.py tests/test_learning_path_source_race.py tests/test_migrations.py -q
   ```

3. 运行 `uv run mypy app`、`uv run ruff check`、`uv run ruff format --check`，以及 `openspec validate --all --strict`。
4. 若当前数据库测试套件默认只覆盖 SQLite，应明确标注方言；不能把 SQLite 两连接结果说成 PostgreSQL 已验证。若环境可用，可补真实 PG 定向验证，但不要为了本任务破坏/重置共享数据库。
5. 如果测试暴露真实产品缺陷，只做让当前验收安全成立的最小修复，并把修复与测试分别说明；不要通过弱化断言、跳过测试或更换错误码来“修绿”。

## OpenSpec 与工作区边界

- 仅当上面 5.1 的后端覆盖审计和聚焦套件实际通过后勾选 5.1；不勾选 5.3/5.4。
- 更新 `.scratch/guided-learning-path/verification-log.md`，记录覆盖表、实际命令/结果、数据库方言与未验证项。
- 保持当前大量混合未提交改动；不得 reset、checkout、清理或暂存无关文件。
- 不提交或 push。最终汇报真实测试数量、失败/跳过、覆盖缺口、HEAD/Git 状态；自动化检查不等同于最终整体验收。
