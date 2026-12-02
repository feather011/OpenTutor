# Interactive Exploration Lab — Interaction & Visualization Specification

Status: **Draft for review — design only (2026-11-27).**
Scope: interaction semantics, visualization behaviour, comparison, teaching-intent mapping and the
DSL/Runtime/Renderer capabilities needed to support them.

Normative interaction requirements live in
`openspec/changes/lab-interaction-and-visualization/specs/exploration-interaction/spec.md`; this
document explains the domains, mapping and examples. This document does **not** modify the frozen
Phase 1 Contract. V1 execution semantics remain normative. Any document-shape addition is proposed
as a future `schemaVersion: 2`, with `engineVersion: 2` for the new runtime command semantics.

---

## 1. Read-only inventory

### 1.1 Implemented (Phase 1 + Phase 2B)

| Capability | Evidence | Notes |
| --- | --- | --- |
| Declarative document validation | `backend/app/domain/exploration/`, `frontend/src/runtime/exploration/validator.ts` | Schema v1, semantic checks, diagnostics, JSON Pointer |
| Strict JSON / duplicate keys / defaults | same | Frozen-contract behaviour |
| AST evaluator | `evaluator.ts` | All allowed nodes/functions, numeric errors, depth/node limits |
| Deterministic simulation | `simulation.ts` | Simultaneous updates, atomic steps, HistorySample, `step/play/pause/reset`, `step_limit` |
| Parameter updates | `simulation.ts#setParameter` | Number/boolean/enum, range/option validation, no auto-reset, error recovery |
| Runtime projections | `simulation.ts#project/evaluateInProjection/evaluateOnSample/evaluateCurrent` | Parameter sweep without mutating state; history-sample evaluation |
| Component renderer | `src/components/exploration/` | One registry; 10 v1 types; stack/grid + span; no containers |
| Markdown-lite | `MarkdownLite.tsx` | Paragraphs, emphasis, inline code, `-` lists; no HTML/links/images |
| SVG charts | `charts.tsx`, `chart-data.ts` | Line/scatter/bar, auto linear y-domain, 5 ticks, parameter sweep, step history, 8 line/marker styles, accessible summary/table |
| Parameter controls | `ExperimentBodies.tsx` | Native slider/toggle/select through `setParameter`; no invented bounds |
| Development preview | `src/dev/exploration/`, `/dev/exploration` | Three fixtures, one Runtime/Renderer, real browser E2E |

### 1.2 Designed but not implemented

| Capability | Source | Status |
| --- | --- | --- |
| Persistence: spaces, drafts, versions, state, snapshots, events | `interactive-exploration-lab` design | Not implemented |
| Lab AI sessions/proposals | same | Not implemented |
| Exploration evidence | same | Not implemented |
| Template/prompt authoring and publishing | same | Not implemented |
| Snapshot comparison / reload persistence | same | Not implemented |
| Credential platformization / Lab credential preference | same | Not implemented |
| AI intent recognition → experiment design | this document | Not implemented; design only |

### 1.3 Gaps relevant to interaction design

- Charts have **auto y-domain only**; no fixed domain, independent axis configuration or
  out-of-bounds feedback.
- No zoom/pan or view reset.
- Parameters have no presets, groups or multi-case comparison.
- Process controls have no speed selector, history inspection/scrub, or step-back.
- Step charts use history samples correctly, but there is no UI to inspect a sample.
- No teaching-intent layer; the current three experiments are hand-selected fixtures.
- No persistence of view state, parameter presets or comparison sets.

---

## 2. Three-layer model

```text
Learning Intent            "What should the learner understand?"
    │  concept, relation, controls, treatment, observation, success criterion
    ▼
Interaction Design         "How should the learner explore it?"
    │  pattern, controls, view, comparison, narrative/assumptions
    ▼
Execution Specification    "What can the current engine execute?"
    │  schema v1/v2 fields + Runtime APIs + Renderer behaviour
    ▼
Validated exploration document
```

### 2.1 Learning Intent

A structured statement derived from a learning question, not from a document:

```json
{
  "question": "改变二次项系数 a 会怎样影响抛物线的开口？",
  "concept": "quadratic-coefficient",
  "relation": "a 的符号决定开口方向，|a| 影响宽窄",
  "controls": ["b", "c"],
  "treatments": ["a"],
  "observable": ["curve shape", "vertex", "current y"],
  "timeScale": "static",
  "comparisonIntent": true,
  "successCriterion": "学习者能说明 a 的符号与 |a| 的作用"
}
```

Intent is **not** persisted in schema v1. A future authoring flow may store it in metadata or a
separate draft-origin record, but it must never become an execution input that bypasses validation.

### 2.2 Interaction Design

A pattern chosen from the taxonomy plus the controls, observation surfaces and comparison plan.
It is a design decision, independent of the concrete component IDs.

### 2.3 Execution Specification

The validated document plus Runtime/Renderer capabilities. The engine never infers intent; it
executes a fully specified document.

**Invariant:** an LLM or authoring assistant may propose Intent/Design/Specification, but only the
deterministic validator and Runtime decide validity and execution.

---

## 3. Interaction pattern taxonomy

| ID | Pattern | Learner question | Primary controls | Observation | Capability |
| --- | --- | --- | --- | --- | --- |
| P1 | Parameter exploration | “如果改变 X 会怎样？” | slider/toggle/select; presets as an extension | numeric, chart, table, formula | Existing controls; presets Extension |
| P2 | Boundary/threshold | “什么时候超过/等于？” | parameter range, fixed axis | numeric, threshold-aware chart | Extension (fixed axis) |
| P3 | Temporal evolution | “随着时间如何变化？” | step/play/pause/reset | history chart, state values | Existing |
| P4 | Comparison | “A 和 B 哪个更大/不同？” | presets / case overlay | overlaid series or side-by-side values | Extension (static cases); Future (multi-run) |
| P5 | Relationship/trend | “X 和 Y 是什么关系？” | parameter sweep + scatter | scatter/line | Existing |
| P6 | Decomposition | “这个结果由哪些部分组成？” | formula/table + parameters | formula, table, derived values | Existing |
| P7 | Data inspection | “第 N 步/这个点的值是多少？” | history sample inspection | tooltip/table/snapshot values | Extension (inspection UI) |
| P8 | Prediction/check | “先猜再验证” | prediction input then reveal | numeric/chart | Future |
| P9 | Guided sequence | “按步骤理解” | stepwise prompts/locks | mixed | Future |
| P10 | Free sandbox | open exploration | all | all | Future (manual fixtures only today) |

### 3.1 Pattern selection cues

| Cue in the question | Likely pattern | Clarify when |
| --- | --- | --- |
| “如果…会怎样 / 改变…” | P1 | treatment or observable missing |
| “什么时候 / 超过 / 达到” | P2 | threshold or allowed range missing |
| “随着时间 / 逐步 / 过程” | P3 | time scale or stop condition missing |
| “比较 / 哪个更 / 区别” | P4 | cases or comparison dimension missing |
| “关系 / 趋势 / 图像” | P5 | x/y variables missing |
| “为什么 / 由什么决定” | P6 | model decomposition unclear |
| “第几步 / 那个点” | P7 | simulation/history missing |

If two patterns fit equally, the authoring flow must ask one focused clarification rather than
silently choosing.

---

## 4. Charts and observation view

### 4.1 Axis configuration

V1 behaviour (Existing):

- Linear axes only.
- Parameter sweep: x-domain = parameter `min..max`; samples include both endpoints.
- Step history: x = `stepIndex`.
- y-domain = min/max of finite series values; zero range padded by
  `max(abs(value),1) * 0.1`. The default is about five ticks; exact tick count and formatting are
  presentation-only, as the frozen contract states.
- Bar charts include zero and are categorical.

Proposed v2 chart fields (Extension):

```json
{
  "y": { "domain": "auto" }
}
```

```json
{
  "y": { "domain": "fixed", "min": -10, "max": 10 }
}
```

Rules:

- `domain` defaults to `auto`; v1 documents behave exactly as today.
- `fixed` requires finite `min < max`. Missing/wrong fields use schema codes; an inverted domain
  uses `invalid_axis_domain`.
- Fixed and auto are **document** settings; they must be reproducible. A fixed domain does not
  move when parameters/cases change; only series values change.
- A bar chart always includes zero; a fixed domain must include zero or is rejected
  (`invalid_axis_domain`). There is no separate `includeZero` flag: bars always include zero, and
  line/scatter auto domains follow their data.
- Independent X configuration is intentionally limited: parameter sweeps take their x-domain from
  the bound parameter, step charts from `stepIndex`. A free numeric x-axis is a Future extension;
  it would duplicate parameter-sweep semantics and needs a separate sampling contract.

### 4.2 Zoom and pan

Zoom/pan is **view state**, not document state (Extension, renderer-only):

- Wheel/pinch zoom around pointer; drag pan; keyboard `+/-/0`; visible “reset view”.
- The view domain is clamped to **0.25×–8×** of the document axis domain (or the auto data domain)
  to avoid an empty viewport.
- Reset returns to the document axis configuration.
- View state resets on document/version change and is **not** written into snapshots/state in the
  first extension. Persisting it would create a new persisted-state field and is deferred.
- Zoom/pan must never change Runtime values, history or parameter values.
- All zoom controls must be operable without a pointer; the current domain is exposed as text.

### 4.3 Data outside the view

- With a fixed or zoomed domain, out-of-domain points are clipped, not silently dropped from the
  data model.
- The chart shows “N points outside the visible range” and the full data remains available in the
  accessible summary/table.
- A series that is entirely outside the domain still appears in the legend with an explicit
  “outside view” note.
- Auto domain never hides data.

### 4.4 Accessibility and determinism

- `role="img"` plus a text summary; the summary states axis domains, series labels, point count and
  out-of-view count.
- Series remain distinguishable by dash/marker and label, not colour alone.
- Rendering is deterministic for the same document + Runtime output + view domain.
- No animation is required; zoom/pan may update on interaction frames without changing data.

---

## 5. Parameter interaction

### 5.1 Existing

- Number slider with finite `min/max`; `step` is a hint, not a validation rule.
- Boolean toggle; enum select; labels/units; keyboard-operable native controls.
- Updates go through `setParameter`; derived values recompute; state/history remain; invalid
  updates are rejected without changing prior values.
- Parameter changes never auto-reset a simulation.

### 5.2 Parameter presets (Extension)

Proposed v2 top-level field:

```json
{
  "parameterPresets": [
    {
      "id": "baseline",
      "label": "基准",
      "values": { "a": 1, "b": 0, "c": 0 }
    },
    {
      "id": "narrow",
      "label": "更窄的开口",
      "values": { "a": 3, "b": 0, "c": 0 }
    }
  ]
}
```

Rules:

- Preset IDs follow the ID grammar; labels are one-line strings.
- Every key must be a declared number/boolean/enum parameter; every value must pass the same
  validation as `setParameter`. Presets may be **partial**; applying one merges its values over the
  current parameters.
- Applying a preset is an explicit user action. It validates the merged values first and applies
  them as one batch, recomputing derived values once.
- A preset whose values make a derived expression fail follows the parameter-error lifecycle:
  values are retained, `calculation_error`, history unchanged, recovery allowed.
- Presets are **not** automatically applied on load. Loading starts from parameter defaults unless
  the user explicitly applies a preset.
- Preset application is not a simulation step and never appends history. During a simulation the
  frozen parameter semantics still apply: state/step/history are preserved. A preset applied
  mid-run therefore continues a mixed trajectory and is **not** a clean condition baseline; the UI
  must say so and offer reset before treating it as a comparison.
- A chart `cases` comparison is different: it evaluates the case over the document parameter
  defaults, never over the learner's current parameters (see §7.1).

### 5.3 Parameter groups, constraints and linkage

- **Groups** (UI presentation only): Future. V1 groups can be expressed by ordering controls.
- **Cross-parameter constraints** (e.g. `a ≠ 0`): Future. Requires a constraint expression and a
  runtime rejection path; do not fake them with min/max.
- **Parameter-to-parameter formulas**: Future. Parameters remain exogenous inputs; computed
  relationships belong in derived variables.

---

## 6. Process interaction

| Control | Existing | Proposed extension |
| --- | --- | --- |
| Step | `step()`, atomic, blocked on error/limit | Show the rejected reason inline |
| Play | rAF batching, ≤ `maxStepsPerFrame` | Speed selector (presentation only) |
| Pause | `pause()`, cancels scheduling | — |
| Reset | Restores state, keeps parameters, rebuilds step 0 | Confirm when discarding long history? |
| History | 500 samples, full context | Sample inspection/scrub (read-only) |
| Time | `stepIndex * dt` | Time display with unit; no arbitrary seek |
| Step limit | `step_limit`, reset required | Explain and offer reset |

### 6.1 Playback speed (Extension, UI)

- Speed is a **presentation preference**, not document data: `0.5× / 1× / 2×` maps to the
  configured `maxStepsPerFrame`. The frozen contract names it a runtime constant with default 50;
  implementations may configure it per runtime instance (the dev preview already uses 2). This is a
  scheduling-only value, not experiment semantics.
- It must not alter per-step results, history samples or determinism.
- A slow speed is recommended for classroom observation; the default remains the runtime default.

### 6.2 History inspection (Extension, read-only)

- Selecting a history sample shows its `parameters/state/derived` and step/time.
- Inspection never mutates the Runtime; the chart already evaluates each sample in its own context.
- A “restore this sample” action is **not** offered in the first extension: restoring parameters and
  state would create a new mutation path with ambiguous history semantics.
- Back-step/seek (mutating the Runtime) is Future; it requires an explicit decision about whether
  parameters are restored, whether future history is truncated, and how `step_limit` is recomputed.

---

## 7. Comparison

### 7.1 Static parameter comparison (Extension)

Reuse `parameterPresets` plus a chart-level declaration:

```json
{
  "type": "line_chart",
  "cases": ["baseline", "narrow"],
  "series": [{ "label": "y", "expression": { "type": "variable", "id": "y" } }]
}
```

Rules:

- `cases` is optional; absent means current runtime parameters only (v1 behaviour).
- `cases` is allowed only on **static documents** (`simulation: null`) in the first extension.
- Each case is evaluated through
  `runtime.projectFromDefaults({ ...case.values, [x.parameterId]: sampleValue })`; it must not
  inherit the learner's current parameter values. The user's parameters and state are not mutated.
  The override key is the chart's declared `x.parameterId`, not a hard-coded `x`.
- Series labels become `case label · series label` when multiple cases are shown.
- `cases × series ≤ 8` and `samples × series × cases ≤ 400` per chart; otherwise
  `chart_budget_exceeded` (the existing chart cap code).
- A step-history chart cannot use `cases` because one history cannot represent multiple runs
  (`invalid_case_reference`).
- A bar chart does not declare `cases` in its schema; the field is rejected as `unexpected_field`
  until a grouped-case axis is designed.
- If any case/series errors, the chart reports the error and renders no fabricated points.

### 7.2 Compare by switching conditions (Existing + presets)

For models where overlaying is misleading, presets act as “condition switches”: the user applies a
preset and observes the whole workspace. This is already expressible with parameters; presets only
reduce friction. It must be clear that switching replaces the current condition, not overlays it.
For a simulation, a clean condition comparison requires `reset` after switching; otherwise state and
history legitimately continue under the new parameters.

### 7.3 Snapshot comparison ownership

Persisted snapshot comparison remains part of the base `interactive-exploration-lab` capability
(manual snapshots, notes, two-snapshot comparison with equal schema/engine versions). This document
adds only live, in-session static case overlay; it does not replace snapshot comparison.

### 7.4 Multi-run simulation comparison (Future)

Comparing two simulated trajectories requires:

- independent Runtime instances or a `runCases` API with per-run history,
- a comparison view aligned by `stepIndex` or time,
- explicit handling of different `maxSteps`, parameter changes mid-run, and sample caps.

This is deliberately deferred. It is not the same feature as static projection comparison and must
not be approximated by reading one history under another parameter set.

---

## 8. Teaching-intent recognition

### 8.1 Inputs and outputs

Input: a natural-language learning question, optional learner level/domain/context.

Output:

```json
{
  "intent": { "...": "Learning Intent fields" },
  "candidates": [
    { "pattern": "P1", "confidence": 0.86, "reason": "改变 a 并观察图像" },
    { "pattern": "P4", "confidence": 0.61, "reason": "隐含比较不同 a" }
  ],
  "clarifications": ["要观察开口方向、宽窄，还是顶点位置？"],
  "design": {
    "treatment": ["a"],
    "controls": ["b", "c"],
    "observables": ["line_chart:y(x)", "numeric_value:y"],
    "comparison": ["baseline", "narrow"]
  }
}
```

### 8.2 Pipeline

1. **Extract** concept, relation, treatments, controls, observables, time scale and comparison
   intent. Unknown fields remain unknown; the model must not invent a curriculum concept.
2. **Classify** candidate patterns using the cue table and domain template knowledge.
3. **Clarify** only when the missing information changes the interaction (e.g. static vs temporal,
   one condition vs comparison). One focused question at a time.
4. **Design** the interaction: parameters, controls, observation surfaces, presets/cases,
   assumptions/limitations and a success check.
5. **Compile** to a schema-v2 draft (or v1 when no extension is needed).
6. **Validate** with the deterministic validator; at most one constrained repair.
7. **Explain** the design in learner-facing language and require explicit confirmation before
   publishing; never auto-publish and never auto-run.

### 8.3 Guardrails

- The LLM never emits executable code or arbitrary HTML/CSS.
- Concepts and claims must be traceable to the user’s question, a maintained template or a linked
  resource; no fabricated citations.
- If the question is unobservable with the current component/DSL surface, say so and propose the
  closest observable, rather than inventing hidden state.
- Intent confidence and assumptions are shown; low confidence forces clarification.
- Intent recognition is Future (not implemented in Phase 2B). Manual templates and authoring remain
  the supported path.

---

## 9. DSL / Runtime / Renderer mapping

| Interaction need | Current mapping | Capability | Proposed mapping |
| --- | --- | --- | --- |
| Change a parameter | `parameter`, slider/toggle/select → `setParameter` | Existing | — |
| Recompute derived values | `derivedVariables` + evaluator | Existing | — |
| Preset conditions | — | Extension | `parameterPresets` + `applyPreset` |
| Overlay static cases | chart `series` only | Extension | chart `cases` + runtime projection |
| Parameter sweep | chart `x.kind=parameter` | Existing | optional fixed y-domain |
| History curve | chart `x.kind=step` + HistorySample | Existing | sample inspection UI |
| Axis fixed/auto | auto only | Extension | chart `y.domain` |
| Zoom/pan | — | Extension | renderer view state |
| Out-of-bounds feedback | — | Extension | clipped rendering + count |
| Playback speed | runtime option only | Extension | UI speed selector |
| Compare trajectories | one history | Future | `runCases` / independent runtimes |
| Teaching intent | — | Future | intent → design → DSL pipeline |

### 9.1 Schema v2 proposal (additive, optional)

The complete shape, constraints, diagnostics and compatibility matrix are defined in
[`interactive-exploration-lab-v2-contract.md`](interactive-exploration-lab-v2-contract.md) and
[`schemas/exploration-v2.schema.json`](schemas/exploration-v2.schema.json).

```text
ExplorationDocument v2 (additive over v1)
├── schemaVersion: 2
├── engineVersion: 2
├── parameterPresets?: ParameterPreset[]
└── scenes[].components[]
    ├── line_chart / scatter_plot
    │   ├── y?: { domain: "auto"|"fixed", min?, max? }
    │   └── cases?: PresetId[]      # absent = current params; static docs only
    └── bar_chart
        └── y?: { domain: "auto"|"fixed", min?, max? }
```

Version rules:

- V1 documents remain valid and execute with v1 semantics.
- V2 is required for any new field because v1 is strict (`additionalProperties: false`).
- V2 documents use `engineVersion: 2`: batch preset application, static case projection and the
  chart/axis behaviour are new runtime/renderer semantics. V1 documents remain `engineVersion: 1`.
  Future seek/back-step/multi-run keep the same v2 engine version until their semantics change again.
- **Two explicit entries.** The existing v1 entry stays frozen, including its diagnostics and
  Golden Vectors (`2/1` remains `unsupported_schema_version`; `3/3` collects both unsupported
  errors). A future dual entry accepts `(1,1)`/`(2,2)`, routes `(1,1)` through the v1 pipeline,
  collects both unsupported version errors for `3/3`, and only checks the pair when both versions
  are individually supported. A valid v1 document through the dual entry must match the v1 entry's
  normalized output and non-version diagnostics.
- New semantic diagnostics: `incompatible_version_pair` (preflight), `invalid_axis_domain`,
  `invalid_preset` (empty preset values, undeclared key, or value incompatible with the parameter),
  `invalid_case_reference`, `unknown_preset` (runtime). Null/array/object preset primitives are
  structural `invalid_type` before the semantic rule.
  Preset IDs reuse `duplicate_id`; invalid runtime preset values reuse `invalid_parameter_value`;
  case/chart caps reuse `chart_budget_exceeded`; bar `cases` is `unexpected_field`; case array
  shape/duplicates use the existing schema codes (`limit_exceeded` / `invalid_value`).
- Golden vectors use a separate v2 fixture with its own version; the v1 fixture and its version-edge
  vectors remain unchanged.
- The frozen v1 contract is not edited; a separate v2 contract document is required before
  implementation.

---

## 10. Three-experiment retrofit examples

### 10.1 Mathematics — quadratic

Current: a/b/c/x sliders, numeric y, formula, auto-domain line chart.

Proposed:

- Presets `baseline(a=1)`, `narrow(a=3)`, `negative(a=-1)`.
- Chart cases `["baseline","narrow","negative"]` with series `y`, capped at 3 series.
- Fixed y-domain `-110..110` covering the declared a/b/c/x ranges, so changing a/b/c moves the
  curve but never the axis ticks; out-of-range is disclosed if a future template narrows the view.
- Zoom/pan for inspecting the vertex is a future view feature.
- Observable: curve direction/width, vertex, current y.
- Capability: presets/cases/axis/zoom = Extension; current sliders = Existing.

### 10.2 Physics — uniformly accelerated motion

Current: gravity slider, step/play/pause/reset, numeric position/velocity/speed, history chart.

Proposed:

- Speed selector 0.5×/1×/2× (presentation only).
- Select a history point to inspect `stepIndex/time/parameters/state/derived`.
- Preset `earth(g=9.8)`, `moon(g=1.6)` as condition switches; each reset starts a new trajectory.
- **No trajectory overlay** in the first extension; multi-run comparison is Future.
- Fixed y-domain is not recommended while playing unless the task is about bounds; if used, show
  out-of-range points.
- Capability: speed/inspection = Extension; presets = Extension; trajectory comparison = Future.

### 10.3 Biology — membrane transport

Current: permeability/concentration sliders, numeric flux, bar chart, assumptions/limitations.

Proposed:

- Presets `low(permeability=0.1)`, `baseline(0.4)`, `high(0.8)`.
- Compare conditions by switching presets; optional side-by-side numeric/table cards are Future.
- Fixed y-domain `0..10` for the flux bar chart to make condition differences visually stable.
- Keep assumptions/limitations visible next to the chart.
- Capability: presets/fixed axis = Extension; grouped bar cases = Future.

---

## 11. Capability boundary summary

| Area | Existing | Extension | Future |
| --- | --- | --- | --- |
| Parameters | controls, validation, recompute, no auto-reset | presets, batch apply | groups, cross-parameter constraints, parameter formulas |
| Charts | auto linear axes, sweep/history, multi-series, dashes/markers, accessible summary | fixed y-domain, out-of-range feedback, zoom/pan, sample inspection | free numeric x-axis, annotations, linked brushing, 3D |
| Process | step/play/pause/reset, maxSteps, history | speed selector, read-only scrub | mutating seek/back-step, multi-run comparison |
| Comparison | multiple series in one chart, condition switching via parameters | static case overlay via presets/projection | simulated trajectory comparison |
| Intent | manual templates/fixtures | — | AI intent recognition + design/compile pipeline |
| DSL | v1 | v2 additive fields (`parameterPresets`, chart `y`/`cases`) | v2 engine changes for seek/multi-run |

---

## 12. Architecture risks

1. **DSL version sprawl** — adding presets/cases/axis config touches schema, validator, Python,
   TypeScript, golden vectors and every document copy. Mitigation: one v2 contract, additive
   optional fields, v1 compatibility, strict validation.
2. **Comparison semantics** — static projection comparison is safe; multi-run comparison is not.
   Do not let UI framing imply that a single history can represent two conditions.
3. **Zoom/pan as view state** — must never be persisted as execution state or change Runtime
   values; otherwise snapshots/replay semantics become ambiguous.
4. **Accessibility regressions** — custom zoom/pan can break keyboard/screen-reader use. Require
   buttons/reset and text domain readout.
5. **Out-of-bounds honesty** — clipping must be visible; silently hiding points is a product lie.
6. **AI overreach** — intent recognition must propose, not execute; low confidence must ask.
7. **Performance** — case overlay multiplies evaluations; cap cases×series and keep the 1 MiB /
   400-point per-chart budget plus the 4000-point total budget.
8. **Freeze discipline** — v1 contract is not edited; v2 needs its own review and fixture versions.
9. **Scope creep into persistence/AI** — this design does not implement snapshots, Lab AI or
   authoring; those remain separate increments with their own acceptance.

## 13. Priorities

**P0 — highest value, lowest semantic risk**

1. Fixed/auto y-domain + out-of-bounds feedback.
2. Parameter presets (batch apply) for math/biology/physics condition switching.
3. History sample inspection (read-only).

**P1 — comparison and view control**

4. Static case overlay for line/scatter via presets + projection.
5. Zoom/pan + reset with keyboard support.
6. Playback speed selector.

**P2 — later, larger semantics**

7. Multi-run simulation comparison.
8. AI intent recognition → design/compile pipeline.
9. Parameter groups/constraints, free x-axis, annotations.

## 14. Decisions requested

1. Adopt `parameterPresets` + chart-level `cases` as the **live static** comparison model, while
   persisted snapshot comparison stays in the base Lab capability?
2. Keep zoom/pan as ephemeral view state (not persisted in snapshots) for the first extension?
3. Keep trajectory comparison out of the first extension and expose only condition switching?
4. Require a separate v2 contract document before any DSL change?
5. Treat AI intent recognition as proposal-only with explicit confirmation and no auto-publish?

Recommended answers: yes to all five.
