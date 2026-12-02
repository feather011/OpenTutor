# Design

## Context

Phase 2B implements a deterministic v1 Runtime, 10 controlled components and a development preview.
The v1 contract is frozen. This change defines only the additive v2 interaction slice: version
dispatch, parameter presets, fixed/auto chart axes and static case comparison. Broader interaction
ideas (zoom/pan, playback speed, history inspection, teaching intent, multi-run comparison) are
documented in `docs/architecture/interactive-exploration-lab-interaction-spec.md` but are not part
of this change.

Implementation status (2026-11-27): v2 validation increment is implemented — schema copies,
dual validation entry, v2 normalization/semantics/diagnostics, v2 fixtures and v1 compatibility
tests. Runtime factory, presets execution, fixed-axis rendering and case projection remain pending.

Decisions are recorded in `docs/adr/0002-lab-interaction-extension-boundaries.md`; the complete v2
shape is in `docs/architecture/interactive-exploration-lab-v2-contract.md` and
`docs/architecture/schemas/exploration-v2.schema.json`. Normative behavior is in
`specs/exploration-interaction/spec.md`.

## Goals / Non-Goals

**Goals:**

- Add v2 without changing v1 documents, diagnostics, Golden Vectors or execution semantics.
- Keep the v1 entry frozen and add a separate dual entry with explicit version dispatch.
- Define presets, fixed/auto axes, static cases, diagnostics, budgets and fixture/compatibility rules.
- Make the Python/TypeScript split and the defaults-based case projection unambiguous.

**Non-Goals:**

- No Runtime/validator/renderer implementation in this design round.
- No database, API, Mentor, AgentScope, persistence or UI changes.
- No zoom/pan, playback speed, history inspection, teaching-intent recognition or multi-run
  simulation comparison.
- No v1↔v2 auto-migration.

## Decisions

### D1 — Two entries, frozen v1

The existing v1 entry stays as-is: (2,1) remains `unsupported_schema_version`, (3,3) collects both
unsupported errors, and v1 Golden Vectors are untouched. The dual entry accepts (1,1)/(2,2), routes
(1,1) through the v1 schema/defaults/semantics, and must match v1 normalized output and non-version
diagnostics. Alternative (one auto-dispatching entry) was rejected because it would change legacy
diagnostics.

### D2 — Dual version preflight

Strict parse first. For each present version field, in schema-then-engine order, report
`invalid_type` for non-integral values and `unsupported_*` for integral values outside {1,2}; collect
both. Only when both fields are present, integral and individually supported check the pair
(1,1)/(2,2); otherwise return `incompatible_version_pair` at `/engineVersion`. Missing fields are
left to the structural layer. Output diagnostics are sorted by path/code, regardless of check order.

### D3 — Additive v2 schema and normalization

V2 is a full copy of v1 plus `parameterPresets`, chart `y` and line/scatter `cases`. New fields
require schemaVersion 2; v2 documents use engineVersion 2 because batch preset application and case
projection are new semantics. V2 normalization defaults: `parameterPresets: []`, chart `y:
{domain:"auto"}`; `cases` has **no default** (absence means no cases) so it never contradicts
`minItems: 2`. Both entries run the exact v1 stage order:

```text
raw text size → strict parse + duplicate keys + nesting → non-object/version preflight
→ non-finite + serialized size → raw schema → normalize → normalized size
→ normalized schema → semantic
```

Oversized malformed input and deeply nested input with an unsupported version are therefore
`limit_exceeded` before version diagnostics; compatibility tests must cover these early rejections.

### D4 — Presets are partial and atomic

Presets merge over current parameters at apply time; all merged values are validated first, then
applied, then derived values are recomputed once. No automatic load application. Mid-simulation
presets preserve state/history per v1 parameter semantics and are not a clean trajectory baseline;
the UI offers reset. Chart cases use a different base (D5).

### D5 — Cases use parameter defaults, not learner state

Add `projectFromDefaults(overrides)`; chart cases evaluate
`{...document parameter defaults, ...case.values, [component.x.parameterId]: sampleValue}`. Cases are static-only
(`simulation: null`), line/scatter only. Bar `cases` is an unexpected schema field; step/simulated
cases are `invalid_case_reference`. Budgets: `cases × series ≤ 8`,
`samples × series × cases ≤ 400` per chart, and case points count toward the 4000 total. The v1
`samples × series ≤ 400` cap still applies independently, so both diagnostics may appear.

### D6 — Diagnostics and ownership

New codes: `incompatible_version_pair` (preflight), `invalid_axis_domain`, `invalid_preset`,
`invalid_case_reference`, runtime `unknown_preset`. Reuse `duplicate_id` (preset IDs),
`invalid_parameter_value` (defensive apply), `chart_budget_exceeded` (case caps), and schema
`limit_exceeded`/`invalid_value` for case array shape/duplicates. Bar `cases` is `unexpected_field`.
Preset value keys are validated semantically so the key-specific path is preserved.

### D7 — Runtime entry boundary

The existing v1 Runtime constructor stays unchanged (API and unsupported-version diagnostics). A v2
runtime factory accepts only already-confirmed (1,1)/(2,2), routes engine 1 to v1 and engine 2 to v2
semantics, and otherwise fails closed with `status: "unsupported_engine"`. It does not infer
dispatch from a single field. `applyPreset`/`projectFromDefaults` are v2-only APIs, not part of the
v1 runtime surface.

### D8 — Separate fixtures and compatibility proof

V1 fixture stays owned by the v1 entry and unchanged, including its schema-2 `unsupported-version`
vector. V2 fixture lives under `fixtures/exploration/v2/` with its own version and includes a
`v1Compatibility` parity category and dual-entry version cases. Runtime schema copies in fixtures,
backend and frontend must parse equal.

## Risks / Trade-offs

- **Two-entry drift** → v1Compatibility parity tests and shared pipeline stages; version-edge
  differences are documented and intentional.
- **V2 schema copy drift** → schema-copy equality tests and diff review against v1.
- **Case budget double errors** → both v1 series cap and v2 case cap may fire; tests assert the
  sorted diagnostic list.
- **Preset/case asymmetry** → applying a preset merges current values; cases use defaults. UI copy
  must state this.
- **Runtime entry drift** → v1 constructor unchanged; v2 factory accepts only confirmed pairs and
  is tested separately.
- **No implementation yet** → no Runtime/schema/fixture wiring in this round.

## Migration Plan

1. Approve v2 shape, two-entry boundary and diagnostics.
2. Implement schema copies, dual dispatch, semantics, Runtime `applyPreset`/`projectFromDefaults`
   and renderer/axis/case support in verified increments.
3. Keep v1 entry and fixtures running throughout; v1Compatibility is a release gate.
4. Rollback is removing v2 dispatch/renderer support; v1 documents and fixtures are unaffected.
5. No data migration exists because persistence is not implemented.

## Open Questions

- Should bar-chart comparison become grouped bars or small multiples in a later version?
- Should v2 land before persistence/authoring, or alongside it?
- Should zoom/pan/view state be persisted later, or remain per-session?
- Which credential/provider path authorizes future AI intent recognition?
