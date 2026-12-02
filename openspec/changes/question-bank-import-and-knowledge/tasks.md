# Tasks

## 0. Design and approval

- [x] 0.1 Write proposal, spec delta, design, tasks, the mixed CSV fixture and the browser acceptance
  script.
- [x] 0.2 Human review of the CSV contract, imported-item semantics, node links and the fixture.

## 1. Data model and migration

- [x] 1.1 Add `0021_question_bank_import`: nullable original-answer fields, `origin` with backfill,
  `content_fingerprint` (indexed, backfilled for existing items), `import_fingerprint` with
  `(user_id, project_id, import_fingerprint)` unique, and `question_bank_item_nodes`. Verify SQLite
  round-trip without imports; verify downgrade is refused with data intact when imported items exist;
  PostgreSQL fresh upgrade; update the Lab migration handoff to 0022/0023.

## 2. CSV preview and confirmation

- [x] 2.1 Implement the shared CSV parser: UTF-8/BOM, `strict` reader, header and size/row limits,
  `|` options, row classification with physical line numbers and stable reason codes; verify mixed,
  malformed (including unclosed quotes), multi-line quoted fields and limit cases, and that preview
  writes nothing.
- [x] 2.2 Implement confirm with server-side revalidation, the project lock, an explicit SQLite outer
  write transaction and conditional inserts (savepoint per conflicting row); verify mixed import
  counts, repeated-file zero imports, concurrent confirmation, whole-batch rollback on a mid-batch
  failure, and project deletion during import (404, zero rows). Also verify a question collected
  before the import makes an identical row duplicate with zero additions.
- [x] 2.3 Surface `origin`/imported metadata on item reads without changing the reveal rule.

## 3. Knowledge links and filtering

- [x] 3.1 Implement full-replace node association with the project → item lock order and
  project/owner checks; verify cross-project and foreign-node 404, unchanged links on rejection, and
  the pause-deletion interleaving (association waits and then 404s; write-first is cleaned by delete).
- [x] 3.2 Implement node filter on the bank list and include node ids in item responses; verify
  combined project+node filtering.
- [x] 3.3 Add explicit link cleanup to node/chapter deletion and project deletion under the same
  project lock; verify the item survives node deletion, links disappear, and project deletion removes
  items/review/attempts/links. Add the paused-uncommitted-deletion tests for import and association
  with zero residual rows.

## 4. Frontend

- [x] 4.1 Add “导入题目” with file select, preview table (statuses, reasons, counts), confirm and
  re-import states; forward raw file bytes, discard previews when the project changes, keep the
  server result authoritative and the bank refreshed.
- [x] 4.2 Show the imported badge, “导入题 · 无原始错答” practice view and no fabricated original
  attempt.
- [x] 4.3 Add node chips, the project-node picker and the node filter; verify refresh persistence.

## 5. Security, regression and acceptance

- [x] 5.1 Cover ownership on preview/confirm/item/node/filter paths and concurrency/duplicate handling.
- [x] 5.2 Run full backend/frontend suites, static checks and build; verify existing collection,
  review, practice and plan regressions.
- [x] 5.3 Run `frontend/e2e/question-bank-import.spec.ts` against the mixed fixture and record evidence
  under `.scratch/question-bank-import-and-knowledge/`.
- [x] 5.4 Human acceptance of import → review → practice and node association/filtering; acceptance evidence: [verification-log.md](../../../.scratch/question-bank-import-and-knowledge/verification-log.md).

## Acceptance cases

Fixture: `frontend/e2e/fixtures/question-import-mixed.csv` (line 2 valid, line 3 duplicate, line 4
empty prompt, line 5 out-of-range correct index).

| # | Case | Expected |
| --- | --- | --- |
| 1 | Preview the mixed fixture | 1 importable, 1 duplicate, 2 invalid with line numbers; bank unchanged |
| 2 | Confirm the mixed fixture | 1 item created; server counts match preview |
| 3 | Import the same fixture again | 0 imported; the row is duplicate |
| 4 | Concurrent confirmation of the fixture | each question exists once; counts consistent |
| 5 | Practise the imported item twice | two independent attempts; answer/explanation hidden before first; “导入题 · 无原始错答” |
| 6 | Add the imported item to review | it appears in the plan and opens practice |
| 7 | Associate a project node and filter | item reports node id; filtered list returns it; refresh keeps it |
| 8 | Associate a node from another project | 404; existing links unchanged |
| 9 | Delete the associated node | item remains practiceable; node id gone from the item |
| 10 | Delete the project | item, review, attempts and links gone; other projects unaffected |
| 11 | Cross-account preview/confirm/read | 404 without content disclosure |
| 12 | Project deleted while importing | 404, zero imported rows; write-first is cleaned by the committed deletion |
| 13 | Collected wrong question then identical CSV row | Preview: duplicate; confirm: 0 added |
| 14 | Association during uncommitted node/chapter deletion | Association waits, then 404; zero links |
| 15 | Downgrade with imported items | Refused with data intact; no-import case round-trips |

## Workflow follow-up

- Implement only after 0.2 is accepted; keep this change separate from Stage 2's first increment and Lab.
- Auto-export of error rows and auto-linking nodes from CSV are out of scope.
