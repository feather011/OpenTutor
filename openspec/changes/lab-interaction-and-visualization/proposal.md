# Proposal

## Why

The Phase 2B engine has a frozen v1 document/runtime contract. The next interaction needs are
concrete and small: one-click parameter presets, fixed/automatic y-axis ranges, static case
comparison, and a way to add these without changing v1 documents or diagnostics. Defining a v2
contract now prevents ad-hoc per-experiment UI and makes the Python/TypeScript compatibility rules
explicit before implementation.

## What Changes

- Define an additive `schemaVersion: 2` / `engineVersion: 2` document contract with full JSON
  structure, field constraints, semantic rules and diagnostic ownership.
- Add `parameterPresets` (partial, atomic, no automatic load application).
- Add chart `y` domains (`auto` / `fixed`, with bar zero rules).
- Add chart `cases` for static line/scatter comparison using a defaults-based projection and
  per-sample overrides.
- Keep the existing v1 entry frozen; introduce a separate dual entry that accepts (1,1)/(2,2),
  routes (1,1) through the v1 pipeline, collects version errors (including both for 3/3) and only
  checks the pair when both versions are individually supported.
- Define v2 Golden Vectors, schema copies, dual-entry version tests and v1 compatibility parity.
- Sync OpenSpec and ADR 0002.
- No v1 document, v1 Golden Vector or frozen Phase 1 Contract changes.
- Do not implement Runtime, database, API, Mentor, AgentScope or UI changes in this change.
- Future interaction features (zoom/pan, playback speed, history inspection, teaching intent,
  multi-run simulation comparison) remain documented in the interaction specification but are not
  part of this change.

## Capabilities

### New Capabilities

- `exploration-interaction`: the v2 declarative interaction extension — version entries, parameter
  presets, fixed/auto axes, static case comparison, diagnostics, budgets and compatibility.

### Modified Capabilities

None. V1 execution requirements remain in the existing `interactive-exploration-lab` change.

## Impact

- Design: `docs/architecture/interactive-exploration-lab-v2-contract.md`,
  `docs/architecture/schemas/exploration-v2.schema.json`,
  `docs/architecture/interactive-exploration-lab-interaction-spec.md`.
- Decisions: `docs/adr/0002-lab-interaction-extension-boundaries.md`; terminology: `GLOSSARY.md`.
- Future implementation: frontend/backend validators, Runtime projections, chart renderer,
  `fixtures/exploration/v2/`, tests and docs. No backend API/database changes.
- No new dependencies.
- No change to `/lab`, Mentor, identity, credentials or persistence.

## Dependency and archive order

- This change depends on the base `interactive-exploration-lab` Runtime/Renderer.
- The design-only round ends at task 0.6; implementation is a later apply phase.
- If implemented, archive only after the base Lab increments and this change's implementation tasks
  are accepted. Do not archive unfinished changes.
