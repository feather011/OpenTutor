# Phase 2B Increment 4 验证记录 — 预览宿主 + 三个完整实验（2026-11-26）

范围：`/dev/exploration` 开发预览、三个共享 fixture 实验、真实浏览器 Playwright 验收。
不包含：正式 `/lab` 路由、业务 API/数据库、Lab AI、持久化。

## 1. 实施

- `src/dev/exploration/ExplorationPreviewPage.tsx`
  - 开发专用路由 `/dev/exploration`（`import.meta.env.DEV` 路由，生产构建不包含）。
  - 直接按选择器加载 `fixtures/exploration/documents/` 的三份 JSON，经 `validateDocument` 归一化。
  - 每个实验创建独立 Runtime；同一个 `ExperimentRenderer` 渲染，无实验专属组件/计算。
  - 单步 / 播放 / 暂停 / 重置、状态/步数/时间显示；`maxStepsPerFrame: 2` 让播放可观察。
  - 假设、限制、来源状态与实验摘要侧栏；计算错误/无效文档显示诊断。
  - 实验切换时销毁旧 Runtime 并暂停调度。
- `src/App.tsx`：仅新增 dev-only `dev/exploration` 懒加载路由；未改 `/lab`。
- `e2e/exploration.spec.ts`
  - 数学：a/x 参数 → 数值与图表联动。
  - 物理：单步、真实 rAF 播放、暂停（暂停后手动单步只 +1）、重置、参数修改后继续。
  - 物理上限：播放到 `maxSteps` → `step_limit`，单步/播放禁用，重置恢复。
  - 生物：假设/限制可见，通透性 → 通量联动。
  - 900px 窄视口：无横向溢出，历史图可滚动可见。
  - 每条用例断言无控制台错误、无 `/api` 请求、无 AgentScope 模块请求。

## 2. 关键设计决定

1. **fixtures 是唯一文档来源**：预览直接导入共享 JSON，不再维护 dev 副本；dev 路由不进入生产包。
2. **一个 Runtime + 一个 Renderer**：实验切换只换文档，不换执行/渲染路径。
3. **播放可观察**：预览把每帧步数降到 2（契约上限 50 内），不改变步进语义。
4. **独立性**：预览不触达后端/AgentScope；E2E 用请求日志证明。
5. **诊断不被吞掉**：`valid:false` 或 `document:null` 都不渲染实验，显示诊断。

## 3. 实际执行的命令与结果

前端：

- `npm test -- src/dev/exploration/ExplorationPreviewPage.test.tsx` → 4 passed。
- `npm test` → **46 files / 803 tests passed**。
- `npm run lint` → 通过。
- `npm run typecheck` → 通过。
- `npm run build` → 通过；`dist/` 中不存在“交互实验预览”字符串，dev 路由未打包。

真实浏览器（系统 Chrome，Playwright）：

```bash
VITE_OT_AUTH_MODE=header npm run dev -- --host :: --port 5181
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/exploration.spec.ts
```

- 5 tests passed；`--repeat-each=2` → **10/10 passed**。
- 覆盖数学/物理/生物、play/pause、maxSteps、reset、窄视口。
- 所有用例断言控制台/页面错误为空、`/api` 请求为空、AgentScope 模块请求为空。

后端（无业务变更，回归确认）：

- `uv run pytest -q` → 517 个用例，exit 0。
- `uv run ruff check .` / `ruff format --check .` / `mypy app tests` → 全部通过。

OpenSpec：

- `openspec validate interactive-exploration-lab --strict` 与 `--all --strict` → 15 passed / 0 failed。

代码审查：Standards + Spec 双轴，见 `increment-2b-4-review.md`；重要/硬性问题已修复并重跑浏览器验收。

## 4. 未验证 / 遗留

- 视觉设计/信息密度未做设计评审；只验证了可用性、联动与无溢出。
- 无效参数更新通过 UI 不可达（原生控件约束），由 Runtime 单测覆盖。
- 500 条历史样本下的图表性能未做基准测试。
- 未接持久化/刷新恢复；未接正式 `/lab`、业务 API、数据库、AgentScope、Lab AI。
- 真实 AI 生成实验尚未实现——本阶段只证明执行底座与统一 DSL 可行。
- 未 commit / push / merge。
- 人工验收待完成。
