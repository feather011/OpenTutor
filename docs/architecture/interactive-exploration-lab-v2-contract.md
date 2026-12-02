# Interactive Exploration Lab — DSL v2 Contract

Status: **Frozen (design only), accepted on 2026-11-27.**
Normative machine-readable schema: [`docs/architecture/schemas/exploration-v2.schema.json`](schemas/exploration-v2.schema.json).
The frozen Phase 1 Contract (`interactive-exploration-lab-phase1-contract.md`) remains v1 and is
not modified.

---

## 1. Purpose and scope

V2 adds four interaction capabilities without changing v1 execution semantics:

1. named parameter presets (`parameterPresets`);
2. fixed/automatic y-axis domains on charts (`y`);
3. static comparison of named cases on line/scatter charts (`cases`);
4. explicit version pairing (`schemaVersion: 2`, `engineVersion: 2`) and v1 compatibility.

Out of scope for v2: zoom/pan (view state), playback speed (presentation), history inspection UI,
multi-run simulation comparison, AI intent recognition, persistence, authoring APIs.

---

## 2. Version model and compatibility

### 2.1 Two explicit entries

V2 does not replace the existing v1 validator entry. Callers choose explicitly:

| Entry | Accepts | Diagnostics/behaviour |
| --- | --- | --- |
| **v1 entry** (existing) | schema 1 / engine 1 | Frozen. Keeps `unsupported_schema_version` at `/schemaVersion` for 2/1, collects both unsupported errors for 3/3, and keeps its Golden Vectors unchanged. |
| **dual entry** (future) | (1,1) and (2,2) | New contract. Applies the version rules below, then routes (1,1) through the v1 schema/defaults/semantics and (2,2) through v2. |

The v1 entry is not re-implemented through the dual entry. The dual entry must prove that a
(1,1) document produces the same normalized result and the same non-version diagnostics as the v1
entry; that is a compatibility test, not an assumption.

### 2.2 Dual-entry version preflight

Strict JSON parsing (including duplicate-key rejection) happens before version preflight. The dual
entry then runs:

1. For each present version field, in order `schemaVersion` then `engineVersion`:
   - non-integral or boolean → `invalid_type` at `/<field>`;
   - integral but not in `{1,2}` → `unsupported_schema_version` / `unsupported_engine_version` at
     `/<field>`.
2. **Collect** both version-field errors (do not stop after the schema field). `3/3` returns both
   `unsupported_schema_version` and `unsupported_engine_version`.
3. If any version-field diagnostic was produced, return it and do not check the pair, run schema or
   execute.
4. If both fields are present, integral and individually supported, but the pair is not `(1,1)` or
   `(2,2)`, return `incompatible_version_pair` at `/engineVersion`.
5. If `schemaVersion` is missing, the dual entry runs only a structural version check requiring
   `schemaVersion`/`engineVersion` and returns `missing_field` at `/schemaVersion`; it does not run a
   document schema or execute. If `engineVersion` is missing but `schemaVersion` is 1 or 2, the
   selected document schema reports `missing_field` at `/engineVersion`.
6. Supported pair `(1,1)` uses the v1 schema/defaults/semantics. `(2,2)` uses the v2
   schema/defaults/semantics.

Non-integral versions are therefore reported by preflight as `invalid_type` (the existing v1
behaviour and Golden Vector), not by the JSON Schema. Missing versions are reported as
`missing_field` by the structural version check. Check order is schema then engine; the returned
list is still sorted by path then code, so `/engineVersion` may appear before `/schemaVersion`.

### 2.3 Version compatibility matrix

| Input `schema/engine` | v1 entry (frozen) | dual entry |
| --- | --- | --- |
| `1/1` | v1 result | identical v1 result |
| `2/2` | `unsupported_schema_version` + `unsupported_engine_version` | v2 result |
| `2/1` | `unsupported_schema_version` @ `/schemaVersion` | `incompatible_version_pair` @ `/engineVersion` |
| `1/2` | `unsupported_engine_version` @ `/engineVersion` | `incompatible_version_pair` @ `/engineVersion` |
| `3/3` | both unsupported errors | both unsupported errors |
| `2/3` | both unsupported errors | `unsupported_engine_version` only |
| `3/2` | both unsupported errors | `unsupported_schema_version` only |
| non-integral | `invalid_type` (preflight) | `invalid_type` (preflight) |
| missing | schema `missing_field` | schema `missing_field` |

Differences are limited to inputs that are not valid v1 documents (schema/engine outside 1/1) or
version anomalies. A valid v1 document opened through the dual entry must behave identically to the
v1 entry. A legacy caller that requires the old version diagnostics must keep calling the v1 entry;
the dual entry intentionally recognizes schema 2.

### 2.4 Validation pipeline (both entries)

```text
raw text UTF-8 size check                 # before parsing; limit_exceeded
→ strict JSON parse + duplicate keys + nesting depth
→ non-object / version preflight
→ non-finite scan + serialized document size
→ raw JSON Schema
→ default normalization (by selected version)
→ normalized size
→ normalized JSON Schema
→ semantic validation
```

The raw byte-size check happens **before parsing**, so an oversized malformed input returns
`limit_exceeded`. Nesting depth is rejected during parse, before version preflight, so a deeply
nested input with an unsupported version still returns `limit_exceeded`. The `validate_document`
(object) entry starts at the non-object check and has no raw text size; that mirrors v1.

The normalized document is always revalidated against the selected schema before semantic checks.
The v1 entry keeps its existing pipeline and diagnostics; the dual entry uses the same stages with
the selected schema/default registry. Compatibility tests must cover early rejection, structural
failure and semantic failure, not only valid documents.

### 2.5 Upgrade/downgrade

- There is **no automatic v1→v2 migration**. Upgrading is an explicit authoring action: add v2
  fields, set `schemaVersion: 2` and `engineVersion: 2`, then validate.
- Downgrading is explicit: remove all v2 fields, reset versions to 1/1, validate against v1. A v2
  document cannot be silently executed as v1.
- Published versions keep their original schema/engine versions; a future editor may render both
  but must not rewrite history.

---

## 3. Complete v2 structure

The machine-readable schema is the authoritative shape. Additions over v1:

```text
ExplorationDocument v2
├── schemaVersion: 2
├── engineVersion: 2
├── metadata (unchanged)
├── parameterPresets?: ParameterPreset[]            # default []
├── parameters (unchanged)
├── derivedVariables (unchanged)
├── stateVariables (unchanged)
├── scenes (unchanged)
│   └── components[]
│       ├── line_chart
│       │   ├── ...v1 fields...
│       │   ├── y?: YAxis                        # default {domain:"auto"}
│       │   └── cases?: PresetId[]               # absent = current parameters; present 2..8 unique IDs
│       │                                          # (bar charts have no cases field)
│       ├── scatter_plot
│       │   ├── ...v1 fields...
│       │   ├── y?: YAxis
│       │   └── cases?: PresetId[]
│       └── bar_chart
│           ├── ...v1 fields...
│           └── y?: YAxis
└── simulation (unchanged)
```

### 3.1 `ParameterPreset`

```json
{
  "id": "narrow",
  "label": "更窄的开口",
  "description": "可选说明",
  "values": { "a": 3, "b": 0, "c": 0 }
}
```

| Field | Constraint |
| --- | --- |
| `id` | `^[a-z][a-z0-9_]{0,63}$`, unique within `parameterPresets` |
| `label` | 1–200 characters |
| `description` | optional, ≤2000 characters |
| `values` | object, 1–50 entries; keys match parameter ID grammar; values number/boolean/string ≤100 chars |
| array | max 12 presets; default `[]` |

Presets may be partial. Keys must name declared parameters; value types/ranges/options follow the
target parameter. Presets do not create parameters or variables. Preset IDs are unique within
`parameterPresets` and live in their own namespace; they may equal a variable ID because `cases`
references only presets.

### 3.2 `YAxis`

```json
{ "domain": "auto" }
```

```json
{ "domain": "fixed", "min": -10, "max": 30 }
```

| Field | Constraint |
| --- | --- |
| `domain` | `"auto"` or `"fixed"` |
| `min` / `max` | forbidden for `auto`; both required finite numbers for `fixed` |
| fixed range | `min < max` |
| bar chart | fixed range must include 0 (`min ≤ 0 ≤ max`) |

`auto` preserves v1 behaviour (finite series min/max, zero-range padding). When `cases` are
present, the auto domain spans all case series values. A **fixed** domain is stable: changing
parameters or cases changes series values only, never the domain or tick positions. Tick counts
and label formatting remain presentation-only.

### 3.3 `cases`

```json
["baseline", "narrow", "negative"]
```

| Field | Constraint |
| --- | --- |
| allowed on | `line_chart`, `scatter_plot` only |
| document | `simulation` MUST be `null` |
| items | 2–8 unique preset IDs |
| references | every ID must exist in `parameterPresets` |
| budget | `cases × series ≤ 8` per chart; `samples × series × cases ≤ 400` per chart; case points count toward the 4000 total |
| effect | each case evaluates `document parameter defaults + preset.values` in an isolated projection |
| forbidden | step-history charts, simulated documents, bar charts |

The learner's current parameter values are never used as a case base. This makes comparison
reproducible and prevents state leakage.

---

## 4. Field constraints inherited from v1

All v1 fields, limits, expressions, components, diagnostics and numeric rules remain unchanged.
V2 does not relax any v1 constraint. The v2 schema is a copy of v1 plus the additions above; the
v1 schema remains the authority for v1 documents.

---

## 5. Default normalization (v2 only)

V2 applies the v1 registry, plus:

| JSON Pointer | Default |
| --- | --- |
| `/parameterPresets` | `[]` |
| `/components` (line/scatter/bar) `y` | `{"domain":"auto"}` |

Rules are identical to v1: defaults only where absent, never replace explicit `null`, never repair
wrong types. A v1 document is normalized with the v1 registry only.

---

## 6. Semantic validation rules

1. Preset IDs are unique within `parameterPresets` (`duplicate_id`).
2. Every preset key names a declared parameter (`invalid_preset` at the value path).
3. Every preset value passes the same type/range/option checks as `setParameter`; partial presets
   are allowed (`invalid_preset`). An empty preset object is `invalid_preset` at
   `/parameterPresets/p/values`. A value whose JSON primitive is null/object/array is rejected by
   the schema as `invalid_type` at its value path before this semantic rule runs.
4. `auto` axes must not declare `min`/`max`; `fixed` axes must declare both finite bounds. Missing
   fields and wrong types use schema codes; an inverted domain uses `invalid_axis_domain`.
5. Bar fixed domains must include zero (`invalid_axis_domain`).
6. `cases` are rejected on simulated documents and step-history charts (`invalid_case_reference`).
   A bar chart does not declare `cases` in its schema, so a bar `cases` field is
   `unexpected_field`.
7. Every case ID resolves to a preset (`invalid_case_reference`).
8. `cases × series ≤ 8` and `samples × series × cases ≤ 400` per chart
   (`chart_budget_exceeded` at `/.../cases`); the v1 `samples × series ≤ 400` cap still applies at
   `/.../series`; case points count toward the 4000 total (`chart_budget_exceeded` at `""`).
9. All v1 semantic rules still apply.

### 6.1 Diagnostic ownership

| Code | Layer | Path | Meaning |
| --- | --- | --- | --- |
| `incompatible_version_pair` | preflight | `/engineVersion` | schema/engine pair not supported |
| `invalid_axis_domain` | semantic | `/scenes/s/components/c/y` | fixed `min ≥ max`, or bar domain excludes 0 |
| `invalid_preset` | semantic | `/parameterPresets/p/values[/<paramId>]` | empty values, undeclared parameter key, or value incompatible with the declared parameter (range/type/option); `null`/array/object primitive shape is schema `invalid_type` |
| `invalid_case_reference` | semantic | `/scenes/s/components/c/cases` | case on simulation/step chart, or unknown preset |
| `chart_budget_exceeded` | semantic | `/.../cases` or `""` | cases × series > 8, samples × series × cases > 400, or total > 4000 |
| `duplicate_id` | semantic | `/parameterPresets/p/id` | duplicate preset ID |
| `unknown_preset` | runtime | `""` | `applyPreset` called with an unknown ID |
| `invalid_parameter_value` | runtime | `/parameterPresets/p/values/<paramId>` | merged preset value fails at apply time (defensive for unvalidated runtime input) |
| `unexpected_field` | schema | field path | v2 field in a v1 document, or `cases` on a bar chart |
| `limit_exceeded` / `invalid_value` | schema | cases array / item | cases count or duplicate IDs violate schema bounds |

Existing codes and ordering rules apply. Diagnostics remain sorted by path, then code.

---

## 7. Runtime semantics (v2)

### 7.1 `applyPreset(presetId)`

- Unknown ID → `unknown_preset`; no state changes.
- Merge preset values over current parameters.
- Validate the merged values against parameter definitions before mutation.
- Invalid merged values → `invalid_parameter_value`; no mutation.
- Apply atomically, recompute derived once.
- Derived failure → parameters retained, `calculation_error`, state/step/history unchanged, no
  sample; recovery follows the existing parameter lifecycle.
- No step, no history sample.
- During a simulation, state/step/history are preserved (v1 parameter semantics). This is a
  condition switch, not a clean trajectory baseline; UI must offer reset for comparison.

### 7.2 `projectCase(presetId)`

- Unknown ID → `unknown_preset`.
- `projectFromDefaults(overrides)` evaluates **document parameter defaults + overrides** in an
  isolated projection. It never reads the learner's current parameters.
- State is the document state (static documents have literal initials and no updates).
- `projectCase(presetId, overrides?)` is the preset-based form; chart data adds the chart's
  declared `x.parameterId` (not a hard-coded `x`) to `overrides` for each sample.
- Does not read or mutate learner parameters/state/history.
- Used by chart `cases`: each sample uses
  `projectFromDefaults({ ...case.values, [component.x.parameterId]: sampleValue })`.
- Failure returns diagnostics; charts render no fabricated points.

### 7.3 Version dispatch

Runtime entry is separate, like validation:

- The **existing v1 constructor** remains unchanged: it accepts v1 documents and keeps its current
  unsupported-version diagnostics; its API surface is unchanged.
- A **v2 runtime factory** accepts only documents already confirmed as (1,1) or (2,2). It routes
  engineVersion 1 to v1 semantics and engineVersion 2 to v2 semantics. Any other pair fails closed
  with `status: "unsupported_engine"`; it does not infer a version or re-run arbitrary dispatch.
- `applyPreset`/`projectFromDefaults`/`projectCase` are v2 runtime APIs. They are not part of the v1
  runtime surface; calling them on a v1 runtime is API misuse, not a document diagnostic.

---

## 8. Python / TypeScript responsibilities

| Concern | Python | TypeScript |
| --- | --- | --- |
| v1/v2 schema dispatch | Yes | Yes |
| v1/v2 normalization | Yes | Yes |
| preset declaration validation | Yes | Yes |
| axis/case semantic validation | Yes | Yes |
| runtime execute presets/cases | No | Yes |
| golden vectors | validate + normalization | validate + normalization + runtime |

Both sides share the same v2 fixture and produce identical diagnostics for invalid documents.
Chart case values are TypeScript-only (Python does not reimplement numerics), as with v1.

---

## 9. Golden Vectors v2

### 9.1 Location

```text
fixtures/exploration/
  golden-vectors.json                  # v1 fixture
  schema/v1.json                       # v1 review/reference copy
  v2/
    golden-vectors.json                # v2, independent fixtureVersion
    schema/v2.json                     # v2 review/reference copy
    documents/                         # v2 reference documents (fixtures only)
```

Runtime schema copies (implementation, not this design round):

```text
backend/app/domain/exploration/schema/v2.json
frontend/src/runtime/exploration/schema-v2.json
```

Both suites assert each runtime copy parses equal to `fixtures/exploration/v2/schema/v2.json`, as
with v1. The v1 fixture and its `unsupported-version` vector remain unchanged; it stays owned by the
v1 entry. The v2 fixture is owned by the dual entry and includes a `v1Compatibility` category that
runs v1 documents through the dual entry and compares normalized output and non-version diagnostics
with the v1 entry. Each fixture has its own `fixtureVersion`, `schemaVersion`, `engineVersion`.
This two-fixture convention supersedes the single-fixture rule for v2;
`docs/engineering/testing.md` must be updated when implementation starts.

### 9.2 Categories

| Category | Consumers | Contents |
| --- | --- | --- |
| `documents` | Python + TS | valid v2 documents (math presets/cases, physics presets, biology fixed axis) |
| `normalization` | Python + TS | v2 default registry cases |
| `invalidDocuments` | Python + TS | preset, axis, case, budget and version-pair errors with exact codes/paths |
| `versionCompatibility` | Python + TS | (1,1) accepted; (2,2) accepted; mismatched pairs rejected |
| `v1Compatibility` | Python + TS | existing v1 fixtures still validate under v2-aware dispatch |
| `presetApplications` | TS | applyPreset sequences, parameter retention, derived failure/recovery |
| `caseProjections` | TS | static case chart values; proves `projectFromDefaults` + case values + the declared `x.parameterId` override (vector uses a non-`x` name such as `gravity`) |

### 9.3 Rules

- V2 fixture changes bump its own `fixtureVersion`; v1 fixture stays at its current version.
- Errors compare by code/path; numeric values use the v1 tolerance.
- V1 and v2 suites both run; a v2-aware build must not skip v1 tests.
- Invalid vectors must cover: unknown preset parameter, empty preset values, null/wrong primitive
  shape, semantic wrong parameter type/range/option,
  duplicate preset ID, auto axis with bounds, fixed axis missing/inverted bounds, bar axis excluding
  zero, case on simulation/step (`invalid_case_reference`), bar `cases` (`unexpected_field`), unknown case, cases × series > 8,
  samples × series × cases > 400, version-pair mismatch, v2 field in v1, v1 fixture accepted.
- Python consumes validation/normalization/version vectors. TypeScript additionally consumes
  presetApplications and caseProjections; Python does not execute numerics by contract.

---

## 10. Compatibility test matrix

| Test | Expectation |
| --- | --- |
| Existing v1 documents | Valid, normalized with v1 defaults, engine 1 |
| Existing v1 golden vectors | Unchanged and passing through the v1 entry; `unsupported-version` remains schema 2 → `unsupported_schema_version` |
| v1 with `parameterPresets` | `unexpected_field` |
| v1 with chart `y`/`cases` | `unexpected_field` |
| v2 without additions | Valid, normalized with v2 defaults, engine 2 |
| v2 with presets/cases | Valid per semantic rules |
| v2 cases budget | samples × series × cases ≤ 400 and cases × series ≤ 8 |
| v1 document through dual entry | Same normalized output and non-version diagnostics as v1 entry |
| 2/1 through dual entry | `incompatible_version_pair`; v1 entry still `unsupported_schema_version` |
| 3/3 through dual entry | both unsupported errors |
| schema 2 + engine 1 | `incompatible_version_pair` |
| schema 1 + engine 2 | `incompatible_version_pair` |
| schema 3 + engine 3 (dual) | both `unsupported_schema_version` and `unsupported_engine_version` |
| schema 2 + engine 3 (dual) | `unsupported_engine_version` |
| non-integral version (dual) | `invalid_type` from preflight |
| missing version (dual) | `missing_field` from schema |

---

## 11. Examples

### 11.1 Mathematics — presets, fixed axis, cases

Illustrative fragment — not a complete schema-valid document. The full documents are the fixtures.

```json
{
  "schemaVersion": 2,
  "engineVersion": 2,
  "metadata": { "title": "二次函数参数探索" },
  "parameterPresets": [
    { "id": "baseline", "label": "基准", "values": { "a": 1, "b": 0, "c": 0 } },
    { "id": "narrow", "label": "更窄的开口", "values": { "a": 3, "b": 0, "c": 0 } },
    { "id": "negative", "label": "开口向下", "values": { "a": -1, "b": 0, "c": 0 } }
  ],
  "scenes": [
    {
      "id": "main",
      "components": [
        {
          "id": "chart_y",
          "type": "line_chart",
          "y": { "domain": "fixed", "min": -110, "max": 110 },
          "cases": ["baseline", "narrow", "negative"],
          "x": { "kind": "parameter", "parameterId": "x", "samples": 101 },
          "series": [{ "label": "y", "expression": { "type": "variable", "id": "y" } }]
        }
      ]
    }
  ],
  "simulation": null
}
```


### 11.2 Physics — presets, no cases

Illustrative fragment — body otherwise matches the v1 physics document.

```json
{
  "schemaVersion": 2,
  "engineVersion": 2,
  "parameterPresets": [
    { "id": "earth", "label": "地球", "values": { "gravity": 9.8 } },
    { "id": "moon", "label": "月球", "values": { "gravity": 1.6 } }
  ],
  "simulation": { "dt": 0.1, "maxSteps": 1000 }
}
```

Pending body context matches v1. `cases` is forbidden because the document simulates.

### 11.3 Biology — presets and fixed bar axis

Illustrative fragment — body otherwise matches the v1 biology document.

```json
{
  "schemaVersion": 2,
  "engineVersion": 2,
  "parameterPresets": [
    { "id": "low", "label": "低通透性", "values": { "permeability": 0.1 } },
    { "id": "baseline", "label": "基准", "values": { "permeability": 0.4 } },
    { "id": "high", "label": "高通透性", "values": { "permeability": 0.8 } }
  ],
  "scenes": [
    {
      "id": "main",
      "components": [
        {
          "id": "bar_flux",
          "type": "bar_chart",
          "y": { "domain": "fixed", "min": 0, "max": 10 }
        }
      ]
    }
  ]
}
```

---

## 12. Diagnostics and normalization examples

- `{"schemaVersion":2,"engineVersion":1}` → `incompatible_version_pair` at `/engineVersion`.
- Auto axis with `min` → `invalid_value` at `/.../y` (schema keyword mapping), not
  `invalid_axis_domain`.
- Fixed axis missing `min` → `missing_field` at `/.../y/min`.
- In a complete valid v2 document, `parameterPresets[0].values = {"missing": 1}` →
  `invalid_preset` at `/parameterPresets/0/values/missing`.
- In a complete valid v2 document, `parameterPresets[0].values = {}` → `invalid_preset` at
  `/parameterPresets/0/values`.
- `parameterPresets[0].values = {"a": null}` → schema `invalid_type` at
  `/parameterPresets/0/values/a`; the structural layer stops before semantic `invalid_preset`.
- Fixed axis `min ≥ max` → `invalid_axis_domain` at `/scenes/0/components/0/y`.
- Bar fixed `min > 0` or `max < 0` → `invalid_axis_domain`.
- `2/1` through the v1 entry → `unsupported_schema_version`; through the dual entry →
  `incompatible_version_pair`.
- `3/3` through the dual entry → both `unsupported_schema_version` and `unsupported_engine_version`.
- Case on simulated document → `invalid_case_reference` at `/.../cases`.
- Bar chart with `cases` → `unexpected_field` at `/.../cases`.
- 8 series × 2 cases = 16 > 8 → `chart_budget_exceeded` at `/.../cases`.
- 4 series × 2 cases × 101 samples = 808 > 400 → `chart_budget_exceeded` at `/.../cases`; the v1
  4 × 101 = 404 > 400 series cap may also appear at `/.../series`.

---

## 13. Risks and open items

1. **V2 schema copy drift** — v2 is a full copy of v1 plus additions. Any v1 fix must be mirrored;
   the v1 compatibility suite and schema diff review are the guard.
2. **Engine pairing strictness** — rejecting (1,2)/(2,1) avoids ambiguity but forces explicit
   upgrades. Accepted.
3. **Case semantics** — static only; users may expect trajectory comparison. UI must label it
   "static comparison" and keep multi-run Future.
4. **Preset partiality** — condition switching merges over current values; cases use defaults.
   This asymmetry is intentional and must be documented in UI copy.
5. **Fixture split** — two fixture files/versions; both suites must run in CI. A v2-only run that
   skips v1 is a defect.
6. **Two-entry drift** — v1 and dual entries share the pipeline but differ in version preflight and
   schema/default selection. The v1Compatibility suite and parity tests are the guard.
7. **No implementation yet** — no validator/runtime change, no schema fixture wiring, no tests.

Design decisions accepted in [OpenSpec task 0.6](../../openspec/changes/lab-interaction-and-visualization/tasks.md).

- The two-entry boundary and the v2 shape/version pair policy.
- Preset partiality + case defaults semantics.
- Separate v2 fixture and v1 compatibility requirement.
- Static-only cases (no simulated trajectories).
- Diagnostic ownership table.
