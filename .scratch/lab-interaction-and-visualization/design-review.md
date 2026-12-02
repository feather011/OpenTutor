# Lab Interaction & Visualization — Design Review Record

Scope: design artifacts only — interaction spec, OpenSpec proposal/spec/design/tasks, ADR 0002.
Baseline: HEAD `008021c`; no implementation changes.
Method: project `code-review` skill, Standards and Spec axes in parallel sub-agents.

## Standards findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| `maxStepsPerFrame ≤ 50` was presented as a contract bound; the contract defines a default/configurable runtime constant | Hard | Fixed: docs/design/tasks now say "configured maxStepsPerFrame, default 50" |
| V2 kept `engineVersion: 1` despite new batch preset/case semantics | Hard | Fixed: v2 documents use engine version 2; v1 remains 1 |
| `too_many_cases` overlapped `chart_budget_exceeded`; preset diagnostics overlapped `duplicate_id` / `invalid_parameter_value` | Hard | Fixed: reuse `chart_budget_exceeded`, `duplicate_id`, `invalid_parameter_value`; specific codes only for axis/preset declaration/case reference |
| Preset `wide` labelled “更窄的开口” and contradicted `narrow` | Hard | Fixed: `narrow` everywhere |
| Tick count was stated as normative five | Judgment | Fixed: "about five; tick count/formatting presentation-only" per frozen contract |
| P1 marked Existing while listing presets; P10 claimed an existing free sandbox | Judgment | Fixed: presets Extension; free sandbox Future |
| `includeZero` introduced without semantics | Judgment | Fixed: removed; bars always include zero |
| Zoom clamp "documented multiple" unspecified | Judgment | Fixed: explicit 0.25×–8× |
| Architecture spec duplicated normative requirements | Judgment | Fixed: spec delta declared normative; architecture document explanatory |
| Proposal lacked dependency/archive order | Judgment | Fixed |
| No ADR for the five decisions | Judgment | Fixed: `docs/adr/0002-lab-interaction-extension-boundaries.md` |
| `.scratch/interactive-exploration-lab/` evidence path did not match change name | Convention | Fixed: `.scratch/lab-interaction-and-visualization/` |

## Spec findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| Preset completeness undefined; `project(case.values)` would leak learner parameters into cases | Important | Fixed: presets may be partial for condition switching; chart cases evaluate document defaults + case values |
| Preset applied mid-simulation was implied to be a clean condition switch | Important | Fixed: state/history are preserved per v1; UI must offer reset for a clean trajectory; scenario added |
| Comparison wording could be read as replacing persisted snapshot comparison | Important | Fixed: snapshot comparison explicitly remains in the base Lab capability; requirement/scenario added |
| Cases cap used two codes | Important | Fixed: `chart_budget_exceeded` only |
| Cases allowed on simulations/bar charts ambiguously | Important | Fixed: static line/scatter only; step-history/bar cases rejected with `invalid_case_reference` |
| Playback speed scenario lived under the inspection requirement | Important | Fixed: separate requirement |
| Tasks 1–6 are future implementation inside a design-only round | Judgment | Fixed: explicit scope note; design round ends at task 0.6; implementation remains tracked for a later apply |
| View-not-persisted scenario depends on snapshots not yet implemented | Judgment | Accepted: requirement is a boundary; base Lab snapshot capability is named as the owner |
| Missing evidence path aligned with change name | Convention | Fixed |

## Result

All Important/Hard findings were fixed. Remaining items are accepted boundaries or depend on the
base Lab persistence implementation. Design validation passes; no implementation code was added.

## Verification

- `openspec validate lab-interaction-and-visualization --strict` → valid.
- `openspec validate --all --strict` → 16 passed / 0 failed (15 existing + this change).
- Only design documents and OpenSpec artifacts were added; no code, dependencies, APIs, databases,
  Mentor changes or frozen-contract edits.

## Second review — DSL v2 contract & schema (2026-11-27)

Scope extended to `docs/architecture/interactive-exploration-lab-v2-contract.md` and
`docs/architecture/schemas/exploration-v2.schema.json`.

Additional findings fixed:

- **Case projection leaked learner parameters.** `project()` merges over current values; a case
  sweep needs defaults + case + sample. Added `projectFromDefaults(overrides)` to the v2 contract
  and chart-case semantics.
- **Case budget ignored samples.** Added `samples × series × cases ≤ 400` in addition to
  `cases × series ≤ 8`; cases count toward the 4000 total.
- **v1 fixture conflict.** Initially the draft proposed updating the `unsupported-version` vector.
  Superseded by the confirmed boundary: the v1 entry and vector stay unchanged; only the dual entry
  treats 2/1 as an incompatible pair.
- **Case shape diagnostics overlapped schema codes.** `invalid_case_reference` now covers only
  simulation/step/unknown-preset cases; array shape/duplicates use existing `limit_exceeded` /
  `invalid_value`; bar `cases` is `unexpected_field`.
- **New codes were not propagated.** `incompatible_version_pair` and `unknown_preset` added to the
  interaction spec, OpenSpec scenarios and tasks.
- **Version precedence undefined.** Preflight is schema → engine → pair; documented.
- **`cases` default contradicted minItems 2.** Removed the normalization/schema default for `cases`;
  absence means current parameters.
- **Schema copies / fixture layout missing.** Added v2 schema/document layout and runtime-copy parity
  rule; testing docs note the future two-fixture convention.
- **Dual supported versions.** Tasks now require dual version sets and tests that do not assume one
  `SUPPORTED_SCHEMA_VERSION`.
- **Out-of-view vectors misplaced.** Moved from v2 validation vectors to TypeScript renderer tests.
- **Phantom default preset and v1 API diagnostics.** Removed unspecified default preset; v1 runtime
  does not expose v2 commands.
- **`maxStepsPerFrame` wording.** Clarified as a runtime scheduling constant with default 50, which
  instances may configure; speed is presentation-only.

Remaining open questions are recorded in the v2 contract §13 and design Open Questions; none
blocks design acceptance. No implementation, dependency, database, API, Mentor or AgentScope change
was made.

## Confirmed compatibility boundary (2026-11-27)

Human confirmation:

1. The existing v1 entry stays frozen: diagnostics and Golden Vectors unchanged,
   `unsupported-version` remains schema 2 / `unsupported_schema_version`. The dual entry is a
   separate caller choice; a valid (1,1) document through it must match v1 normalized output and
   non-version diagnostics.
2. The dual entry collects both unsupported version errors (3/3 returns both), checks schema then
   engine, and only checks the pair when both versions are individually supported.
3. Non-integral versions are `invalid_type` from preflight; missing versions remain schema
   `missing_field`.
4. Both pipelines revalidate the normalized document against the selected schema before semantic
   validation.

Applied to the v2 contract, interaction spec, OpenSpec requirement/design/tasks, ADR and proposal:

- Added two-entry table and version compatibility matrix.
- Removed the earlier plan to rewrite the v1 `unsupported-version` vector.
- Added `v1Compatibility` parity vectors and dual-entry version tests.
- Clarified `incompatible_version_pair` only after both versions are individually supported.
- Kept v1 entry diagnostics as the frozen baseline.

No files were modified during the reviewer's pause; this record reflects the subsequent sync.

## Final boundary review and scope narrowing (2026-11-27)

After the confirmed two-entry boundary, a third Standards + Spec pass found residual drift:

- Stale v1-vector rewrite text in tasks and the review record → removed; v1 fixture and its
  `unsupported-version` vector remain unchanged.
- D4 still described `runtime.project` for cases → replaced with `projectFromDefaults`.
- Contract said v2-only APIs return "unsupported" on v1 → corrected: v1 runtime does not expose them.
- Missing `schemaVersion` edge → dual entry now reports `missing_field` via a structural version
  check; `engineVersion` missing uses the selected schema.
- Check order vs output order clarified: schema then engine check, diagnostics sorted by path/code.
- Contract rule numbering fixed; preset namespace clarified; auto-Y across cases defined; case budgets
  now include the v1 per-series cap and total 4000 path.
- Preset `propertyNames`/`minProperties` removed from schema so invalid keys/empty values use the
  key-specific `invalid_preset` semantic diagnostic instead of generic schema errors.
- OpenSpec scope narrowed to the confirmed v2 slice (version entries, presets, fixed/auto axes,
  static cases, compatibility, Golden Vectors). Zoom/pan, playback speed, history inspection,
  teaching intent and multi-run comparison remain in the architecture specification as future work,
  not as requirements/tasks of this change. Design.md was rewritten around v2 only.
- Spec now covers preset declarations (`invalid_preset`, `duplicate_id`), unknown/step/simulated
  cases, bar `cases` as `unexpected_field`, case budgets and the per-sample swept override.

Verification after the sync:

- `openspec validate lab-interaction-and-visualization --strict` → valid.
- v2 JSON Schema self-check → valid.
- No Runtime/DB/API/Mentor/AgentScope/frozen-contract files changed.

## Blocker review — validation order, diagnostics, runtime entries (2026-11-27)

Read-only review blockers and fixes:

- **Preset diagnostics vs schema.** `null`/object/array preset primitives are structural
  `invalid_type`; semantic `invalid_preset` covers empty values, undeclared keys and values
  incompatible with the declared parameter. Empty-value path is
  `/parameterPresets/p/values`; value path is `.../values/<paramId>`. Diagnostics examples now say
  they assume a complete valid document instead of showing an incomplete JSON that would fail first.
- **Case override key.** Replaced hard-coded `x` with the chart's declared `x.parameterId`; golden
  vector design requires a non-`x` name such as `gravity`.
- **Validation order.** Documented the exact v1 order: raw UTF-8 size before parse; strict parse +
  duplicate keys + nesting; non-object/version preflight; non-finite + serialized size; raw schema;
  normalize; normalized size; normalized schema; semantic. Compatibility tests now cover oversized
  malformed input, nesting-limit with unknown versions, and structural/semantic failing (1,1)
  documents.
- **Runtime entry boundary.** The v1 constructor/API stays unchanged; a separate v2 factory accepts
  only confirmed (1,1)/(2,2), routes semantics, and fails closed otherwise. v2-only APIs are not part
  of the v1 surface.
- **OpenSpec scope** remains limited to the v2 slice; future interaction features are not
  requirements/tasks of this change.

Verification:

- `openspec validate lab-interaction-and-visualization --strict` → valid.
- v2 JSON Schema Draft 2020-12 self-check → valid.
- No Runtime/DB/API/Mentor/AgentScope/frozen-contract files changed.

## Schema blocker — preset primitive type mapping (2026-11-27)

Review found that `presetValue` used `oneOf`, so `null`/object/array produced a `oneOf` error that
the existing diagnostic mapper turns into `invalid_value`, contradicting the contract's
`invalid_type`.

Fix (v2 Schema only):

```json
"presetValue": {
  "type": ["number", "boolean", "string"],
  "maxLength": 100
}
```

Verified with a complete v2 document:

- `null` → `type` error at `/parameterPresets/0/values/a`
- object/array → `type` error at the same path
- 101-character string → `maxLength` error at the same path
- valid number → no error
- Draft 2020-12 `check_schema` → valid

No other file changed for this fix; OpenSpec remains valid and task 0.6 is still pending.

## Human acceptance and design freeze (2026-11-27)

The user accepted [OpenSpec task 0.6](../../openspec/changes/lab-interaction-and-visualization/tasks.md).
The DSL v2 contract, JSON Schema and Golden Vector design are frozen as the design baseline.
Runtime and fixture implementation remain pending in the active OpenSpec change.

Frozen v2 JSON Schema SHA-256 fa4076868aca786dd389a9e395cae332ce8aa486930b6ebc14c5320eea22127c.
