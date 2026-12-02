# DSL v2 Increment 1 — Verification Report (2026-11-27)

Scope: contract landing, schema copies, dual validation entry, v2 normalization/semantics/diagnostics,
v2 Golden Vectors and v1 compatibility. No Runtime/UI execution.

## Implemented

- `fixtures/exploration/v2/`:
  - `schema/v2.json`, three complete v2 documents, `golden-vectors.json`.
- Schema copies: docs review copy, fixture, backend package, frontend runtime; parsed-equal and same
  SHA-256.
- Python dual validation entry: `validate_dual_document` / `validate_dual_text`.
  - Version preflight: collect unsupported schema/engine, pair check only when both supported,
    missing engine routed to the selected v1/v2 schema, missing schema structural report.
  - v2 normalization: presets `[]`, chart `y` auto; no `cases` default.
  - v2 semantic checks: presets, axes, static cases and case budgets.
  - v1 entry `validate_document` / `validate_text` unchanged.
- TypeScript dual entry: `validateDualDocument` / `validateDualText`, v2 normalizer, version-aware
  schema compilation and semantic checks; v1 functions unchanged.
- v1 compatibility tests compare documents, normalization, non-version invalid documents, raw JSON
  and early limits through both entries.

## Verified commands

Backend:

```bash
uv run pytest tests/test_exploration_v2_schema.py -q        # 80 passed
uv run pytest -q                                             # 598 passed
uv run ruff check . && uv run ruff format --check .
uv run mypy app tests
```

Frontend:

```bash
npm test -- src/runtime/exploration/v2-validator.test.ts     # 82 passed
npm test                                                     # 47 files / 885 tests
npm run lint
npm run typecheck
npm run build
```

Other:

```bash
openspec validate lab-interaction-and-visualization --strict  # valid
openspec validate --all --strict                              # 16 passed / 0 failed
```

## Deferred / not verified

- v2 Runtime factory, `applyPreset`, `projectFromDefaults`, fixed-axis rendering, `cases` chart
  rendering and v2 browser E2E are not implemented (tasks 1.9, 3.x, 4.x).
- Preset/case runtime Golden Vectors (`presetApplications`, `caseProjections`) are deferred to those
  increments; the v2 fixture marks them deferred.
- No production API/database/Mentor/AgentScope changes.
- Not committed/pushed/merged.
