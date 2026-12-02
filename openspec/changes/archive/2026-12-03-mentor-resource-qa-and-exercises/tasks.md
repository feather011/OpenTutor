# Tasks

## 0. Design and approval

- [x] 0.1 Write proposal, capability spec, design and tasks for Stage 1.
- [x] 0.2 Human acceptance of Stage 1 scope, D9 migration numbering and the draft/confirmation model.

## 1. Resource text and citations

- [x] 1.1 Add deterministic TXT/Markdown paragraph extraction with stable paragraph ids, UTF-8 validation, limits and unreadable reasons; verify unit tests for paragraphs, empty/binary/PDF input and bounds.
- [x] 1.2 Add authenticated segment lookup by resource and paragraph; verify quote match, ownership/project checks and no raw-file leak.
- [x] 1.3 Add `list_project_resources` and `read_resource_excerpt` mentor tools using the session selection and project scope; verify cross-user/project non-disclosure and bounded excerpts.
- [x] 1.4 Record verified tool citations on assistant messages and expose them in the message API; verify duplicate removal and that invented model citations are not promoted.

## 2. Session selection and entry

- [x] 2.1 Add session selected-resource ids with a replace endpoint; verify only owned resources linked to the session project are accepted.
- [x] 2.2 Add the resource-detail "问导师" entry with project selection when needed, session creation/reuse and navigation to the mentor workspace; verify missing-project and foreign-resource states.
- [x] 2.3 Add selected-resource chips and source cards to the mentor workspace; verify changing selection affects the next turn and reload preserves it.

## 3. Exercise draft generation

- [x] 3.1 Add `0016_mentor_resource_learning` for session selection, `mentor_exercise_drafts` and question source metadata; verify SQLite upgrade/downgrade, constraints and Lab migration-number handoff (0017/0018).
- [x] 3.2 Add bounded one-shot exercise generation using the existing credential/model path and selected resource excerpts; verify prompt limits, no write tools and no assessment creation before confirmation.
- [x] 3.3 Add deterministic draft validation (2 single-choice, 2–8 options, correct index, explanation, verified citations, project/resource scope); verify invalid drafts return stable diagnostics and mutate nothing.
- [x] 3.4 Add draft read/generate APIs and authorization; verify cross-account/draft isolation and actionable failure responses.

## 4. Confirmation and assessment integration

- [x] 4.1 Add idempotent confirmation transaction: lock draft, reuse assessment creation rules without the service's internal commit, store assessment id/source metadata, commit once; verify repeat, concurrent and failed-retry confirmation.
- [x] 4.2 Add assessment question source metadata to the result view; verify correct answers remain hidden before submit and sources survive reload.
- [x] 4.3 Verify project/knowledge-node association, existing grading, result and deletion behavior; verify no duplicate assessment on retry.

## 5. Frontend exercise flow

- [x] 5.1 Add "生成练习" dialog with draft preview, citations, validation errors, retry and confirm.
- [x] 5.2 Link confirmed assessment to the existing assessment/answer/result pages and show source references on questions.
- [x] 5.3 Add loading, empty, unreadable-source, generation-failure, confirmation-failure and already-confirmed states.

## 6. Security, regression and acceptance

- [x] 6.1 Add backend tests for ownership on every resource/segment/session/draft/assessment path and prompt-injection-safe bounded text.
- [x] 6.2 Run existing mentor, resource and assessment test suites unchanged; verify no regression in tools, SSE, retry, credentials or grading.
- [x] 6.3 Add browser E2E: import a fresh note → ask mentor → expand citation → generate draft → confirm → answer → refresh result; verify two questions and sources manually.
- [x] 6.4 Run full frontend/backend tests, static checks and build; record evidence under `.scratch/mentor-resource-qa-and-exercises/`.
- [x] 6.5 Human acceptance of Q&A first, then the complete quiz loop. Evidence: `.scratch/mentor-resource-qa-and-exercises/verification-log.md` (Q&A, draft fixes, confirmation, answer/result, source and explanation regressions).

## Workflow follow-up

- Keep the change active until Q&A and quiz increments are accepted.
- Stage 2 (question bank/review) and Stage 3 (immersive reading) are separate changes; do not expand this change into them.
- Lab changes remain untouched except the migration-number handoff in D9 if approved.
