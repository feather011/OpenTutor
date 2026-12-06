# Claude Code 任务单：现有学习领域的事务内创建入口（OpenSpec 3.1）

## 目标

为后续“确认应用学习路径”的单事务编排准备可复用写入入口。抽出资源、知识章节/知识点、任务、计划安排的**不提交事务**内部方法；现有公开服务/API 行为继续由原入口提交并保持兼容。

本任务只准备创建原语，**不实现学习路径应用 API/编排器**，不新增任何业务写入路径，不改前端。

## 当前真实代码入口

- `backend/app/domain/resources.py`：`ResourceService.create`、`import_file` 最终进入 `_create`；导入文件会同时建立资源、文件字节、项目关联与活动记录。
- `backend/app/domain/knowledge.py`：`KnowledgeService.create_chapter`、`create_node`；节点写入还会建资源关联、先修关联与活动记录。
- `backend/app/domain/tasks.py`：`TaskService.create`。
- `backend/app/domain/plan.py`：`PlanService.schedule`（仓库中实际文件是 `plan.py`，不是 `study_plan.py`）。
- 这些创建路径当前会自行 `commit()`；`design.md` D5 要求后续应用编排器统一提交。

## 实施要求

1. 为上述操作抽出可在调用方事务中使用的内部 no-commit 方法，至少覆盖：
   - 普通资源创建；
   - 以候选文件字节导入资源（复用现有 PDF/TXT/Markdown 校验）；
   - 创建章节；
   - 创建知识点及其资源/先修关系；
   - 创建任务；
   - 为任务创建计划安排。
2. no-commit 方法使用调用方传入的同一个 `AsyncSession`，可以 `flush()` 取得 ID，但不得调用 `commit()` 或 `rollback()`。唯一冲突、校验失败和数据库异常向调用方传播，由最外层事务决定回滚。
3. 相关 `record_activity` 写入必须使用同一个 Session；外层回滚时活动记录也应回滚。
4. 保留现有公开方法的事务语义：公开 API 路径仍在原边界提交；唯一冲突等现有错误码、校验、返回类型和活动行为不变。
5. 不在这些内部方法中创建独立 Session；不吞并发异常、不私自重试整个事务、不改变 SQLite/PostgreSQL 锁策略。
6. no-commit 方法的命名和可见性应表达其事务约束；添加中文注释说明调用方负责提交/回滚以及 `flush` 与 `commit` 的区别。

## 验收

- 每个 no-commit 操作在调用后、调用方尚未提交时，使用同一 Session 可读取到新记录及其关联。
- 外层事务回滚后，对应的资源/文件/项目关联、章节/节点/资源关联/先修、任务、计划安排和活动记录均无残留。
- 外层事务提交后，所有记录一起持久化。
- 现有资源创建/文件导入、章节/节点创建、任务创建、计划安排 API 行为不变；运行相关现有 API/Domain 测试。
- 测试覆盖节点依赖尚未提交章节、任务依赖尚未提交项目/路径前序写入时的 autoflush/flush 行为；确保 ID 可用于后续关联。
- 运行定向后端测试、`ruff check`、`ruff format --check`、`mypy app`、OpenSpec strict；结果如实记录。
- 更新 `tasks.md` 只勾选 3.1；更新验证日志。确认本任务没有更改数据库 schema，无需新增 migration。

## 明确不做

- 不创建路径章节/节点/任务/计划条目的编排服务。
- 不调用 Agent、模型、网络或 `safe_public_fetch`；这些必须在事务外完成。
- 不做 3.2 原子应用、3.3 幂等/并发、3.4 来源失效校验、4.4 确认 UI。

## Git

当前工作区存在其它未提交改动。只修改本任务必要文件；完成后精确暂存并审阅 staged diff，避免混入其它改动。不得 push 或 merge。
