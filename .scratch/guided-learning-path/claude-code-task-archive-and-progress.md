# Claude Code 任务：归档 Guided Learning Path 并同步项目进度

## 目标

`guided-learning-path` 已完成 26/26；5.4 的全量回归、自动化浏览器验收和 PostgreSQL 定向验证已完成。现在只做 OpenSpec 归档和进度文档同步，不改产品代码、不重跑已记录的产品测试。

## 执行前核对

1. 在 `D:\OpenTutor` 确认当前真实工作区，读取 `openspec/changes/guided-learning-path/tasks.md`、验证记录和 `openspec status`。
2. 确认所有任务勾选、`openspec validate guided-learning-path --strict` 与 `openspec validate --all --strict` 当前通过；若不通过，先停下并汇报，不要强行归档。
3. 查看当前 OpenSpec 归档命令的帮助/仓库约定，优先使用官方 `openspec archive` 流程，让主规格 delta 正确合并到 `openspec/specs`。
4. 归档日期按当前客户端日期 2026-12-06；不得移动、重写或清理其他变更目录。

## 需要更新

1. 归档已完成的 `guided-learning-path` 变更，保留完整 proposal/design/spec/tasks 与验收记录；运行 strict 验证确认归档后的主规格有效。
2. 更新 `docs/PROGRESS.md`：
   - 更新文档日期与全量验证基线，记录准确的 SQLite 后端 810 项、前端 Vitest 1015 项、相关 Playwright 24/24、类型/lint/build、OpenSpec 38/38；
   - 单独记录 PostgreSQL 18 的学习路径定向套件 18 项通过，明确 PostgreSQL 全量后端套件未运行；
   - 将导师辅助学习路径列为“首版草稿、审核与原子应用已实现并通过自动化验收”，附归档 OpenSpec/验证记录；
   - 将剩余限制写准确：真实模型/公网搜索质量未验证，自动化视觉截图不等于人工审美走查，PostgreSQL 只做定向验证；
   - 删除或修正与本轮证据矛盾的旧陈述（例如“E2E 未执行”“PostgreSQL 完全未验证”），但不删除历史记录或改写过去日期的结果。
3. 检查 `docs/product/deeptutor-inheritance-roadmap.md` 的阶段状态是否需要一行事实更新：只记录“guided-learning-path 首版应用闭环已交付”。**不要把整个阶段 4 标成完成**，因为逐步学习进度、作答证据回流与下一步建议仍是后续能力。

## 验收

- 归档后的 `openspec validate --all --strict` 通过。
- `openspec status` 中 `guided-learning-path` 不再作为待实施变更出现，归档目录与主规格 delta 都在。
- `docs/PROGRESS.md` 中数字、日期、SQLite/PG 范围与 `.scratch/guided-learning-path/verification-log.md` 一致。
- 汇报归档路径、文档变更和验证结果；不把自动化浏览器验收说成人工走查。

## 工作区边界

- 当前工作区有大量混合未提交改动。不要 reset、checkout、清理、暂存、提交或 push；不触碰与本任务无关的文件。
- 归档 CLI 可能移动 OpenSpec 文件；执行前核对它只作用于 `guided-learning-path`，执行后用 `git status --short` 确认其他未提交文件仍原样存在。
- 本任务结束后，下一项再独立编写“路径执行与学习证据回流”的 OpenSpec 设计；本次不要顺手创建新产品变更。
