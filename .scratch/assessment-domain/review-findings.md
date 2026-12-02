# assessment-domain 代码审查记录

审查方式：项目级 `code-review` Skill，两条轴并行（Standards / Spec），
变更集 = `HEAD` 以来工作区（含未跟踪文件），聚焦 assessment-domain 改动面。
规格来源：`openspec/changes/archive/2026-12-03-assessment-domain/`。

本文件记录**发现与处理**，不重复规格内容。

## Standards 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | 多处仍写着「响应不含 mastery」「评估功能尚未接入」「证据条数恒为 0」——与已交付能力矛盾 | **已修**：`schemas/knowledge.py`、`learning.api.ts`、`domain/learning.ts`、`KnowledgeNodeDetail`、`projects.py`、架构文档、`ApiNotImplementedError` 文案、`test-support`、知识页说明 |
| 2 | 项目概览把演示评估的证据标成 `recorded`（「实测记录」） | **已修**：证据 basis 跟随 `assessments` 领域的数据源（mock → `mock`）；概览新增五领域 `SourceNotice` |
| 3 | 来源标注漏掉页面实际展示的领域（项目名 / 知识点标题） | **已修**：评估页标注 assessments + projects + knowledge；项目评估页签标注 assessments + knowledge |
| 4 | 删除项目不失效评估缓存（`staleTime: Infinity` 下会一直显示已删除评估） | **已修**：`useDeleteProject` 追加评估键失效 + 用例；知识写操作也补了评估键（覆盖范围会变） |
| 5 | 编辑草稿时「只改标题」也会重写题目列表，正确答案被静默重置为第一项 | **已修**：`questionsDirty` 跟踪——没改题目就不提交 `questions`；新增表单用例锁定 |
| 6 | `BASIS_MOCK` 与 `basis` 参数无人使用；状态字面量散落 | **已修**：删除未用常量/参数；`"completed"` 改为引用 `STATUS_COMPLETED` |
| 7 | `_require_title` / `_assert_project_owned` 等在 assessments / knowledge 两个领域重复 | **接受**：跨领域复用私有小工具会制造耦合；两边的错误措辞与校验对象本来就不同 |
| 8 | Glossary「学习证据」计数口径与掌握度证据口径容易混淆 | **已澄清**：计数 = 已完成评估 + 已完成任务；掌握度**只**由评估证据推导 |

## Spec 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | 编辑草稿会静默改写正确答案（数据损坏，且 `correctIndex: 0` 是默认值） | **已修**：只在改过题目时提交；有空表单用例 |
| 2 | Mock 与后端在 84.5% 处舍入不一致（Python `round` 银行家舍入 vs JS `Math.round` half-up），等级会翻转 | **已修**：后端用整数运算实现 half-up（`percent_for`），补 169/200 用例；Mock 侧同样锁死 85 |
| 3 | 过期状态描述（同 Standards #1） | **已修** |
| 4 | `tasks.md` 全部未勾选、无 `validate` 证据 | **已修**：逐项核对后勾选；`openspec validate --strict` 结果记入验证日志 |
| 5 | 阈值边界（60 / 84 / 85）缺用例 | **已补**：40 / 60 / 84 / 85 与 84.5 都有后端用例 |
| 6 | D8 说评估响应含 `evidence`，代码没有（证据只挂在知识点上） | **设计已对齐代码**：D8 改为「评估响应不带证据列表，证据挂在节点 `mastery` 里」，避免同一事实两处写 |
| 7 | 「每题必须声明一个正确选项」靠默认值 0 兜底 | **已修**：`correctIndex` 改为必填，缺省 422，补用例 |
| 8 | 删除章节断开关联已实现但无测试 | **已补**：章节删除后评估的 `knowledgeNodeIds` 为空 |

## 复验

修复后重跑（全部通过）：

- 后端：`uv run pytest` → **373 passed**（评估 33 条）；`ruff check` / `ruff format --check` / `mypy app tests` 全绿
- 前端：`npm test` → **453 passed / 28 files**；`npm run lint`、`npm run typecheck`、`npm run build` 通过
- E2E：`npx playwright test` → **21 passed**（评估 4 条）
- `openspec validate assessment-domain --strict` → exit 0
