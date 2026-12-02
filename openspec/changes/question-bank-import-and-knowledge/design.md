# Design

## Context

See `proposal.md` for motivation and the existing `question-bank` capability for current behaviour.
The current constraints that shape this design:

- `question_bank_items` snapshots an assessment question and requires a non-null original wrong
  answer; review/practice already work from the item id and do not depend on the assessment.
- The bank is owner- and project-scoped; deletion is explicit because SQLite runs without foreign-key
  enforcement, and PostgreSQL row locks serialize writes against project/assessment deletion.
- Knowledge nodes derive their project through `chapter_id`; deleting a node currently cleans resource,
  prerequisite and assessment links explicitly.

## Goals / Non-Goals

**Goals:** a repeatable CSV preview/confirm flow with row-level statuses; imported questions that can
be reviewed and practised without fabricated provenance; project-scoped knowledge links and filtering;
zero residuals when imports, duplicates, node deletion or project deletion overlap.

**Non-Goals:** editing imported questions after import, exporting, arbitrary CSV columns, images,
multiple correct answers, auto-creating knowledge nodes, batch import from URLs or PDFs, and changing
assessment or review semantics.

## Decisions

### D1 — One strict CSV contract, parsed and validated on the server

UTF-8 (BOM allowed), a header row, then at most 500 data rows and 1 MiB. Required columns:
`prompt, options, correct_index, explanation`. `options` uses `|` between 2–8 non-empty options;
`correct_index` is 0-based; `explanation` may be empty; prompt ≤500 chars, options ≤200 each,
explanation ≤1000. Unknown or missing columns make the whole file invalid (`invalid_header`).

The parser is shared by preview and confirm. Each data row gets a 1-based **physical line number**
(header is line 1) and a status:

- `importable` — valid and not a duplicate;
- `duplicate` — same fingerprint as an earlier row in the file or an existing bank item in the project;
- `invalid` — a stable reason code and a message (`empty_prompt`, `invalid_options`,
  `invalid_correct_index`, `field_too_long`, `malformed_row`, …). Invalid rows never block the others.
  Empty option segments (`甲||乙`) are invalid, not silently dropped.

Unreadable UTF-8, a field over the CSV parser's limit, or any other `csv.Error` is a `422`
`invalid_csv` (`reason=invalid_encoding|malformed_csv`), never a 500. The reader runs in `strict`
mode, so an unclosed quote is rejected instead of being silently accepted as data. Quoted fields may
span lines; the reported line is the record's first physical line, so later rows keep correct numbers.

Fingerprint = SHA-256 over NFKC-normalized, whitespace-collapsed, casefolded prompt and options and
the correct index. Every bank item gets a `content_fingerprint`, including questions collected from
assessments, so **existing collected wrong questions participate in import dedupe**. The migration
backfills it for existing rows. Duplicate classification compares each CSV row with earlier rows in
the same file and with all items of the project.

Collection itself keeps its existing rule: it dedupes by `(assessment_question_id)`, not by content,
so the same content may still be collected from two assessments; import is the direction that refuses
content duplicates. A separate `import_fingerprint` (unique per `user_id, project_id`) is written for
imported rows only, to make repeated/concurrent imports of the same file idempotent.

Alternative “preview returns a token and confirm trusts it” was rejected: the confirm path would need
to store a batch or trust client rows. Re-sending the same CSV and revalidating keeps preview
side-effect-free and makes confirmation authoritative.

### D2 — Confirmation saves only valid, non-duplicate rows; repeated import adds nothing

`POST /imports` re-parses the same CSV and re-checks ownership/duplicates at write time. The batch
first takes the same `FOR UPDATE` project lock used by collection (first increment), so import and
project deletion serialize: a delete that ran first makes the import wait and then return `404`; an
import that ran first commits rows that the deletion then removes. Each row is a conditional insert in
a nested transaction:

- insert only while the project is still owned and no item with that content fingerprint exists;
- a concurrent duplicate raises the unique violation (`23505` on PostgreSQL, `IntegrityError` on
  SQLite) and is skipped via a savepoint, so the rest of the batch still commits;
- a project deleted before/while importing yields `404` and inserts nothing.

Before the first row savepoint the service starts an explicit outer write transaction (a no-op
project-row update after the project lock). SQLite begins transactions lazily; without this the first
`SAVEPOINT` can become outermost and `RELEASE` could publish rows before the batch commits. A failure
at any row rolls back the whole batch, so no partial import is visible.

Response: `{imported, duplicate, invalid, rows:[{line,status,reason?}]}`. The client always renders the
server result, never a locally computed “imported” count. Importing the same file twice therefore
reports zero imported rows on the second run.

### D3 — Imported items are first-class, with honest provenance

Migration `0021_question_bank_import`:

- `question_bank_items.original_selected_index` / `original_answered_at` become nullable;
- add `origin` (`assessment` | `import`, default `assessment`, existing rows backfilled);
- add `content_fingerprint` (nullable, indexed) and backfill every existing row with the same
  normalization used by import; collection starts writing it too;
- add `import_fingerprint` (nullable) with unique `(user_id, project_id, import_fingerprint)`;
- imported rows have null assessment references, no source citations and `origin='import'`.

Downgrade to `0020` would violate the older non-null original-answer columns. If any item has
`origin='import'`, the migration **refuses to downgrade** with an actionable error and leaves both the
data and schema untouched; a project with no imported items still round-trips normally.
A separate test covers the empty case (upgrade → downgrade → upgrade).

Review and practice work unchanged. The answer/explanation stay hidden until the first practice
attempt, exactly like collected items. The practice page shows “导入题 · 无原始错答” and no original
attempt block; it never invents a selected option or answer time. `GET`/list responses expose `origin`
so the client can render that distinction.

### D4 — Knowledge links are a join table with explicit cleanup

`question_bank_item_nodes(bank_item_id, node_id, created_at)` with primary key
`(bank_item_id, node_id)` and an index on `node_id`.

- `PUT /question-bank/items/{id}/nodes` replaces the item's links with the supplied owned nodes from
  the item's project (max 20). It takes locks in the same order as every other bank write:
  **project → item**, deletes the old links (which acquires SQLite's write lock), then re-reads the
  submitted nodes under that write lock before inserting. If a node was deleted meanwhile, the whole
  transaction rolls back, the previous links are preserved and the request is `404`; otherwise the
  replacement commits. A node from another account/project is `404` (non-disclosure); the item id
  itself is already owner-scoped.
- `GET /question-bank/items?projectId=&nodeId=` filters by an owned node; the node must belong to the
  queried project when both are supplied. Responses include `knowledgeNodeIds`.
- Deleting a node or chapter first locks the owning project, then explicitly deletes its links
  (SQLite has no cascades) and keeps the bank item unchanged. Deleting a project already locks the
  project before cleanup. Writes and deletions therefore share the project → item lock order, and an
  association that waits behind an uncommitted node/project deletion either sees the node gone
  (`404`) or commits links that the subsequent deletion removes.
- Links are allowed for both collected and imported items; association never changes review/practice.

### D5 — API contract

- `POST /api/question-bank/imports/preview?projectId=` (body `text/csv`) → counts + row statuses, no writes.
- `POST /api/question-bank/imports?projectId=` (body `text/csv`) → imported/duplicate/invalid counts and
  statuses; `201` when at least one row was saved, `200` otherwise.
- `PUT /api/question-bank/items/{id}/nodes` `{knowledgeNodeIds}` → item with node ids.
- `GET /api/question-bank/items?projectId=&nodeId=` → filtered item list.
- Stable errors: `invalid_header` / `invalid_csv` / `file_too_large` / `too_many_rows` (422),
  `not_found` (404), project deleted during import (`404`).

### D6 — Frontend

- The bank page gains “导入题目” (`data-testid=import-open`) → file input (`import-file`, `.csv`) →
  preview dialog with counts (`import-preview-summary`) and a table (`import-row` with status, line,
  prompt/options/correct, reason). “确认导入” (`import-confirm`) is enabled only when importable > 0 and
  re-renders the server's confirm summary (`import-result`); errors stay visible with the file still
  selected. The preview call itself is read-only.
- Items show an “导入题” badge and their knowledge-node chips; a “关联知识点” control lists the
  project's nodes with `node-save` to replace links; the page has a “按知识点筛选” select that combines
  with the project filter.
- The practice page renders “导入题 · 无原始错答” (`imported-origin`) and omits the original-answer block
  (`practice-original`) for imported items; everything else (attempts, explanation, sources) follows
  the existing rules.
- Import/association mutations invalidate the bank list and item queries; the preview itself writes
  nothing, so closing it leaves no state behind.
- The selected `File` is forwarded as raw bytes (no `File.text()`), so invalid UTF-8 reaches the
  server and is reported instead of being rewritten to replacement characters.
- The import panel is keyed by project; switching projects remounts it and discards the old preview,
  so a stale CSV cannot be confirmed into the new project.

### D7 — Migration numbering

Current head is `0020_question_bank`. This change uses `0021_question_bank_import`; the unimplemented
Lab migrations move to `0022/0023` in its design note. Existing rows keep their behaviour via
backfills (`origin='assessment'`, nullable original fields).

### D8 — Acceptance fixture and browser script

A mixed CSV fixture lives at `frontend/e2e/fixtures/question-import-mixed.csv`:

- line 2 valid;
- line 3 the same question/options/correct → duplicate within the file;
- line 4 empty prompt → `empty_prompt`;
- line 5 `correct_index=5` with two options → `invalid_correct_index`.

`frontend/e2e/question-bank-import.spec.ts` (fixme until implementation):

1. records the bank count (0), previews the fixture (1 importable, 1 duplicate, 2 invalid) and asserts
   the count is still 0 (preview is read-only);
2. confirms through the UI (1 imported), reloads and sees one item;
3. opens the same file again: the preview has 0 importable and “确认导入” is **disabled**; the API is
   called directly to confirm the repeat returns 0 imported and the bank still has one item;
4. associates a project knowledge node, filters by it, rejects a foreign-project node via API, deletes
   the node (item survives, relation gone) and practises the imported question (no original answer,
   answer hidden before the first attempt), then reloads.

A second test collects a wrong assessment question whose content equals the fixture's valid row, then
previews/confirms the fixture: 0 importable, 2 duplicates (the collected item plus the in-file repeat)
and 0 imported, with the bank still holding the single collected item.

They are the runnable acceptance cases for design review. Deletion/write interleaving is covered by
the API-level tests in the tasks (pause an uncommitted deletion, then import/associate and assert zero
residue; the write-first direction asserts the deletion cleans up).

## Risks / Trade-offs

- **Duplicate definition** → CSV import skips questions whose content already exists in the project;
  two intentionally identical questions cannot both be imported. Collecting the same content from two
  different assessments keeps the existing per-assessment-question rule and may still produce two
  collected items.
- **Column format** → `|`-separated options inside one CSV cell is less flexible than variable columns
  but keeps the header stable and 2–8 options explicit.
- **Nested transactions per row** → slower for 500 rows but keeps one bad/racing row from aborting the
  batch; acceptable for a manual import.
- **Node deletion race** → explicit link cleanup plus the existing project/assessment locks; tests cover
  deletion after linking.
- **Imported answer visibility** → hidden until first practice, matching collected items, so import does
  not become an answer-key screen.

## Migration Plan

1. Add `0021_question_bank_import` (nullable original fields, origin/fingerprint, unique constraint,
   link table); SQLite round-trip and PostgreSQL fresh upgrade.
2. Implement parser/preview/confirm and node links with ownership, duplicate and deletion tests.
3. Wire the import dialog, node chips/filter and honest practice view; run component tests.
4. Run the mixed-CSV browser script; roll back by dropping the link table and import columns (existing
   snapshots keep their `origin` default).

## Open Questions

- Whether to offer an “export errors as CSV” download: deferred; the dialog lists row-level reasons.
- Whether importing should auto-link a knowledge node named in the CSV: out of scope; association stays
  an explicit, project-scoped action.
