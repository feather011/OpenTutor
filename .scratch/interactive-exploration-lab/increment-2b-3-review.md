# Phase 2B Increment 3 — Code Review Record

Scope: controlled component renderer, registry, Markdown-lite, SVG charts, renderer utilities and the runtime projection APIs.
Baseline: HEAD `008021c`; unrelated uncommitted workspace changes excluded.
Method: project `code-review` skill, Standards and Spec axes in parallel sub-agents.

## Standards findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| UI reimplemented variable declaration/precedence (`declaredVariable`, `variableValue`) | Hard | Fixed: Runtime now exposes `hasVariable` / `getVariableValue`; renderer calls it |
| Testing/design docs still said rendering was unimplemented; module/test table incomplete | Hard | Fixed |
| Ad-hoc card and alert markup instead of `ui/card` / `ui/alert` | Judgment | Fixed: Cards and Alerts reuse existing primitives |
| Tests asserted CSS strings and internal selectors | Judgment | Fixed: layout tests use `data-layout` / `data-columns` / `data-gap` / `data-span`; chart geometry remains observable SVG output |
| `layout.type === 'grid'` branched repeatedly | Smell | Fixed: one `grid` narrowing |
| Repeated parameter lookup block in slider/toggle/select | Smell | Fixed: `parameterFor` helper |
| Duplicated margin math and ten-scalar `Axes` props | Smell | Fixed: `plotRect()` + `{min,max}` ranges |
| Duplicated chart figure shell | Smell | Accepted: line/scatter share a shell; bar differs in legend vs accessible table footer |
| Registry casts `component as X` for 10 types | Smell | Accepted: a discriminated renderer map would add boilerplate without removing the cast at the data boundary |
| `hasOwn` wrapper around `hasOwnProperty` | Smell | Fixed: renderer no longer owns lookup; runtime uses `Object.hasOwn` |
| Unreachable `!result.ok` checks / dead `_scatter` fixture | Smell | Fixed |
| `buildBarData(_document, …)` unused parameter | Smell | Fixed: signature is `buildBarData(runtime, component)` |
| Three evaluate helpers differed only by variable source | Smell | Fixed: private `evaluateWithVariables` |
| Registry invoked as a raw function | Smell | Fixed: `<Body … />` |

## Spec findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| Only 5 dash/color patterns for up to 8 series; scatter distinguished by color only | Important | Fixed: 8 unique dash patterns + 8 marker shapes; legend matches line/scatter style |
| Step chart with empty history showed “暂无数据” instead of the runtime error | Important | Fixed: empty history surfaces `runtime.getOutput().errors`; otherwise empty state |
| Step chart without simulation used `invalid_chart_sampling` instead of `simulation_missing` | Important | Fixed |
| Slider invented `min/max/step` defaults for invalid documents | Important | Fixed: missing `min/max` renders an explicit error, no control |
| Renderer clamped out-of-range `span` with `Math.min` | Important | Fixed: `span` is rendered as declared; validation owns `span_exceeds_columns` |
| Chart-local diagnostics used root/`/x` paths | Minor | Accepted: `""` and `/x` are valid JSON Pointers; chart expressions have no scene-relative pointer |
| `paddedX` and boolean/string formatting are extra | Minor | Accepted: single-point x-domain padding is a rendering necessity; formatting utility is shared and harmless |

## Result

All Important/Hard findings were fixed and re-tested. Remaining accepted items are recorded judgement calls; none blocks Increment 3. No scope creep into the preview host or container components.
