# knowledge-domain 代码审查记录

审查方式：项目级 `code-review` Skill，两条轴并行（Standards / Spec），
变更集 = `HEAD` 以来工作区（含未跟踪文件），聚焦 knowledge-domain 改动面。
规格来源：`openspec/changes/archive/2026-12-03-knowledge-domain/`。

本文件记录**发现与处理**，不重复规格内容。

## Standards 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | 删除章节只删「出边」前置引用，其它章节指向被删节点的「入边」会残留（跨章节前置是合法的） | **已修**：`delete_chapter` 额外删除 `prerequisite_id in node_ids` 的行；补回归用例 |
| 2 | 同一根因下 Mock 与 API 行为不一致 | **已修**：后端补齐后两侧同形，用例锁定 |
| 3 | 知识结构工作区只标了 `knowledge` 来源，但节点详情会显示资源标题 | **已修**：`SourceNotice` 同时标注 `knowledge` 与 `resources`（带各自错误） |
| 4 | 两个关联对话框按项目 id 过滤候选，跨数据源（mock ↔ api）时 id 不可对应，会给出误导性的空候选 | **已修**：新增 `useKnowledgeResourceSourceMismatch()`，两侧数据源不一致时说明原因并禁用保存；补用例 |
| 5 | 若干地方仍写着「后端只提供项目接口」「资源与知识结构尚未具备」 | **已修**：`ApiNotImplementedError` 文案、`learning.api.ts` 契约表、`backend/README.md`、领域类型注释 |
| 6 | `domain/learning.ts` 说 `knowledgeNodeIds`「以项目侧为准」，与实现（节点派生）相反 | **已修**：注释改为「权威关系在知识点，项目侧是镜像」 |
| 7 | 资源查询失败会把整个知识结构工作区变成错误态 | **已修**：只由章节 / 节点决定错误态；资源失败时在详情里如实说明「关联资源暂不可用」，并隐藏管理入口 |
| 8 | 三处排序兜底不一致（后端 `position, created_at, id`；Mock / 前端 `position, id`） | **已修**：统一为 `position → id`，同步 design.md、架构文档与任务清单 |
| 9 | `_unique` 在 knowledge / resources 两个领域各有一份；三处 group-by 查询形状相似 | **接受**：跨领域复用私有小工具反而制造耦合；三处查询各自带不同的过滤条件，合并会引入参数分支 |
| 10 | `KnowledgeTree` 的四个动作按钮重复度高 | **接受**：同一组件的局部重复，抽出来需要传递 label/icon/handler 三元组，可读性反而下降 |
| 11 | `Chapter.user_id` 只写不读（Speculative Generality） | **接受**：与 `Project` / `Resource` 实体保持一致，领域实体暴露归属账号是既有约定 |
| 12 | 关联资源不存在时详情静默丢弃那一行 | **已修**：显示「关联资源暂不可用」，与前置知识点回退显示 id 的处理一致（都是"如实说明缺失"） |

## Spec 轴

| # | 发现 | 处理 |
| --- | --- | --- |
| 1 | 删除章节留下指向已删节点的前置引用（违反 spec「Removing a node SHALL drop every prerequisite reference」与 D5） | **已修** + 用例 |
| 2 | Mock 更新节点时先赋值 `chapterId` / `resourceIds`，后续校验失败会留下"改了一半"的记录（后端由事务回滚保证） | **已修**：改为在副本上完成全部校验后再写回；补用例 |
| 3 | 任务 6.2 要求表单包含排序，但表单只暴露标题 / 说明 / 章节 | **部分接受**：排序由知识树上的「上移 / 下移」提供（D2 的设计），表单不再重复一个数值输入；已在 design D2 中写明交互位置 |
| 4 | D2 的排序兜底在 Mock 与后端不一致 | **已修**：统一为 `position → id`（与 Standards #8 同一处修改） |
| 5 | 任务 2.3 要求「同 position 的确定性顺序」用例 | **已补**：后端用例把两章的 position 都改成 0，断言按 id 排序 |
| 6 | 验证记录未写 `openspec validate --strict` 的结果 | **已补**：见 `verification-log.md` §7 |

## 复验

修复后重跑（全部通过）：

- 后端：`uv run pytest` → **339 passed**（`test_knowledge_api.py` 34 条）；
  `ruff check` / `ruff format --check` / `mypy app tests` 全绿
- 前端：`npm test` → **411 passed / 25 files**；`npm run lint`、`npm run typecheck`、
  `npm run build` 通过
- E2E：`npx playwright test` → **17 passed**（知识结构 4 条）
- `openspec validate knowledge-domain --strict` → exit 0
