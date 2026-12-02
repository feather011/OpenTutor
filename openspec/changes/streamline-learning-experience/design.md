# Design

## Context

See `proposal.md` for motivation and `specs/` for the behavior contract. The current implementation already provides the pieces this change reuses:

- `frontend/src/components/navigation/nav-config.ts` is the single source for sidebar routes, but it exposes six groups and 13 entries; `AppSidebar` renders it directly.
- `AppLayout` renders the sidebar and inset. The mobile sidebar is a `Sheet`, but its only trigger sits inside the closed sidebar, so it cannot be opened on a phone.
- `WorkbenchPage` is statistics-first and consumes projects, tasks, assessments, activities and profile.
- `ReadingPage` already persists a per-account/project/resource position in `localStorage`, verifies citations against the segment API, and switches reading/mentor panes on mobile—but the transition is manual.
- `QuestionBankPage` lists bank items, collects review dates from an initially empty input, and sends `plannedDate: undefined` when untouched; `QuestionBankService.add_review` then defaults to `utc_now().date()`.
- Mentor exercise drafts already implement session-scoped generation, citation validation, atomic confirmation and a unique assessment binding. `MentorExerciseDraftRow.session_id` is currently non-null.
- Assessment detail already withholds correctness until submission and exposes bank-item collection on wrong answers.

Constraints: do not change `resource-reading` evidence semantics, citation verification, focus history isolation, assessment grading, or the question-bank idempotency rules. Keep mock/api/hybrid and identity-scoped query keys.

## Goals / Non-Goals

**Goals:**

- One continuous personal-learning path from import to review, with every hop reachable in one action.
- Mobile navigation and reading/mentor transitions that work at 390 px.
- A single local-calendar-date rule used by today, review and plan surfaces.
- Idempotent quick practice scoped to one resource, reusing mentor exercise validation and assessment scoring.

**Non-Goals:**

- New mastery/path model, web/audio/video reading, OCR, interactive books, research workflows.
- Cross-device reading-position sync.
- Reworking question-bank CSV import, knowledge-node linking or assessment authoring.
- Server-side scheduling heuristics; the learner still chooses or accepts the default date.

## Decisions

### D1 Navigation shell: four primary entries plus a secondary group

`nav-config.ts` becomes the source for two explicit lists: `primaryNav` (今天 `/`, 项目 `/projects`, 资料 `/library`, 复习 `/question-bank`) and `secondaryNav` (计划, 任务, 知识结构, 导师, 设置). `AppSidebar` renders primary entries always and the management list under a “更多” toggle that is collapsed by default and can be expanded/collapsed. History remains a link inside the mentor workspace; theme and model links live on the settings page. `/lab`, `/settings`, `/settings/appearance`, `/settings/mentor` and `/mentor/history` stay registered as direct-only destinations and are not repeated in the menu. `activeNavEntry` keeps longest-prefix matching; `/question-bank/:id` still highlights 复习.

Legacy routes stay registered and unchanged. `复习` opens `/question-bank` and the page reads `?view=` with `review` as default, so old management links continue to land on the management view via `?view=manage` while direct item links keep working.

Alternative considered: redirect old management routes to the new nav. Rejected because bookmarks, tests and deep links would break.

The settings page becomes a real hub (account summary, appearance, mentor model, lab entry) rather than a read-only placeholder. Profile editing remains out of scope; the account fields are shown from the existing profile query.

Opening `/mentor` without a session is a pre-session composer: a project selector plus the normal input. No session row is written until the first message; then the page creates one session, switches to it and sends the pending message. The mentor page is conversation-only: no page header, card header or sidebar session list. The composer hosts the project selector (new conversation), answer scope, resource chips and the active model. The model control shows only the active model by default; its popover lists credentials with provider and full model id plus a link to model settings. Session history and deletion live under 设置 → 历史会话; deleting invalidates the list and session/message caches, and old `/mentor?session=...` links still open directly.

### D2 Mobile menu: one app-level trigger

Add a compact mobile bar in `AppLayout` (visible below the desktop breakpoint) containing a `SidebarTrigger` and the product name. It sits outside the collapsed sidebar, so it is always reachable. `AppSidebar` closes the mobile sheet when a destination is chosen (`setOpenMobile(false)`), because the built-in sheet does not close on navigation by itself.

Alternative considered: put a trigger in every `PageContainer` header. Rejected because it repeats markup and can be hidden by page-level layouts.

### D3 One calendar-date helper

Create `frontend/src/lib/calendar-date.ts` with `localDateKey(date)`, `todayKey()`, `localDateOfTimestamp(iso)`, `compareDateKeys(a, b)` and `isOnOrBefore(a, b)`. All implementation uses local getters (`getFullYear`, `getMonth`, `getDate`), never `toISOString().slice(0, 10)`. Existing `todayKey` exports in `lib/format.ts` and `pages/plan/date-utils.ts` re-export from the new module so current imports keep working.

Review UI initializes the date input to `item.review?.plannedDate ?? todayKey()` and always sends an explicit `YYYY-MM-DD`. After add/reschedule it replaces the input value with the server-returned date. The backend keeps `plannedDate` optional for API compatibility but never converts a supplied date. Today/review comparisons use `localDateOfTimestamp(attempt.answeredAt)`; plan ranges already use date keys.

Alternative considered: make `plannedDate` required. Rejected as a breaking API change for existing clients and tests; the observable bug is fixed at the UI boundary and the calendar-date contract is tested.

### D4 Recent reading pointer

On every saved reading position, `ReadingPage` writes `opentutor.reading-recent.v1.<userId>` with `{resourceId, projectId, paragraphId, scrollTop, updatedAt}`. The same pointer is written once when readable text first loads (first paragraph, `scrollTop` 0), so a short note that never scrolls still appears under 继续阅读. The per-resource position keys remain the source for restoring `scrollTop`; the pointer only selects what 今天 offers.

`useRecentReading()` reads the pointer for the current authenticated user, then:

1. fetches the resource metadata via the existing resource query;
2. clears the pointer if the resource is missing or no longer linked to the recorded project;
3. renders the title and project when valid; the link targets `/read/{resourceId}?projectId={projectId}`.

The home page refreshes the pointer on mount and on `visibilitychange`, so returning from the reader updates the card without a reload. When the reader itself finds the resource unreadable, it clears the pointer and shows the existing unreadable state with a library link.

Alternative considered: scan all `opentutor.reading-position.v1.*` keys. Rejected because it would need to parse project and title for every record and cannot distinguish the latest reliably after account switches; an explicit pointer is smaller and easier to invalidate.

### D5 Home data: reuse bank list and client-side due calculation

今天复习 derives from `useQuestionBankItems(undefined)`: every item already carries `review` (`plannedDate`) and `attempts` (`answeredAt`). A review cycle is complete when at least one attempt's local date is on or after `review.plannedDate`; otherwise, once `review.plannedDate <= todayKey()`, the item is currently due. This means an item completed today does not reappear tomorrow, while an attempt made before the planned date does not complete the new cycle. Rescheduling to a future date starts a new cycle and does not count earlier attempts.

This avoids a new endpoint for the first version. If the bank grows large, a bounded `GET /review-items?dueBy=` can replace the client filter without changing the UI contract. The home page uses the same query key as the question-bank page, so an attempt invalidates both.

Distinct states: no resources → 导入资料; resources but no pointer → 打开资料库; pointer invalid → cleared with library fallback; review query failure → retry, never “0 条”.

Alternative considered: reuse the plan API's `review_entries`. It is range-bound and mixes task placements; the bank list is the authoritative review source and already includes attempts.

### D6 Reading workspace transitions

Keep the existing `ReadingPage` data flow. Add view state transitions:

- `askSelected()` sets the focus, switches `mobileView` to `mentor`, and focuses the composer on the next frame.
- A successful citation verification sets `mobileView` to `read` and defers scrolling until that view has rendered; scrolling a hidden pane does nothing. Same-resource jumps use a pending target consumed after the view switch; cross-resource navigation carries `paragraph`, so the existing reset/relocate effect runs after the target text is ready.
- The reset effect continues to leave paragraph refs alone; the node-ready retry introduced for the B → A → B regression remains.
- With no selection, the mentor panel renders the selection hint plus a link to `/mentor?project=...&scope=project` (project question entry).

The practice start captures the current `resourceId:projectId`. When the response arrives it navigates only if the component is still mounted on that same reading identity; a learner who moved to another resource keeps their current page. The E2E delays the practice response, jumps from A to B through a citation, and asserts the URL stays on B.

Resource detail promotes 读原文 to the primary action for files, keeps the project picker, and keeps 带着这份资料问导师 as a secondary action. Unlinked resources explain the next step in the detail body.

Alternative considered: a separate mobile-only reading route. Rejected; the same component with explicit view state is simpler and already tested.

### D7 Quick practice API and persistence

Endpoint: `POST /api/resources/{resource_id}/quick-practice` with `{projectId, clientRequestId}`.

Contract:

- `201` first creation: `{assessmentId, status: "ready"}`.
- `200` replay for the same `(user, clientRequestId)`: same assessment id and status.
- Replay for the same `(user, clientRequestId)` returns the same assessment only when the stored project and resource ids match the request; a mismatch is `409 practice_request_conflict` and returns no assessment.
- Replay re-checks the source and result: a resource no longer linked to the project is `404`, and a deleted assessment is `409 practice_assessment_missing` rather than returning a dead id.
- `404` for a foreign resource or a resource not linked to the project (no title/prompt leakage).
- `422 practice_unsupported_format` for files outside `.txt/.md/.markdown`.
- `409 mentor_credential_required` when no active model credential exists, with the existing settings entry.
- `502 practice_generation_failed` with a retryable flag; no assessment is created.
- The response never includes questions, correct indexes or explanations; the learner opens `/assessments/{id}` and existing assessment detail hides answers until submission.

Quick-practice drafts are internal. Mentor draft detail and confirmation endpoints SHALL filter to `origin='mentor'` (and their existing session ownership checks), so a quick-practice draft id returns 404 there and cannot be previewed or confirmed through the management interface.

Persistence reuses `mentor_exercise_drafts`:

- `session_id` becomes nullable (quick practice has no mentor session).
- add `client_request_id String(100)` and `origin String(20)` (`mentor` / `reading`).
- add a unique constraint on `(user_id, client_request_id)`; SQL NULLs are distinct in both SQLite and PostgreSQL, so existing rows with NULL do not collide.

Generation extracts the session-independent part of `generate_exercise_draft` into a shared helper: validate project/resource access, read only the supplied resource, call the existing exercise prompt/runtime, validate citations against that resource, and insert the draft. The session flow passes its session row and selected resources; quick practice passes the single resource and `session_id=None`.

Quick start then calls the existing atomic confirmation path. A per-process lock keyed by `(user, clientRequestId)` merges duplicate in-flight clicks; the unique constraint protects across processes. On `IntegrityError`, the request rolls back, loads the existing draft by key, and returns its confirmed assessment or confirms the pending draft. A generation failure persists nothing, so retrying the same key is safe.

Alternative considered: a new `practice_assessments` table. Rejected because draft validation, citation checks, confirmation and assessment binding already exist and are tested.

Migration number is assigned at implementation time from the actual head. If `interactive-exploration-lab` lands its reserved `0025/0026` first, this change takes the next free number; the change does not reserve a number now.

### D8 Result actions and review view

`AssessmentPage` already maps wrong questions to collected bank items. Add per-question review state:

- 再练一次: ensure the wrong question is collected (idempotent), then link to `/question-bank/{itemId}`.
- 加入复习: ensure collection, then call the existing review-add endpoint with `plannedDate: todayKey()`; display the returned date and link to `/question-bank?view=review`.
- If collection succeeds but review scheduling fails, keep the collected state and expose a retry for scheduling only.
- Correct answers keep no collect/re-practice/review actions.

`QuestionBankPage` reads `?view=` (`review` default, `manage` for the existing page). The review view groups bank items with `review` into 现在可做 (`plannedDate <= today` and not attempted today) and 之后安排 (`plannedDate > today`), showing prompt, project, date, last result and a practice link. 管理题库 keeps the current list, import, node linking and filters. Direct `/question-bank/{id}` practice is unchanged.

### D9 Fetching and cache keys

- Recent pointer uses the existing resource query key, already identity-scoped.
- Home and review receive items from the same `learningKeys.questionBank` query; practice attempts and collection already invalidate it.
- Quick practice returns an assessment, so the assessment detail/result queries fetch through existing hooks.
- Account changes clear identity-scoped queries and the pointer hook rereads the new account's key.

### D10 Scope, history and overview retrieval

Resource search uses `ResourceTextService`, so TXT, Markdown and text PDFs share one extractor. PDF hits carry `paragraph_pages` into `SearchHit.page`, and `_evidence_payload` copies that page into citations. Unreadable files are reported in `coverage.unreadable`; unreadable PDFs are classified before the byte budget so they cannot block a readable file behind them.

History replay now loads the project's current resource ids and rejects any turn whose stored resource ids or citation ids are no longer linked. 普通对话 keeps only turns with no resource context; 项目资料 keeps only project-scope turns plus non-resource ordinary turns; 已选资料 keeps non-resource ordinary turns and selected-scope turns whose ids are still in the current selection. Send and retry share this filter.

When keyword ranking has no hit but the question is an overview request, the search returns up to three early paragraphs per resource (bounded by the existing result byte cap); specific questions still use keyword ranking only.

### D11 Mentor workspace controls

A lightweight recent-session popover sits beside 学习导师; it lists recent sessions only, while settings → history owns the full list and deletion. The failed-message retry button lives on the last failed assistant message; the composer keeps no permanent retry button. A send failure before persistence restores the draft. Assistant content is rendered through the shared Markdown component in both the workspace and reading panel.

## Risks / Trade-offs

- **Duplicate model calls under a race** → per-key lock plus unique constraint; a losing concurrent generation is discarded, correctness is preserved at the cost of one extra call.
- **Home loads all bank items** → acceptable for the first version; the derived contract allows a bounded review endpoint later without UI changes.
- **Pointer is browser-local** → explicitly a local reading convenience, not learning evidence; cross-device sync remains out of scope.
- **Quick practice depends on a model credential** → show the existing settings entry; do not silently fall back to fake or prewritten questions.
- **Optional server date fallback still uses UTC** → UI always sends a local date; contract only guarantees supplied dates. Documented as an API-only legacy path.
- **Nav changes break tests that count entries** → update navigation tests deliberately; keep every old route registered.
- **PDF practice is excluded** → reading, selection and citations remain; the practice entry is hidden rather than failing after a click.

## Migration Plan

1. Add the Alembic revision at the current head: batch-alter `mentor_exercise_drafts.session_id` to nullable, add `client_request_id` and `origin`, add the unique constraint/index.
2. Backfill existing rows: `origin='mentor'`, `client_request_id=NULL`; no data rewrite of payloads.
3. Downgrade: refuse to run when any quick-practice draft (`session_id IS NULL`) exists, with an explicit error explaining that the request/assessment mapping would be lost. When no such row exists, drop the index/columns and restore `session_id NOT NULL`. Existing mentor drafts are unaffected.
4. Run upgrade → downgrade → upgrade tests on SQLite, including the refusal case; verify the SQL used is valid for PostgreSQL (no SQLite-only `ALTER`).
5. Deploy backend before frontend; old frontend ignores the new fields. Roll back frontend first; the backend additions are backward compatible.
6. Assign the revision number from the actual migration head at implementation time. If this change lands first, update the numbering handoff in `interactive-exploration-lab/design.md` so Lab moves to the following free numbers.

## Open Questions

None blocking. The exact migration number and the final visual tokens are implementation-time choices; neither changes the specs or task breakdown.
