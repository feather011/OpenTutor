# ADR 0002 — Lab Interaction Extension Boundaries

- Status: Accepted (design only, 2026-11-27)
- Date: 2026-11-27
- Related: `docs/architecture/interactive-exploration-lab-interaction-spec.md`,
  `docs/architecture/interactive-exploration-lab-v2-contract.md`,
  `docs/architecture/schemas/exploration-v2.schema.json`,
  `openspec/changes/lab-interaction-and-visualization/`,
  `openspec/changes/interactive-exploration-lab/`,
  `docs/architecture/interactive-exploration-lab-phase1-contract.md`

## Context

Phase 2B has a deterministic Runtime, 10 controlled components and a development preview, but the
interaction surface is minimal. Adding axes, zoom, presets, comparison, playback speed, history
inspection and an intent layer can easily change execution semantics, persistence expectations or
the frozen v1 contract. The project needs one explicit boundary before implementation.

## Decision

1. **Keep v1 entry frozen; use additive v2 through a separate entry.** New document fields
   (`parameterPresets`, chart `y.domain`, chart `cases`) require `schemaVersion: 2`. V2 documents
   declare `engineVersion: 2` because batch preset application and static case projection are new
   runtime semantics. The existing v1 entry keeps its diagnostics and Golden Vectors unchanged.
   A future dual entry accepts (1,1)/(2,2), routes (1,1) through the v1 pipeline, collects both
   unsupported version errors (including 3/3), and only checks the version pair when both versions
   are individually supported. A valid v1 document through the dual entry must match the v1 entry's
   normalized output and non-version diagnostics. Runtime follows the same split: the v1 constructor
   and API are unchanged; a v2 factory accepts only confirmed pairs and otherwise fails closed.
2. **Axis configuration is document state; zoom/pan is view state.** Fixed/auto y-domain is
   reproducible and validated. Zoom/pan is ephemeral renderer state, is never written into runtime
   state/snapshots, resets on document change and never changes experiment values.
3. **Comparison is split.** Live static case overlay uses `parameterPresets` + chart `cases`,
   evaluating document parameter defaults plus case values plus the swept sample through a
   defaults-based projection API (`projectFromDefaults`). Simulated trajectory comparison remains
   Future and requires independent run histories. Persisted snapshot comparison remains owned by the
   base `interactive-exploration-lab` capability. Case samples use the chart's declared
   `x.parameterId` as the override key. Case and sample budgets multiply: cases × series ≤ 8 and
   samples × series × cases ≤ 400.
4. **Presets are partial and atomic.** Applying a preset merges its values over current parameters,
   validates the merged set, applies once and recomputes derived values once. Chart cases use
   document defaults, not the learner’s current values. Applying a preset mid-simulation preserves
   state/history per v1 parameter semantics; a clean trajectory comparison requires reset.
5. **View/process extensions do not mutate execution.** Playback speed changes only the configured
   `maxStepsPerFrame` — a runtime scheduling constant whose default is 50 and which instances may
   configure (the dev preview uses 2). History inspection is read-only. Mutating seek/back-step is
   Future.
6. **Teaching intent is a proposal pipeline.** Intent recognition produces structured intent,
   pattern candidates, clarifications and a validated draft; it never auto-publishes or auto-runs
   and never emits code. AI intent recognition is Future; the contract is defined now.

## Consequences

Positive:

- V1 experiments and fixtures keep working unchanged.
- Comparison cannot accidentally claim multi-run semantics.
- View state cannot pollute snapshots or replay determinism.
- The interaction vocabulary is shared by authoring, Runtime, renderer and future AI.

Costs:

- A separate v2 contract/schema/golden-vector round is required before implementation.
- Static case comparison has deliberate limits (static documents only; line/scatter only;
  cases × series ≤ 8).
- Zoom/pan is not persisted; saved snapshots will not restore the learner’s view.
- The implementation scope is split into P0/P1 increments and Future items.
