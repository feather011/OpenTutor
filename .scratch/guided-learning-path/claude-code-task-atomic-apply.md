# Claude Code 任务：Guided Learning Path 3.2 原子应用写入

## 目标

按 `openspec/changes/guided-learning-path/tasks.md` 的 **3.2** 实现学习路径正式记录的事务性写入基础：被用户选中的已验证资料、章节/知识点、知识点与资料/先修关系、任务、已接受日期的计划安排，以及路径步骤到正式记录的 artifact 映射，必须共享调用方的同一个 `AsyncSession` 和数据库事务。中途任一步失败，所有正式记录、关系、活动记录和映射都回滚。

本批只做原子写入切片；不开放可重复调用的应用 API，不完成 3.3/3.4 的并发幂等协议及应用时来源重核验，也不做前端确认流程。

## 已有基础与设计依据

- 3.1 已新增只 `flush`、不 `commit`/`rollback` 的方法：
  - `ResourceService.create_without_commit` / `import_file_without_commit`
  - `KnowledgeService.create_chapter_without_commit` / `create_node_without_commit`
  - `TaskService.create_without_commit`
  - `PlanService.schedule_without_commit`
- 对外公开的旧创建入口仍自行提交；不要改变其既有 HTTP 行为。
- 草稿、候选和步骤模型在 `backend/app/models/learning_path.py`；候选文件字节仍属于草稿候选，不是正式资源。
- 草稿步骤有稳定 `id`、标题、目标、预计分钟、可选计划日期、先修步骤 ID，以及服务端生成的来源引用。
- 设计依据：`openspec/changes/guided-learning-path/design.md` 的 D3–D5；D4 要求新增 `learning_path_artifacts` 映射，D5 要求应用记录共享事务。
- 迁移号必须根据实现时真实 Alembic head 分配；不要恢复已取消 Lab 的旧编号预留。

## 本批实现范围

1. 新增 artifact 映射模型与迁移，保存 `draft_id`、步骤 ID、实体种类和已创建实体 ID；字段和约束需支持一个步骤映射到其资源/知识点/任务/计划实体，并可追溯回草稿。不要在 Task 或 KnowledgeNode 上增加路径专用字段。
2. 增加内部应用写入编排，使用同一个调用方 `AsyncSession`：
   - 对被选中的 `validated` 文件候选，用候选字节调用 `import_file_without_commit`，关联到草稿项目；
   - 将被选资源与新导入资源按路径步骤的来源引用建立知识点资源关联；
   - 创建一个路径章节和各步骤知识点；同草稿先修 ID 映射为新建节点 ID，已有知识点先修保留其项目内 ID；
   - 为每个步骤创建对应任务；
   - 仅对步骤明确提供的 `planned_date` 创建计划安排；没有日期的任务保持未安排；
   - 写入每一步的 artifact 映射。
3. 所有校验、领域服务调用、活动记录和映射写入都在该事务中；该内部方法不得自行提交或回滚。由更高层调用方统一提交/回滚。
4. 暂不增加公开 apply endpoint 或前端入口。若需要测试调用入口，只允许内部服务/测试夹具。不要在本批把草稿可靠地置成 `applied` 并允许重复调用；这由 3.3 的版本绑定幂等状态转换负责。确保本批新方法不会被普通 API 路径提交后留下“已写正式记录但草稿仍可再次应用”的状态。

## 必须保持的边界

- 不在数据库事务/锁内调用模型、URL 抓取或其他网络服务；所有候选内容必须已在草稿阶段完成安全取回和验证。
- 本批不能宣称完成“应用时权限与来源重核验”；3.4 会补足项目删除、资源解除关联、候选移除等竞争边界。尽可能复用现有校验，但不要把这视为 3.4 完成。
- 未安排日期的步骤只创建任务，不创建计划行。
- 不创建评估，不推断掌握状态，不自动生成题目。
- 不改变草稿生成/编辑契约、现有资源导入行为、旧创建 API 的提交边界。
- 不把候选 URL 当可读来源；仅 `validated` 且有已验证文件字节的候选可导入。
- 文件、资源、章节、知识点、任务、计划、关系、活动、映射中任一操作失败，事务回滚后均不得留下部分记录；草稿候选原数据保持可重试。

## 测试与验收

新增聚焦服务/事务集成测试，至少覆盖：

1. 成功路径：一条已选文件候选导入为项目资源；章节、节点、资源关联、节点先修、任务、带日期计划、artifact 映射均在同一事务中可见。
2. 未安排步骤：创建任务但没有计划安排。
3. 同一草稿内先修 ID 正确映射到前置节点；已有项目节点先修保持正确引用。
4. 在已创建至少两种正式实体之后注入失败；显式回滚后资源/文件/项目关联、章节/节点/关系、任务、计划、活动、artifact 映射均为零新增，候选与草稿仍可读。
5. 外层提交后全部一起持久化；外层回滚后全部消失。
6. 既有公开资源/知识/任务/计划创建 API 的提交行为回归仍通过。

先运行新增测试和受影响的资源/知识/任务/计划/学习路径测试，再运行 `uv run mypy app`、Ruff check/format 与 `openspec validate --all --strict`。若时间允许运行后端全量 pytest；清楚报告实际执行的命令和结果。SQLite 与 PostgreSQL 结果分开表述，未实测 PostgreSQL 不得声称其通过。

## OpenSpec 与交付

- 仅在 3.2 的事务实现及其明确验收全部通过后勾选 `tasks.md` 的 3.2；不要勾选 3.3/3.4、4.4 或 5.x。
- 更新 `.scratch/guided-learning-path/verification-log.md`，记录迁移号、事务边界、失败注入点、验证命令和未验证项。
- 保持工作区其他改动；不要 reset、checkout、清理或暂存混合改动。
- 本任务不授权 push/merge。完成后列出改动、测试结果、数据库方言限制、Git 状态与 commit/HEAD；不要替用户声称人工验收已完成。

## 建议检查入口

- `backend/app/domain/learning_path.py`
- `backend/app/domain/learning_path_generation.py`
- `backend/app/domain/resources.py`
- `backend/app/domain/knowledge.py`
- `backend/app/domain/tasks.py`
- `backend/app/domain/plan.py`
- `backend/app/models/learning_path.py`
- `backend/tests/test_transactional_create_primitives.py`
- `openspec/changes/guided-learning-path/design.md`
- `openspec/changes/guided-learning-path/tasks.md`
