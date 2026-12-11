# 错题知识点与来源评估呈现 — 最小切片实施记录

日期：2026-12-11。只实现审计确认的最小切片；未新增错题系统、知识点自动复制、复练证据或模型调用。

## 实现

### 知识点状态

新增 `frontend/src/pages/question-bank/KnowledgeNodeStatus.tsx`，明确区分：

- `nodeIds` 为空 → “未关联知识点”；
- 节点查询中 → “知识点状态读取中…”；
- 节点查询尚未发生（例如没有可用项目/身份，query 未启用）→ “尚未查询知识点”，不当作节点不可用；
- 节点查询失败 → “知识点状态暂不可用”，提供重试，不显示“未关联”；
- 查询成功但已知节点 id 在项目中找不到 → “知识点不可用”；
- 部分节点找不到 → 显示已找到节点，并注明“另有 N 个节点不可用”。

`QuestionBankPage` 的错题卡片和 `QuestionBankItemPage` 均复用该组件；题库卡片的节点选择器仍使用现有项目节点 API。

题库管理页此前在“全部项目”下调用 `useLearningKnowledgeNodesByProject(undefined)`（query disabled，data 为空），再把空数据当成节点不存在，导致有效知识点显示“知识点不可用”。现改为复用现有批量查询 `useLearningKnowledgeNodes({ projectId: projectId || undefined })`：选项目时按项目查询，全部项目时一次查询当前账号全部节点，再由每条题目的 `knowledgeNodeIds` 按 id 解析；不会为每张卡片重复请求。

### 来源评估

`QuestionBankItemPage` 新增来源评估状态：

- `origin === 'import'` → “CSV 导入题 · 无来源评估”；
- `origin === 'assessment'` 且 `assessmentId` 为空 → “来源评估已删除，题目快照仍保留”；
- `assessmentId` 存在但尚未首次复练 → “来源评估已收藏；首次复练提交后可查看评估结果”，**不提供链接**；
- 首次复练后（`revealed=true`）才提供“查看来源评估结果”链接到 `/assessments/{assessmentId}`。

这避免通过新增链接在首次复练前绕过题库“首次提交前隐藏答案”的规则。导入题永远不显示来源评估删除文案。

## 验证

- `QuestionBankItemPage.test.tsx`：**10 passed**，覆盖首次复练前无链接、复练后有来源链接、导入题、来源评估删除、未关联/已关联/节点不可用/节点读取失败、直接访问不存在或失去权限。
- `QuestionBankPage.test.tsx`：**13 passed**，覆盖卡片未关联、已关联、节点不可用、节点读取失败、全部项目中两个项目各自有效节点、未查询状态、切换项目与查询失败。
- 前端全量：`node scripts/run-tests.mjs run --maxWorkers=2` → **68 files / 1083 tests passed**；`npm run typecheck`、`npm run lint`、`npm run build` 通过。
- 后端定向：题库 API/来源/并发与评估 API 定向通过。
- Playwright：隔离 SQLite + Fake Runtime 下 `e2e/question-bank.spec.ts` **3 passed**；新增断言覆盖首次复练前后来源链接、导入/评估来源、节点关联、节点接口失败、评估删除后的快照文案。

## 边界

- 不自动把评估级知识点复制给题目：评估是整份覆盖，题目级关联仍由用户手动维护。
- 复练尝试仍不进入掌握度；任务完成仍不作为证据。
- 未验证：真实 Provider（本切片无模型调用）、PostgreSQL 全量、多进程、跨设备。
- 体验项目、凭据、既有未跟踪资料未修改；隔离 E2E 服务、数据库和测试产物已清理。
