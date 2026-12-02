# DSL v2 Increment 1 — Implementation Review

Scope: schema copies, dual validation entry, v2 normalization/semantics/diagnostics, v2 fixtures and
v1 compatibility. Runtime execution is not in this increment.

## Standards findings addressed

- Added v2 fixture header assertions (`fixtureVersion/schemaVersion/engineVersion`).
- Fixed Python type contracts: `YAxis.min/max` optional; `ParameterPreset` required fields;
  updated v1/v2 docstrings.
- Updated testing docs: v2 test commands, four schema copies, module/test table rows.
- Removed an unreachable TS `cases.length === 0` branch; absent cases now return without semantic
  checks.
- Added coverage for double chart budget diagnostics, missing engine, v1-with-v2-field, array/wrong
  type/enum preset values and missing fixed bounds.
- Accepted/recorded: duplicated pipeline stage runner, ContextVar schema-version context, duplicated
  test fixture helpers. These are maintainability risks for later refactors, not blockers.

## Spec findings addressed

- **Critical dispatch bug**: schemaVersion 1 with missing engineVersion was routed to the v2 schema.
  Both entries now route any schemaVersion 1 document through the frozen v1 pipeline, so the v1
  schema reports the missing engine field.
- **Unknown-case path**: implementation now uses `/scenes/.../cases` as the frozen contract's
  diagnostic ownership table requires; golden vectors and both suites updated.
- **Missing vectors**: added v1-with-v2-field, missing-engine, accepted (1,1)/(2,2), fixed-axis
  missing bounds, array/wrong-type/enum preset values, and dual budget diagnostics.
- **Task accuracy**: removed runtime `unknown_preset` from task 1.6; runtime factory/preset/case
  execution remain deferred (task 1.9 and groups 3/4).
- v1 entry diagnostics/Golden Vectors unchanged; v1 compatibility parity covers valid, normalization,
  structural/semantic invalid, raw JSON and early limit cases.
- No runtime/database/API/Mentor/AgentScope changes.

## Verification

- Python v2 suite 80 passed; full backend 598 passed; Ruff/format/mypy pass.
- TypeScript v2 suite 82 passed; full frontend 885 passed; ESLint/typecheck/build pass.
- Four v2 schema copies share SHA-256
  `fa4076868aca786dd389a9e395cae332ce8aa486930b6ebc14c5320eea22127c`.
- OpenSpec targeted + all strict: 16 passed / 0 failed.
