# Phase 2B Increment 4 — Code Review Record

Scope: development preview host `/dev/exploration`, three shared fixture experiments, browser E2E.
Baseline: HEAD `008021c`; unrelated uncommitted workspace changes excluded.
Method: project `code-review` skill, Standards and Spec axes in parallel sub-agents.

## Standards findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| Diagnostics panel only rendered when `document === null`, dropping semantic diagnostics | Hard | Fixed: gate is `!validation.valid \|\| document === null`; invalid documents do not render |
| Preview read copied documents instead of fixtures | Hard | Fixed: dev route imports `fixtures/exploration/documents/*.json` directly (dev-only chunk); copies removed |
| Testing/E2E docs stale; no increment record | Hard | Fixed: testing.md, e2e/README.md, design §19, tasks 2.14/2.15 and this record updated |
| Duplicated output/playing refresh logic in preview hook | Judgment | Fixed: Runtime now emits on `play`/`pause`; page hook no longer needs `refresh()` |
| `SOURCE_STATUS_LABELS` lost exhaustiveness and hid missing labels | Judgment | Fixed: typed by `Metadata['sourceStatus']`; fallback removed |
| Assumption/limitation sections duplicated | Smell | Fixed: `BulletSection` |
| Weak test name/assertion (“without product persistence”) | Judgment | Fixed: renamed; asserts runtime controls/status |
| E2E test names in English while siblings are Chinese | Judgment | Fixed |
| `waitForTimeout` for pause assertion | Judgment | Fixed: after pause, manual step must advance exactly one step |
| New dev route bypassed `lazyPage` helper | Judgment | Fixed |
| `validation.document as unknown as ExplorationDocument` cast | Judgment | Accepted: the 2A validator deliberately returns a JSON object; introducing a second document type at this seam would duplicate the schema contract |
| Toolbar receives `output`/`playing` separately | Judgment | Accepted: two fields are the actual UI inputs; bundling adds indirection |
| `maxStepsPerFrame: 2` is not the default 50 | Scope note | Accepted: contract allows ≤50; preview lowers it so play/pause is observable. Documented |

## Spec findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| Semantic diagnostics silently ignored | Important | Fixed (see above) |
| Documents not loaded from fixtures as §8 requires | Important | Fixed: direct dev-only fixture imports; parity copies deleted |
| No proof that the preview is independent of AgentScope / makes no API calls | Important | Fixed: E2E records `/api` and `agentscope` requests and asserts none |
| 2.14 units/source-status coverage partial | Minor | Fixed: unit tests assert `m/s`, assumptions, and `维护模板` source status |
| Host acceptance “play stops at maxSteps” untested | Important | Fixed: browser E2E plays to `step_limit`, asserts disabled step/play and reset recovery |
| Host acceptance “invalid parameter update” untested in browser | Minor | Accepted: native range/select constrain input, so this is unreachable through UI; Runtime command tests cover `invalid_parameter_value` |
| Tracking docs stale | Important | Fixed |
| Browser evidence predates code | Important | Fixed: E2E rerun after final changes, `--repeat-each=2` (10/10) |
| Narrow-viewport overflow check measured `documentElement`, not the scroll container | Minor | Fixed: measures `[data-testid=exploration-preview-scroll]` |
| `maxStepsPerFrame: 2` unrecorded | Minor | Fixed: documented in design/verification |

## Result

All Important/Hard findings were fixed and re-verified in Chromium. Remaining items are accepted judgement calls; none blocks Increment 4.
