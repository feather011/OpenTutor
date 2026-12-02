# Phase 2B Increment 1 — Code Review Record

Scope: AST Evaluator (`frontend/src/runtime/exploration/{evaluator.ts,evaluator.test.ts,expression-spec.ts,limits.ts,index.ts,validator.ts}`, fixture `expressions`, docs/tasks).
Baseline: HEAD `008021c`; unrelated uncommitted workspace changes excluded.
Method: project `code-review` skill, Standards and Spec axes in parallel sub-agents.

## Standards findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| `fixtureVersion` not bumped after adding 55 expression vectors | Hard | Fixed: bumped to `2`; README and change record note it |
| Fixture README did not document `expressions` / `context` / `allowDt` | Hard | Fixed: category and error-comparison rules updated |
| Evaluator suite did not assert fixture schema/engine versions | Hard | Fixed: added version guard test |
| `docs/engineering/testing.md` missing evaluator test mapping/scope | Hard | Fixed: added commands and module-table row |
| `tasks.md` 2.11 unchecked while implemented | Hard | Fixed after verification |
| Duplicated AST child walk in validator/evaluator | Smell | Fixed: shared `expressionChildren` |
| Function whitelist split across schema/arity/validator/evaluator | Smell | Accepted: schema enum, arity table, type rule and numeric semantics are distinct responsibilities; all functions return number |
| `(variables, allowDt, path)` threaded through recursion | Smell | Accepted: path changes per recursion; bundling would add indirection |
| Diagnostic codes typed as bare `string` | Smell | Deferred: broader 2A-wide typing decision, not Increment 1 |
| `index.ts` relayed constants through `validator.ts` | Smell | Fixed: constants now exported directly from `limits.ts` |

## Spec findings and disposition

| Finding | Severity | Disposition |
| --- | --- | --- |
| Prototype-chain bypass: `constructor` / `toString` / `__proto__` passed the function whitelist and could throw `TypeError` | Important | Fixed: `Object.hasOwn(FUNCTION_ARITIES, name)` in evaluator and validator; tests added for four prototype names |
| Unary type error reported at operator path instead of operand | Minor | Fixed: `neg`/`not` now report `/operand` |
| `fixtureVersion` not bumped | Hard | Fixed (see above) |
| `dt` could be declared as a variable, contradicting the reserved identifier rule | Important | Fixed: both validators emit `invalid_id` for declared `dt`; golden vector added |
| Expression error vectors had no `path` | Minor | Fixed: every expression error now carries an expression-relative path; test asserts it |
| Limit tests only proved rejection, not the exact boundary | Minor | Fixed: exact depth-20 and 200-node acceptance tests added |
| Scope creep | None | — |

## Result

All accepted findings were fixed and re-tested. Remaining accepted/deferred items are judgement calls recorded above; none blocks Increment 1.
