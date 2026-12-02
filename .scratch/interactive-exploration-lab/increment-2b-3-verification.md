# Phase 2B Increment 3 验证记录 — 受控组件渲染（2026-11-26）

范围：10 类契约组件的统一注册表与受控渲染、Markdown-lite、SVG 图表、参数交互。
不包含：预览宿主、路由、三个实验页面、持久化、Lab AI。

## 1. 实施

- `frontend/src/components/exploration/ExperimentBodies.tsx`
  - 组件注册表 `EXPLORATION_COMPONENT_REGISTRY`，覆盖 text / numeric_value / slider / toggle /
    select / formula / table / line_chart / scatter_plot / bar_chart。
  - 控件只调用 `runtime.setParameter`；数值、公式、表格读取 Runtime 值。
  - 无容器组件；未知组件与无效绑定显示显式错误。
- `ExperimentRenderer.tsx`
  - 订阅 Runtime，按场景 `layout`（stack/grid）与 `span` 布局。
  - 计算错误/不支持引擎横幅复用 `ui/alert`；组件卡片复用 `ui/card`。
- `MarkdownLite.tsx`
  - 仅段落、`**bold**`、`*italic*`、`-` 列表、行内代码；HTML/链接/图片/标题按文本显示。
- `charts.tsx`
  - 确定性 SVG 折线/散点/柱状图；线性轴、4–6 tick、零范围 padding、柱状图包含 0。
  - 8 种线型/标记形状，不只靠颜色区分；图例、可访问摘要/表格。
- `runtime/exploration/{chart-data,format,expression-text}.ts`
  - 参数扫描通过 Runtime 隔离投影重算派生变量；步数图逐条使用 HistorySample；
    bar 使用当前上下文；任一点失败不产生伪点。
- `simulation.ts`
  - 新增 `hasVariable`、`getVariableValue` 与投影/样本/当前上下文求值 API；
    图表和 UI 不重复变量语义或计算逻辑。

## 2. 关键设计决定

1. **单一注册表**：三个实验不需要各自的页面或组件分支；场景只提供组件数组。
2. **受控**：所有参数写入走 `setParameter`；图表只读投影/历史，渲染不修改参数或状态。
3. **历史图上下文**：step chart 对每个 sample 的 parameters/state/derived 求值，后续参数变化
   不会重解释旧点；测试直接比较参数变化前后数据完全一致。
4. **安全渲染**：无 `dangerouslySetInnerHTML`、无动态 HTML/CSS/脚本；Markdown-lite 手写。
5. **布局**：只用场景 `layout` + `span`，不新增 panel/stack/grid 组件。
6. **可访问性**：原生控件、numeric `aria-live`、表格行头、图表 `role="img"` 与文本摘要/表格。

## 3. 实际执行的命令与结果

前端：

- `npm test -- src/components/exploration src/runtime/exploration/chart-data.test.ts src/runtime/exploration/format.test.ts src/runtime/exploration/expression-text.test.ts`
  → 5 files / 39 tests passed。
- `npm test` → 45 files / **799 tests passed**。
- `npm run lint` → 通过。
- `npm run typecheck` → 通过。
- `npm run build` → 通过（仅既存 chunk 大小警告）。

后端（无业务代码变更，回归确认）：

- `uv run pytest -q` → 517 个用例，exit 0。
- `uv run ruff check .` / `ruff format --check .` / `mypy app tests` → 全部通过。

OpenSpec：

- `openspec validate interactive-exploration-lab --strict` 与 `--all --strict` → 15 passed / 0 failed。

代码审查：Standards + Spec 双轴，见 `increment-2b-3-review.md`；重要/硬性问题已修复。

## 4. 未验证 / 遗留

- 未实现 `/dev/exploration` 预览宿主与三个实验的选择/切换（Increment 4）。
- 未做浏览器验收；当前组件测试使用 jsdom。
- 未接真实 `play/pause` 控件；运行时已可用，预览阶段再接入。
- 未做持久化与跨刷新恢复。
- 未 commit / push / merge。
- 人工验收待完成。
