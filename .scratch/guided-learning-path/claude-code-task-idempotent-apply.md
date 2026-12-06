# Claude Code 任务：Guided Learning Path 3.3 版本绑定与幂等应用

## 目标

实现 `openspec/changes/guided-learning-path/tasks.md` 的 **3.3**：应用请求必须绑定用户正在确认的草稿版本；同一账号对同一草稿版本重复或并发提交，只创建一份学习记录，并返回完全相同的资源、章节、知识点、任务、计划安排和 artifact ID。请求版本已过期时不得应用较新内容。

另实现该任务列出的 stale-source revalidation：应用前确认草稿版本仍是预览的版本，步骤来源仍属于本草稿所选集合；已验证候选的状态、内容和摘要匹配。3.4 将继续补齐删除/解除关联与应用并发交错时的锁序和最终重核验，不要把 3.3 宣称成 3.4 已完成。

## 当前代码基础（实现前重新核对）

- 当前 Alembic head 已核实为 `0032_learning_path_artifacts`。
- `LearningPathApplicationService.apply_without_commit(user_id, draft_id)` 已实现原子写入底层，使用调用方同一个 `AsyncSession`，但调用两次会重复创建记录。
- `learning_path_drafts` 已有 `status`、`version`、`steps_stale`；目前 status 只使用 `draft`。
- `learning_path_artifacts` 已保存正式实体映射；可用它重建已应用结果 ID。
- `LearningPathDraftService` 编辑/选择操作已经使用版本 CAS。检查这些写操作如何与 apply 竞争，避免旧版本编辑覆盖或成功落在 applied 草稿上。
- 依据 `design.md` D5 和 `specs/guided-learning-path/spec.md` 的原子/幂等要求实施。迁移编号按改动时真实 head 分配，不沿用已取消 Lab 的预留编号。

## 实现范围

1. 定义一个面向 API 的应用操作，接收 `draft_id` 和客户端确认的 `expected_version`。成功响应包含稳定的应用结果标识：章节 ID，以及资源、步骤节点、任务、计划安排和 artifact 映射；重复请求从已保存的状态/映射返回同一结果。
2. 在数据库事务中完成状态领取、调用现有 no-commit 原子写入、保存已应用版本/结果状态并提交。检查当前数据库方言与 SQLAlchemy AsyncSession 事务行为后，选择正确的行锁或条件更新实现；不要依赖进程内锁保证正确性。
3. 相同草稿版本：
   - 首次成功后重复提交返回原结果，不插入任何额外正式记录；
   - 两个独立 Session/连接并发提交时，均返回同一组 ID，库中只存在一组记录；
   - 在第一请求提交前，第二请求等待/重读最终状态，而不是读到半成品。
4. 版本语义：
   - expected version 小于当前草稿版本且草稿尚未应用：返回明确的 `409` 版本冲突，不应用；
   - 草稿已由同一版本应用：幂等返回原结果；
   - 草稿已由其他版本应用：返回明确冲突，不能把不同版本当作同一请求；
   - 已应用草稿的编辑、改来源、重新生成或删除候选操作必须拒绝，不得增加版本后留下可编辑的已应用草稿。
5. 事务失败（包括底层写入失败、提交前异常）时，正式记录、artifact 和应用状态一并回滚，草稿仍可按原版本重试；不留下 `applying` 卡死状态。若实现需要状态字段/领取 token/结果字段，迁移及降级保护一并完成。
6. 暴露最小必要的 `POST` 应用 API，使 4.4 后续前端可调用。跨账号仍返回 404；请求体只含版本确认，不接收客户端资源正文、ID 映射、引用内容或权限声明。

## 3.3 与 3.4 的边界

- 本批校验版本、草稿内资源/候选选择和步骤来源引用的一致性，并确认候选依旧是 `validated`、字节摘要符合保存的 SHA-256。
- 不在本批声称已封闭“项目删除/资源解除项目关联/候选并发删除恰好发生在校验与写入之间”的竞态；这些是 3.4 的事务锁、统一锁序和竞争测试。
- 但任何已在请求开始时可见的失效来源必须拒绝应用，不能静默忽略或改用其他来源。
- 网络/模型调用不得放在应用事务内；调用现有 `apply_without_commit` 时仍由应用服务持有一个 Session 和事务。

## 测试要求

在独立测试数据库上增加/扩展 API 与领域服务测试：

1. 首次应用后记录所有 ID；同版本再次请求，HTTP 成功且 JSON ID 集合完全相同，正式实体和 artifact 行数不增加。
2. 两个独立 `AsyncSession`/数据库连接并发应用同一 draft/version；两边响应相同 ID，且资源/章节/节点/任务/计划/artifact 仅一套。若 SQLite 需要 busy 重试，限定到安全的领取/结果读取边界，不能重放已提交的创建事务。
3. 旧 expected version、`steps_stale=true`、来源不在选中集合、候选不再 validated、候选 bytes 与 SHA-256 不符时拒绝，且没有正式记录。
4. 中途注入故障并从另一 Session 确认草稿仍可按原版本重试，正式记录与应用状态无残留。
5. 跨账号请求 404；已应用草稿的 PATCH、来源更新、删除候选等写接口不改变已应用记录。
6. 若加迁移，覆盖 SQLite 升级、降级保护、再升级；当前 head 必须按实际 Alembic 图验证。

验证顺序：新增测试 → 学习路径 apply/drafts/generation/migrations 定向套件 → 相关 no-commit 与公开 API 回归 → `uv run mypy app`、Ruff check/format、`openspec validate --all --strict`。若宣称 PostgreSQL 并发通过，必须使用真实 PostgreSQL 两连接测试；SQLite 结果不能代替。

## OpenSpec 与交付边界

- 只在 3.3 代码和验收通过后勾选 3.3；不勾选 3.4、4.4、5.1、5.3 或 5.4。
- 更新 `.scratch/guided-learning-path/verification-log.md`：记录 API 契约、状态/版本语义、并发模型、失败恢复、迁移号、执行命令、数据库方言和未验证项。
- 保持当前混合工作区。不要 reset、checkout、清理或暂存无关变更；不要提交或 push，除非后续明确授权。
- 最终汇报实际改动、真实测试结果、HEAD/Git 状态、尚未完成的 3.4 竞态，不把自动化测试说成人工验收。
