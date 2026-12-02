# Phase 2B Increment 2 验证记录 — Simulation Runtime（2026-11-26）

范围：确定性实验状态引擎。不包含组件渲染、预览宿主、数据库/API/AgentScope/Lab AI。

## 1. 实施

- `frontend/src/runtime/exploration/simulation.ts`
  - 初始化：参数默认值、状态字面量初值、派生变量按依赖拓扑顺序计算。
  - `step`：同时更新（pre-step state/parameters/derived + `dt`）→ 候选状态 → 步后派生；
    任一阶段失败都不提交 state/stepIndex/history。
  - `HistorySample {stepIndex,time,parameters,state,derived}`；step 0 在首次成功初始化时记录；
    每次成功步进追加一条；最多 500 条；参数变化不追加、不重写；reset 清空并重建。
  - `step / play / pause / reset`；`play` 按 `maxStepsPerFrame`（默认 50）或约 8ms 分批；
    状态非 `ok` 时停止调度。
  - `setParameter`：未知/类型/范围/枚举校验；合法参数保留并立即重算派生；失败进入
    `calculation_error` 并暂停播放；不会自动 reset。
  - 初始失败、参数导致失败、步进失败、步后派生失败均可恢复；恢复时仅在历史为空时补 step 0。
  - `maxSteps` 达成后 `status: step_limit`，继续 step 被拒绝，reset 恢复。
  - 输出/历史返回副本，调用方不能修改运行时内部状态。
- `index.ts` 导出运行时与类型。
- `fixtures/exploration/golden-vectors.json`：`fixtureVersion` 3，新增 12 条 simulations
  （物理多步、参数快照、初始/步进/派生失败恢复、同时更新、reset、pre-step derived、
  非法参数、步数上限）。
- 校验器与运行时共享 `limits.ts` 版本常量；不支持版本时不执行。

## 2. 关键设计决定

1. **原子事务边界**：update 失败与派生失败都回滚整个 step；失败只改变 status/errors。
2. **历史不可重解释**：每个 sample 保存完整参数/状态/派生快照；参数更新只影响后续计算。
3. **step 0 语义**：首次成功初始化记录；初始失败不记录；恢复时仅在历史为空时补 step 0；
   reset 清空后重建。
4. **step_limit**：由 `status` 表达，不伪造成 error 数组；reset 是唯一解除方式。
5. **play 调度**：时钟只决定每帧步数，不参与数值计算；确定性由同一操作序列保证。
6. **无 simulation 的文档**：可初始化/调参，但 `step` 是无副作用拒绝；UI 不展示运行控件。

## 3. 实际执行的命令与结果

前端：

- `npm test -- src/runtime/exploration/simulation.test.ts` → 31 passed。
- `npm test` → 40 files / 760 tests passed。
- `npm run lint` → 通过。
- `npm run typecheck` → 通过。
- `npm run build` → 通过（仅既存 chunk 大小警告）。

后端（fixture 变更后的回归）：

- `uv run pytest -q` → 517 个用例，exit 0。
- `uv run ruff check .` / `ruff format --check .` / `mypy app tests` → 全部通过。

OpenSpec：

- `openspec validate interactive-exploration-lab --strict` 与 `--all --strict` → 15 passed / 0 failed。

代码审查：Standards + Spec 双轴，见 `increment-2b-2-review.md`；重要/硬性问题已修复。

## 4. 未验证 / 遗留

- 组件渲染、图表、预览宿主未实现（Increment 3/4）；因此未做浏览器验收。
- 没有真实 UI 驱动 `play/pause`；调度逻辑用注入的 ManualScheduler 测试。
- 历史/快照持久化、跨刷新恢复未接入数据库（后续增量）。
- 未 commit / push / merge。
- 人工验收待完成。
