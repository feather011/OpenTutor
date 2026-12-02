# Tasks

## 0. Design and approval

- [x] 0.1 Write proposal, capability spec, design, tasks and the browser acceptance script.
- [x] 0.2 Human review of the data model, plan projection and acceptance script before implementation.

## 1. Data model and migration

- [x] 1.1 Add `0020_question_bank` with `question_bank_items`, `review_items` and `question_bank_attempts` (uniques, indexes, original-answer columns); verify SQLite upgrade/downgrade and update the Lab migration handoff to 0021/0022.

## 2. Collection and bank reads

- [x] 2.1 Add the idempotent favorite endpoint with completed/incorrect/ownership checks and snapshot storage including the original wrong selection/time; verify correct-answer rejection, foreign 404, repeat and concurrent duplicates.
- [x] 2.2 Add bank list/detail reads with project filtering and source sanitization against current links; verify removed-source hiding and foreign project 404.

## 3. Review scheduling and plan

- [x] 3.1 Add idempotent review creation and explicit reschedule; verify repeat add keeps the adjusted date and foreign access is 404.
- [x] 3.2 Add `reviewEntries` to the plan range response; verify range filtering, unchanged task summary, and explicit deletion in the existing project/assessment transactions (attempts → review → items; null references on assessment delete), asserting no residual rows.

## 4. Practice

- [x] 4.1 Extract the single-choice grading rule into a shared helper and use it from assessment submission; verify existing grading tests unchanged.
- [x] 4.2 Add practice attempt submission with option validation; verify independent attempts, original assessment unchanged, invalid option rejected.
- [x] 4.3 Return attempts with the bank item; hide answer/explanation/sources until the first attempt, then show the original wrong answer separately from numbered attempts; verify source availability after detaching the resource.

## 5. Frontend

- [x] 5.1 Add the result-page favorite action for incorrect questions with collected state and error feedback.
- [x] 5.2 Add the question-bank page (project filter, loading/empty/error, add-to-review, reschedule, open practice).
- [x] 5.3 Add the practice page with attempt history, explanation and source cards; verify refresh restores everything.
- [x] 5.4 Add the review section to the study plan and link it to practice without changing task sections.

## 6. Security, regression and acceptance

- [x] 6.1 Cover ownership on every bank/review/attempt path plus cross-project filters.
- [x] 6.2 Run full backend/frontend suites, static checks and build; verify assessment grading/result regressions.
- [x] 6.3 Run `frontend/e2e/question-bank.spec.ts` (remove its `test.fixme` markers), with API assertions for duplicate ids, a pre-review plan-summary baseline and first-wrong/second-correct practice, and record evidence under `.scratch/question-bank-and-review/`.
- [x] 6.4 Human acceptance of the full collect → review → practise → compare loop. Evidence: `.scratch/question-bank-and-review/implementation-log.md` (browser loop), `frontend/e2e/question-bank.spec.ts` (2 passed), `.scratch/question-bank-and-review/pg_verification.py` (PostgreSQL 18 concurrency/deletion checks, 9 PASS).

## Acceptance cases

| # | Case | Setup | Expected |
| --- | --- | --- | --- |
| 1 | Favorite a wrong question | Complete an assessment, answer one question incorrectly | One bank item with snapshot and sources; second favorite returns the same id |
| 2 | Correct question | Collect a correctly answered question | 422 `question_not_wrong`, no item |
| 3 | Cross-account | Request another account's bank/review item | 404, no disclosure |
| 4 | Review schedule | Add item to review, add again, move the date, query the plan | Same review id; adjusted date survives repeat add; entry appears only in its range |
| 5 | Practice twice | Answer wrong then correct | Two independent attempts; original assessment answers/score unchanged; comparison shows 1 and 2 |
| 6 | Source removed | Detach the resource, reload item and practice page | Citation unavailable with no quote; explanation and attempts remain |
| 7 | Refresh | Reload bank, plan and practice pages | Server state restored |
| 8 | Project deletion | Delete the owning project | Bank item, review item and attempts gone; other projects unaffected |
| 9 | Assessment deletion | Delete the original assessment | Bank snapshot still readable |
| 10 | Plan semantics | Capture the plan summary first, then add a review item inside the range | `reviewEntries` includes it; task summary/minutes equal the pre-add baseline |
| 11 | Original wrong answer | Favorite a wrong question, then delete the assessment | Bank item keeps the original selected option/time; references cleared; no residual rows |
| 12 | Answer hidden early | Open a fresh bank item before practising | Only prompt and options; correct option/explanation/sources absent until first submission |

## Workflow follow-up

- Implement only after 0.2 is accepted; keep this change separate from Stage 1 and Lab.
- Stage 3 (immersive reading) remains out of scope.
