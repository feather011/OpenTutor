# Phase 2B Increment 2 — Code Review Record

Scope: Simulation Runtime (`frontend/src/runtime/exploration/{simulation.ts,simulation.test.ts,index.ts}`, fixture `simulations`, docs/tasks).
Baseline: HEAD `008021c`; unrelated uncommitted workspace changes excluded.
Method: project `code-review` skill, Standards and Spec axes in parallel sub-agents.

## Standards findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| Runtime hard-coded schema/engine version `1` instead of shared `limits.ts` constants | Hard | Fixed: imports `SUPPORTED_SCHEMA_VERSION` / `SUPPORTED_ENGINE_VERSION` |
| `unsupported_engine` rejection rebuilt four times with drifted codes/paths | Hard | Fixed: one `unsupportedDiagnostic()` + `rejected()` path |
| Fixture README/testing docs stale (no `simulations`, version 3, test mapping) | Hard | Fixed |
| Test treated `stepIndex` as history array index | Judgment | Fixed: lookup by `stepIndex` (trim-safe) |
| Unsupported-engine test built a fake document from runtime output | Judgment | Fixed: mutates the real document's `engineVersion` |
| `initialType` misleading name; duplicated pointer computation | Judgment | Fixed: `valueType`, single pointer |
| Recompute/settle block duplicated between `setParameter` and `reset` | Judgment | Accepted: status/history/step-0 semantics differ; extraction would hide the contract distinction |
| `stepLimitReached()` vs inline `advance()` check | Judgment | Accepted: helper expresses status; advance needs the raw comparison |
| Snapshot fields rebuilt in `sample()` / `getHistory()` / `RuntimeOutput` | Judgment | Accepted: output and history are separate public shapes |
| `closeEnough` repeated in test files | Judgment | Accepted: test-only tolerance helper; a shared test util is not worth a new module yet |
| Golden simulations and unit fixtures restate some expectations | Judgment | Accepted: two independent layers (shared vector + runtime unit) is intentional |

## Spec findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| Shared fixture did not assert the rejected step's intermediate status/state/history | Important | Fixed: `initialExpect` + per-operation `operationChecks`; failure vectors now assert `calculation_error`, unchanged step/state/history and error code |
| No vector for reset after a parameter change | Important | Fixed: `reset-keeps-parameters` proves parameters survive reset and step 0 uses them |
| No vector for `state.update` reading pre-step derived values | Important | Fixed: `update-uses-prestep-derived` (step 1 uses d=6, after k→4 step 2 uses d=12) |
| `play()` during `calculation_error` untested | Minor | Fixed: unit test; `play()` remains a no-op unless status is `ok` |
| `simulation_missing` (semantic code) used for a runtime command | Important | Fixed: stepping a document without simulation is now a no-op rejection with no diagnostic; UI will not expose step controls |
| Parameter-induced calculation error left `isPlaying()` true until next frame | Important | Fixed: `setParameter` pauses scheduling before entering `calculation_error` |
| `step_limit` code never appears in `errors` | Minor | Accepted: the contract expresses reaching the limit through `status: "step_limit"`; no error entry is required |
| `operations`/`kind` fixture dialect differs from the contract's `steps`/`changeParameters` example | Minor | Accepted and documented: `operations` is a superset needed for failure/recovery intermediates; `steps`/`changeParameters` remain shorthand semantics |
| Public `subscribe`/`emit` not explicitly requested | Minor | Accepted: `play()` is asynchronous; the preview host needs a notification seam without polling. No generic event bus was introduced |
| Runtime defensively re-detects `dependency_cycle` / `state_update_type_mismatch` | Minor | Accepted: runtime may receive an unvalidated document; it must fail closed rather than execute invalid expressions |

## Result

All Important/Hard findings were fixed and re-tested. Remaining items are accepted judgement calls recorded above; none blocks Increment 2.
