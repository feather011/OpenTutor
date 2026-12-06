# Tasks

## 0. Design review and feasibility

- [x] 0.1 Inspect current resource import/text extraction, knowledge, task, plan, mentor and transaction boundaries; record reuse points and gaps in `design.md`.
- [x] 0.2 Review the draft/application consent boundary, supported external formats, and atomic-write contract with the user; update proposal/spec/design and validate the change.
- [x] 0.3a Validate URL construction for 20 Chinese learning queries across five search-page templates and probe them in Chrome; record results in `.scratch/guided-learning-path/search-handoff-validation.md`.
- [x] 0.3b Complete the browser-handoff validation in the draft-only product slice: generated query → external tab → return with public URL or uploaded file → candidate visible in draft, with no resource/node/task/plan writes. Verify app state survives the external tab and that provider sign-in stays outside OpenTutor. No provider account or API key is required.
- [x] 0.4 Run a safe-fetch feasibility probe for public PDF/TXT/Markdown candidates, redirects, private-address blocking, size and timeout limits; record evidence before implementation.

## 1. Draft persistence and API

- [x] 1.1 Add the minimal project-scoped draft model/migration needed by the search-handoff slice; verify SQLite upgrade/downgrade and that drafts do not create formal learning records.
- [x] 1.2 Add `learning_path_candidates` migration after the reserved Lab revisions; keep URL metadata and uploaded/fetched file bytes separate from draft JSON, and refuse downgrade while candidates exist.
- [x] 1.3 Add project-scoped draft CRUD and candidate create/read/delete APIs with owner/version checks; verify cross-account 404, project binding and candidate bytes never appear in ordinary JSON responses.
- [x] 1.4 Add deterministic validation for complete path steps, dates, ordering, same-project prerequisites, referenced resources and content limits; verify valid/invalid fixtures.

## 2. Plan generation and source discovery

- [x] 2.1 Generate search queries from the learner goal and project context; verify they are suggestions and never become fabricated source URLs.
- [x] 2.2 Add a controlled search-query/link builder and external browser handoff; verify provider sign-in stays in the external tab and OpenTutor receives no credentials or cookies.
- [x] 2.3 Add bounded import for learner-selected public URLs and uploaded PDF/TXT/Markdown files using the 0.4 findings; additionally close DNS rebinding/TOCTOU, enforce a total deadline, and sanitize filenames before claiming production safety.
- [x] 2.4 Persist candidate provenance and fetched content in the draft only; verify the thin slice creates no resource, node, task or plan rows.
- [x] 2.5 After 0.3b passes, generate structured path steps from selected evidence and existing knowledge; verify source IDs are server-validated and generation creates no formal learning records.

## 3. Confirm and apply

- [x] 3.1 Add no-commit creation helpers for the reused resource, knowledge, task and plan domain operations; verify existing public API commit behavior is unchanged.
- [x] 3.2 Implement one transaction for selected resource imports, chapter/nodes, resource/prerequisite links, tasks, accepted plan entries and artifact mappings; inject a mid-apply failure and verify zero partial rows.
- [x] 3.3 Implement version-bound idempotent/concurrent apply and stale-source revalidation; verify duplicate and two-connection concurrent requests return the same identifiers.
- [x] 3.4 Recheck ownership, project membership and source availability inside apply; verify project deletion or source removal prevents all writes.

## 4. Project learning-path interface

- [x] 4.1 Add a project-level entry and goal form for the draft-only search-handoff slice; verify no resource, node, task or plan appears before confirmation.
- [x] 4.2 Show query suggestions, external search links, URL/file return controls, provenance and readability/importability; verify unsupported links cannot be mistaken for readable material.
- [x] 4.3 Add an editable path preview for knowledge nodes, prerequisites, tasks, effort and dates; verify edits persist in draft and application reflects exactly the reviewed version.
- [x] 4.4 Add explicit apply confirmation and progress/error/retry states; verify success links to created project records and failed apply leaves a retryable draft.

## 5. Integration and acceptance

- [x] 5.1 Add backend tests for generation, validation, permissions, safe fetch, atomic rollback, idempotency and migrations; run the focused suite.
- [x] 5.2 Add frontend component tests for draft editing, source selection, confirmation and retry; run affected Vitest tests, typecheck and lint.
- [x] 5.3 First add Playwright for the draft-only search-handoff slice and assert no formal learning rows are created; then extend it for goal → source review → path edits → confirm → verify resources/nodes/tasks/plan → refresh, with test data scoped and cleaned up.
- [x] 5.4 Run backend/frontend regression, OpenSpec strict validation, Playwright automated browser and visual acceptance, and PostgreSQL verification when a disposable instance is available; update the verification log with provider limitations and any unverified database dialects.

## Workflow follow-up

- Build the thin slice first using 1.1–1.3, 2.1–2.4, 4.1–4.2 and the first part of 5.3. It creates only a learning-path draft and candidate data, never formal resources/nodes/tasks/plan entries. Its browser test completes 0.3b.
- After the thin slice completes 0.3b and 0.4 remains valid, implement full path generation, editing and atomic apply; do not begin apply writes before design acceptance.
- Do not ship a project-only path as if user-assisted external discovery were complete.
