# Exploration Fixtures (Phase 1)

Shared, versioned fixtures for the Interactive Exploration Lab document contract
(`docs/architecture/interactive-exploration-lab-phase1-contract.md`). Both the Python validator
and the TypeScript runtime read these files; the fixture is reviewed like code.

## Layout

- `schema/v1.json` — machine-readable JSON Schema v1, the v1 review copy. Runtime copies:
  - `backend/app/domain/exploration/schema/v1.json`
  - `frontend/src/runtime/exploration/schema-v1.json`

  Both test suites assert their runtime copy is byte-for-byte equivalent (parsed JSON equality)
  to this file. Edit all three together, or update the review copy first and copy it over.

- `documents/` — the three reference experiments (mathematics, physics, biology). They must pass
  both validators and are also the future preview/template source.

- `v2/` — additive DSL v2 validation fixtures:
  - `schema/v2.json` (fixture mirror; review copy is `docs/architecture/schemas/exploration-v2.schema.json`;
    runtime copies in backend/frontend);
  - `documents/` (three complete v2 examples);
  - `golden-vectors.json` (independent `fixtureVersion: 1`, `schemaVersion: 2`,
    `engineVersion: 2`, including `v1Compatibility` and version-pair vectors).

- `golden-vectors.json` (v1) — `fixtureVersion`, `schemaVersion`, `engineVersion` plus:
  - `documents`: reference documents that must validate;
  - `normalization`: raw input → exact normalized document, covering every row of the contract's
    default registry;
  - `invalidBase` + `invalidDocuments`: a minimal valid document and per-case `set`/`remove`
    JSON-Pointer mutations with the exact expected `code`/`path` list;
  - `rawJson`: strict parser cases (duplicate key, malformed text, trailing comma, comments);
  - `diagnostics`: full sorted diagnostic ordering;
  - `expressions`: AST evaluation cases (`expression`, `context`, optional `allowDt`, then
    `value` or `error.code`/`error.path`). Numbers compare with the contract tolerance.
  - `simulations`: documents (by `path` or inline `document`) plus a command sequence
    (`operations`: `step`, `setParameter`, `reset`) and either final `expect`, `initialExpect`
    or per-operation `operationChecks`. This is a superset of the contract's `steps` /
    `changeParameters` shorthand, used where failure/recovery intermediates must be asserted.

## Rules

- Both suites fail when `schemaVersion`/`engineVersion` do not match the runtime.
- Any vector change bumps `fixtureVersion` and is called out in the change record. Version 2 added
  the `expressions` category and expression error paths; version 3 added `simulations`
  (step/parameter/reset sequences, atomic-failure checks and history snapshots).
- Document errors compare by `code` and `path` (plus `details` where specified); expression errors
  compare by `code` and their expression-relative `path` when provided. Messages are not part of
  the contract.
- Expected numbers are compared numerically; runtime tests use the contract tolerance (`1e-9`).
- Keep fixtures out of production runtime code. The development-only `/dev/exploration` route may
  import the reference documents directly; that route is excluded from production builds. Test
  suites continue to read the fixture files from disk.
- V1 fixtures are owned by the frozen v1 entry and are not rewritten for v2. V2 fixtures are owned
  by the dual entry; the v2 schema has copies under `fixtures/exploration/v2/schema/`,
  `backend/app/domain/exploration/schema/v2.json` and
  `frontend/src/runtime/exploration/schema-v2.json`. Both suites assert parsed equality with the
  review copy in `docs/architecture/schemas/`.

## Commands

```bash
# backend
cd backend
uv run pytest tests/test_exploration_schema.py

# frontend
cd frontend
npm test -- src/runtime/exploration/validator.test.ts
```
