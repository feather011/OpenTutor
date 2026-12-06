# Tasks

> **Cancelled on 2026-12-03 by product decision.** The remaining v2 runtime and UI tasks are intentionally not pursued. This change and its frozen contract are retained as historical design records, not active product scope. Reopen only through a new explicit product decision.

## 0. Design round

- [x] 0.1 Inventory implemented vs design-only Lab capabilities and record the gaps.
- [x] 0.2 Write the interaction/visualization specification and v2 contract/schema.
- [x] 0.3 Write proposal, capability spec, design and tasks for `exploration-interaction`.
- [x] 0.4 Record Existing / Extension / Future labels, risks, budget/diagnostic ownership and the confirmed two-entry boundary.
- [x] 0.5 Run Standards + Spec double-axis reviews and record findings in `.scratch/lab-interaction-and-visualization/design-review.md`.
- [x] 0.6 Human acceptance of the v2 design and the version/diagnostic boundary (2026-11-27).

> Tasks in groups 1–5 are **future implementation checks**. They are not executed or accepted by
> the design-only round; the design round ends at 0.6. Keep this change active until the accepted
> implementation increments are complete.

## 1. V2 contract, schema and fixtures

- [x] 1.1 Review the v2 contract/schema (`docs/architecture/interactive-exploration-lab-v2-contract.md`, `docs/architecture/schemas/exploration-v2.schema.json`) and verify the frozen v1 contract is untouched.
- [x] 1.2 Copy the v2 schema into `fixtures/exploration/v2/schema/v2.json`, the backend package and the frontend runtime; verify schema-copy parity and byte/parsed equality.
- [x] 1.3 Add a separate dual entry while keeping the v1 entry frozen; expose supported version sets {1,2}; verify v1 entry diagnostics and Golden Vectors remain unchanged.
- [x] 1.4 Implement the dual preflight: non-integral → `invalid_type`; collect unsupported schema/engine; only check the pair when both are individually supported; missing schema uses the structural layer; verify 3/3, 2/1, 1/2, missing and non-integral cases.
- [x] 1.5 Add v2 normalization (presets `[]`, chart `y` auto; no `cases` default) and normalized-schema revalidation; verify Python/TS parity.
- [x] 1.6 Add v2 schema dispatch, semantic rules and diagnostics (`incompatible_version_pair`, `invalid_axis_domain`, `invalid_preset`, `invalid_case_reference`); reuse `duplicate_id`, `invalid_parameter_value`, `chart_budget_exceeded`, schema shape codes.
- [x] 1.7 Add v2 validation Golden Vectors under `fixtures/exploration/v2/` (documents, normalization, invalid, version pairs, v1Compatibility); bump only the v2 fixture version. Runtime preset/case vectors remain in tasks 3.4/4.4.
- [x] 1.8 Add v1-compatibility tests: valid v1 documents through the dual entry match v1 normalized output and non-version diagnostics; also cover oversized malformed input, nesting-limit with unknown versions, and structural/semantic failing (1,1) documents; v1 fixture and its `unsupported-version` vector stay unchanged.
- [ ] 1.9 (Deferred to the preset/case runtime increment) Preserve the v1 Runtime constructor/API and add a v2 factory that accepts only confirmed pairs; a factory that ignores v2 presets/cases must not be exposed.

## 2. Fixed and automatic charts

- [ ] 2.1 Implement `y.domain: auto|fixed` with v1-compatible auto behaviour; verify zero-range padding, fixed bounds, bar includes zero, `invalid_axis_domain`, and that a fixed domain/ticks do not change when parameters change.
- [ ] 2.2 Render fixed/auto axes and verify chart tests cover both modes without changing Runtime values.

## 3. Parameter presets

- [ ] 3.1 Add preset declaration validation (partial values, declared parameters, types/ranges/options, unique IDs) and verify `invalid_preset`/`duplicate_id` paths.
- [ ] 3.2 Add atomic `applyPreset` (merge, validate, one recompute) with no auto-application on load; verify all-or-nothing rejection and error lifecycle.
- [ ] 3.3 Add preset controls to the renderer; verify condition switching, mid-simulation preservation/reset guidance and no history append.
- [ ] 3.4 Add TypeScript runtime vectors for preset application, derived failure and recovery.

## 4. Static case comparison

- [ ] 4.1 Add `projectFromDefaults(overrides)` to the Runtime; verify it reads document defaults, not learner parameters.
- [ ] 4.2 Implement chart `cases` for static line/scatter: defaults + case + swept sample, labels and no user-parameter mutation; verify values against vectors.
- [ ] 4.3 Add semantic checks for step/simulated cases (`invalid_case_reference`), bar `cases` (`unexpected_field`), unknown cases and budgets (`cases × series ≤ 8`, `samples × series × cases ≤ 400`, total 4000).
- [ ] 4.4 Add TypeScript case-projection vectors using a non-`x` parameter name (e.g. `gravity`) and browser tests for the math/biology examples.

## 5. Integration and acceptance

- [ ] 5.1 Run full frontend/backend tests, static checks and production build; verify v1 and v2 entries/fixtures both execute.
- [ ] 5.2 Run Playwright for presets, fixed axes and static cases; verify console/API/AgentScope cleanliness.
- [ ] 5.3 Update architecture/testing docs and record verification evidence under `.scratch/lab-interaction-and-visualization/`.
- [ ] 5.4 Human acceptance of the implemented v2 extension.

## Workflow follow-up

- Archive only after the v2 implementation increments are accepted; do not archive the design-only round as if v2 were implemented.
- Future interaction features (zoom/pan, playback speed, history inspection, teaching intent, multi-run simulation comparison) remain in `docs/architecture/interactive-exploration-lab-interaction-spec.md` and require separate changes.
