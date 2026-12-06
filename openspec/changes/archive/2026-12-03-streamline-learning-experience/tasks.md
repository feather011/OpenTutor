# Tasks

## 1. Increment A — navigation and mobile shell

- [x] 1.1 Replace `nav-config.ts` sections with an explicit `primaryNav` (今天/项目/资料/复习) and `secondaryNav` list; update `activeNavEntry` and its unit tests for longest-prefix matching, including `/question-bank/:id` and unknown paths.
- [x] 1.2 Update `AppSidebar` to render the four primary entries first and a smaller “更多” group (计划/任务/知识结构/导师/设置), collapsed by default and expandable/collapsible; verify with navigation tests that management entries toggle and that choosing a mobile destination closes the sheet.
- [x] 1.3 Add a sticky mobile app bar in `AppLayout` with an always-visible `SidebarTrigger`; verify at 390 px that the menu opens, a destination navigates, the sheet closes, and the trigger stays in view after scrolling a long reading page to its middle.
- [x] 1.4 Move history into the mentor workspace and replace the read-only settings placeholder with a hub for account summary, appearance, mentor model and lab; keep `/lab`, `/settings`, `/settings/appearance`, `/settings/mentor` and `/mentor/history` as direct-only URLs; verify both direct URLs and the absence of duplicate menu entries.
- [x] 1.5 Make `/question-bank` default to the review view and `/question-bank?view=manage` open management; verify both URLs render the expected view without changing direct `/question-bank/:id`.
- [x] 1.6 Update navigation documentation and affected unit tests; run `npm run test -- --maxWorkers=2`, `npm run typecheck` and lint on changed files.

- [x] 1.7 Make the mentor page conversation-only: remove page/card headers and the sidebar session list; keep old session URLs working and route history through 设置 → 历史会话.
- [x] 1.8 Add confirmed delete actions to 历史会话, invalidate the list and session/message caches; verify history delete E2E, including sessions whose project was deleted.

- [x] 1.9 Make `/mentor` a pre-session composer: choose a project and type the first message without creating an empty session; create the session lazily when that message is sent, and keep sidebar session links opening existing sessions. Verify the full-workflow E2E counts sessions before/after the first send.

- [x] 1.10 Move project, answer scope and model controls beside the composer; the model trigger shows only the active model and expands to credentials, full model ids and a model-settings link. Verify model switching and lazy new conversation in the mentor suite.

## 2. Increment A — local calendar dates

- [x] 2.1 Create `frontend/src/lib/calendar-date.ts` with `localDateKey`, `todayKey`, `localDateOfTimestamp`, `compareDateKeys` and `isOnOrBefore`; unit-test late-night local times and UTC timestamps that cross the date boundary.
- [x] 2.2 Re-export the new helper from `lib/format.ts` and `pages/plan/date-utils.ts`, then run the existing format/plan date tests to prove imports still work.
- [x] 2.3 Initialize the question-bank review date input from `item.review?.plannedDate ?? todayKey()`, always send an explicit `YYYY-MM-DD`, recompute an untouched default at submit time (including across local midnight), preserve a date the learner chose, and replace the input with the returned date after add/reschedule; extend `QuestionBankPage.test.tsx` for these points.
- [x] 2.4 Use `localDateOfTimestamp` for attempt dates and implement cycle completion as “an attempt on or after the planned date”; verify due, completed-later, attempt-before-planned and rescheduled-future cases in unit tests around 23:50/00:10 local time.
- [x] 2.5 Add Playwright cases with `timezoneId: 'Asia/Shanghai'` and a fixed late-night clock: add a review without touching the date; keep a page open across midnight and submit; and preserve a date the learner explicitly selected.

## 3. Increment B — 今天 page and recent reading

- [x] 3.1 Add a `reading-recent` helper that writes/reads/clears `opentutor.reading-recent.v1.<userId>`; unit-test account isolation, malformed payloads and clearing.
- [x] 3.2 Update `ReadingPage` to update the recent pointer whenever it saves a position and once when readable text first loads (so a short note never scrolled still counts), and to clear it when the resource is unreadable or removed from the project; verify with reading-page tests and the existing reading E2E.
- [x] 3.3 Rebuild `WorkbenchPage` around 继续阅读 and 今天复习 while keeping project overview, statistics and activities available from the project view; verify each section has loading, empty and error states.
- [x] 3.4 Implement continue-reading resolution: read the current account's pointer, fetch the resource, clear it when missing or detached, render resource + project, and link to the reader without a `paragraph` target so the stored scroll position is restored; verify valid, deleted, detached and long-note restore cases.
- [x] 3.5 Implement today's review list from the existing bank query: due when `plannedDate <= today` and no attempt is dated on or after `plannedDate`; show 开始复练 and a distinct empty/error state; verify due, completed-today, completed-later, attempt-before-planned and query-failure cases.
- [x] 3.6 Implement first-use actions: 导入资料 with no resources, 打开资料库 with resources but no pointer; verify both empty states and that no fabricated counts are rendered.
- [x] 3.7 Refresh the recent pointer on mount and `visibilitychange`; verify returning from the reader updates the card without a full reload.
- [x] 3.8 Update workbench tests and documentation for the new action-first layout; run the frontend suite, typecheck and lint.

## 4. Increment B — reading workspace

- [x] 4.1 Promote 读原文 to the resource detail's primary action for files, keep the single/multiple project picker, and keep the mentor entry secondary; verify single-project, multi-project and unlinked resources in browser tests.
- [x] 4.2 Make selecting text attach it to the mentor composer, switch the mobile view to the mentor, and focus the composer without a second click; keep server-side paragraph verification.
- [x] 4.3 Make a verified citation switch back to the reading view and scroll only after that view is visible, so the target actually enters the viewport; verify same-resource, cross-resource and cached B → A → B cases without a refresh.
- [x] 4.4 Add the no-selection project question entry and keep the existing selection hint; verify the link carries the project and opens project scope.
- [x] 4.5 Add the 练两题 control to the reading page for `.txt/.md/.markdown` only, with generating, success, failure and retry states; ignore a late response when the learner has moved to another reading resource; add a delayed-response browser regression.
- [x] 4.6 Update the reading E2E suite for the new entry label and mobile transitions; run the reading suite, typecheck and lint.
- [x] 4.7 Add global import project selection: one step can choose one or more existing projects or save unlinked; project-scoped import keeps the current project without asking again; verify both paths in resource import tests.

- [x] 4.8 Make citations collapsed by default (source + page/paragraph only), verify on expand, hide the whole body on collapse, and show verification failures inside the card; update reading/mainline E2E and citation unit tests.
- [x] 4.9 Make the entire source list collapsible by default while preserving each citation card's own expand/collapse behavior.
- [x] 4.10 Identify the open resource in the reading mentor panel and add it to the front of the session selection before any question is sent, including non-focused questions.

## 5. Increment C — quick practice backend

- [x] 5.1 Add the Alembic revision at the current head: make `mentor_exercise_drafts.session_id` nullable, add `client_request_id` and `origin`, and add the unique `(user_id, client_request_id)` constraint; make downgrade refuse when quick-practice drafts exist rather than deleting them; verify upgrade → downgrade → upgrade, the refusal case and existing mentor drafts on SQLite, then update the Lab numbering handoff if this lands first.
- [x] 5.2 Extract the session-independent draft generation path from `generate_exercise_draft` into a shared helper that takes project, resource ids, optional session id, origin and client request id; verify existing mentor exercise tests pass unchanged.
- [x] 5.3 Add `POST /api/resources/{resource_id}/quick-practice` with `{projectId, clientRequestId}` and the `201/200/404/409/422/502` contract from the design; add schema/service/API tests for ownership, project linkage, unsupported formats, answer hiding and replay revalidation (detached source 404, deleted assessment 409).
- [x] 5.4 Enforce resource-only generation in the quick path, and keep quick-practice drafts out of the mentor draft detail/confirmation endpoints (`origin='mentor'` filter); add a regression where the mentor session selects B/C but every generated citation names A, and one where a quick draft id returns 404 from the mentor endpoints.
- [x] 5.5 Add per-key in-process locking plus unique-constraint recovery so double clicks and concurrent retries return one assessment; bind replay to the original resource and project and return `practice_request_conflict` on mismatch; test sequential replay, concurrent replay, mismatch, detached-source replay, deleted-assessment replay and retry-after-generation-failure.
- [x] 5.6 Verify successful quick practice reuses assessment grading, question-bank collection and review scheduling; add an integration test that submits both answers and checks no correct index appears before submission.
- [x] 5.7 Document the endpoint, error codes and migration in backend README/architecture; run the relevant pytest modules, Ruff, format check and mypy.

- [x] 5.8 Let project/selected search read text PDFs with page-aware citations, report skipped files, and sample bounded evidence for overview questions; add regressions for the same PDF across all three scopes and for overview questions without keyword overlap.
- [x] 5.9 Re-filter replayed history by current answer scope and current project links on both send and retry; add a regression where a removed resource's original text stays out of later project/selected history.

- [x] 5.10 Record the resource ids actually replayed in each turn's history (`0026_context_resource_ids`), validate inherited sources on send and retry, and add a regression where B restates A and A is then removed before C.

## 6. Increment C — result actions and review queue

- [x] 6.1 Add 再练一次 on wrong answers: collect idempotently, then link to the bank item's practice page; verify first click, repeat click and already-collected refresh in `AssessmentPage.test.tsx`.
- [x] 6.2 Add 加入复习 on wrong answers with `plannedDate: todayKey()`, display the server-returned date and link to the review view; verify repeat add keeps the existing date.
- [x] 6.3 Implement the partial-failure state: collection succeeds but scheduling fails, the collected state remains, and only scheduling can be retried; test the failure path.
- [x] 6.4 Build the review view with 现在可做 / 之后安排 sections, prompt, project, date, last result, project-scoped resource link and practice links; keep management controls under `?view=manage`; test grouping, empty sections and direct item links.
- [x] 6.5 Mark a review cycle complete when an attempt is dated on or after its planned date and keep re-practice available; verify completed-today does not return tomorrow, completed-later counts, and attempts before a rescheduled future date do not complete it.
- [x] 6.6 Verify home and review share the same query cache: an attempt or schedule from one surface updates the other after navigation/reload; test account switch isolation.
- [x] 6.7 Run the assessment, question-bank and review frontend suites plus typecheck/lint.

- [x] 6.8 Restore a lightweight recent-session dropdown beside 学习导师, move retry onto the last failed assistant message, restore the draft when sending fails before persistence, and render assistant Markdown in workspace and reading; verify with mentor/reading E2E and a Markdown unit test.

- [x] 6.9 Show retry only on the current last failed assistant answer, restore the draft when an existing-session send fails before saving, and enable single-dollar inline math; verify retry/draft E2E and browser math rendering.

## 7. Visual and copy pass

- [x] 7.1 Apply the reading-led visual tokens (light/dark contrast, reading width, Chinese body fallback, paragraph spacing) and keep semantic theme variables; verify light/dark screenshots at 1440 px and 390 px.
- [x] 7.2 Shorten learner-facing copy to 读原文 / 练两题 / 稍后复习 and move diagnostics behind real failures; verify long titles and long citations do not displace the primary action.
- [x] 7.3 Verify keyboard reachability of the mobile menu, reading selection, citation jump, practice start and result actions; record the checks.
- [x] 7.4 Distinguish learner and mentor message bubbles, format enumerations as separate Markdown list items, and wrap long text within the bubble.
- [x] 7.5 Run targeted frontend checks for role colors, list formatting/wrapping and whole-section citation collapse in both mentor surfaces; verified 2026-12-03 (49 targeted tests, typecheck, ESLint).
- [x] 7.6 Remove routine all-real-data footers across pages while preserving actionable source warnings, and show the bound project name in the mentor composer.

## 8. Integration and acceptance

- [x] 8.1 Add `e2e/learning-mainline.spec.ts`: import a new Markdown note → 今天 continue reading → select and ask → citation jump/highlight → 练两题 → answer one wrong → 加入复习 → 今天 due review → practice again; use the fake runtime and clean up created data.
- [x] 8.2 Add the mobile 390 px path to the same spec: open menu, read, ask (mentor view), citation back (read view), practice; assert no horizontal overflow.
- [x] 8.3 Add the cross-day case from 2.5 to the mainline or review spec and verify default date, stored date, list date and home date agree.
- [x] 8.4 Run the existing reading, mentor, question-bank and assessment E2E suites; run the new mainline spec with `--repeat-each=2`.
- [x] 8.5 Run full backend tests, Ruff/format/mypy, frontend Vitest (`--maxWorkers=2`), typecheck, lint, build and `openspec validate streamline-learning-experience --strict`; record commands and results.
- [x] 8.6 Start backend/frontend, prepare one new note and one text PDF, verify both URLs, account and fixture data, and record the verification in `.scratch/streamline-learning-experience/`.
- [x] 8.7 Human acceptance of the core path, mobile menu, reading transitions, practice result and review recovery; user accepted closeout on 2026-12-03 after reviewing the workflow and latest UI changes.

## Workflow follow-up

- Do not commit, push, merge or archive without explicit authorization.
- Archive this change only after 8.7 is accepted and in dependency order with `immersive-reading-first-batch`.
