# Design

## Context

See `proposal.md` for motivation. The current state that constrains this design:

- A completed assessment freezes its questions, answers, score, explanation and `source` metadata.
  `assessment_answers` holds exactly one answer per question, so a re-practice cannot reuse it.
- The study plan is task-only: `plan_entries` is unique per `(user_id, task_id)` and the range
  response's summary counts task placements. Review items must not change those semantics.
- Source citations are already re-checked against current project links in the assessment result
  (`assessments._sanitize_source`) and in the segment endpoint. The same rule must apply here.
- The deterministic grading rule lives inside `AssessmentService.submit`; duplicate it would let the
  two paths drift.

## Goals / Non-Goals

**Goals:** one durable loop from a real wrong answer to a saved bank item, a datable review item and
independent practice attempts; owner/project isolation; source text only while it is still in the
project; refresh-safe server state.

**Non-Goals:** editing or deleting bank items, reminders/notifications, spaced-repetition algorithms,
multi-question practice sessions, PDF/OCR, cross-project banks, CSV batch import, knowledge-node
tagging (both later Stage 2 increments), changing assessment grading or the task-plan semantics.

## Decisions

### D1 — A bank item is a snapshot of a question the learner actually got wrong

`question_bank_items` stores `user_id`, `project_id`, nullable `assessment_id`/`assessment_question_id`,
`kind`, `prompt`, `options`, `correct_index`, `explanation`, `source`, the original wrong selection
(`original_selected_index`, `original_answered_at`), timestamps. Creation requires: the assessment
belongs to the caller, is `completed`, the question belongs to it, and the caller's answer for that
question exists with `is_correct = false`. The original answer is copied into the snapshot so deleting
the assessment never loses “what I first picked”. Correct questions are rejected with a stable
`question_not_wrong` (422); foreign assessment/question is `not_found`.

Snapshot over reference: completed assessments are frozen, so the snapshot equals the source at
favorite time, and it survives assessment deletion (the FK is `SET NULL`). It also makes the bank
readable without joining assessment internals.

Uniqueness is `(user_id, assessment_question_id)`. The insert itself is one conditional
`INSERT ... SELECT` whose `WHERE` requires the owning project, the completed assessment, the question
and its wrong answer to still exist, and no item for that question. A repeat/concurrent favorite
therefore inserts nothing and returns the existing item (HTTP 200); if the dependency was deleted
first the insert affects zero rows and the request is `404` with no orphan row. PostgreSQL can still
raise a unique violation when two transactions pass `NOT EXISTS` together; that case is caught and
resolved by reading the committed winner, so both requests return one id. Before inserting, the
service takes `FOR UPDATE` locks on the project and assessment (no-op on SQLite), and project /
assessment deletion takes the same locks before cleanup, so an executed-but-uncommitted deletion
serializes with collection instead of leaving an orphan.

### D2 — Source access is re-evaluated on every read

The snapshot keeps `{"citations": [{resourceId, paragraphId, quote, sourceName}]}`. Every bank/practice
read sanitizes citations against resources currently linked to the item's project: a removed or
deleted source becomes `available: false` with `quote`/`sourceName` removed, while identity and the
stored explanation remain. This reuses the assessment-result rule; the helper moves to a shared
module so both paths cannot diverge.

### D3 — Review items are a separate table projected into the plan response

`review_items` stores `user_id`, `project_id`, `bank_item_id` (cascade), `planned_date`, timestamps,
unique per `(user_id, bank_item_id)`. Adding takes the same project/item locks, then one conditional `INSERT ... SELECT` that requires the
bank item and its project to still exist and no review to exist yet: a repeat/concurrent add returns
the existing row, and a project deleted first yields zero rows and `404` with no orphan. Dates change
only through `PATCH`, so a repeated add never moves a date the learner already adjusted. The default
date is the server's current date.

The plan range response gains an additive `reviewEntries` array
(`{id, bankItemId, projectId, title, plannedDate, attemptCount, lastCorrect}`). Task `entries`,
`unscheduledTasks` and the execution summary stay task-only: review items do not alter the task
completion rate or minutes. Merging them into `plan_entries` was rejected because that table's
uniqueness, cascade rules and summary semantics are defined for tasks; a nullable dual-purpose row
would make every existing plan query branch.

Opening a review entry navigates to the practice page; the plan itself stays read-only.

### D4 — Practice reuses the grading rule, not the assessment rows

Extract `grade_single_choice(correct_index, selected_index)` (including the index-range check) into a
shared domain helper used by both `AssessmentService.submit` and the practice path. A practice
submission inserts one `question_bank_attempts` row
(`user_id`, `bank_item_id`, `selected_index`, `is_correct`, `answered_at`); it never touches the
assessment, its score or its answers. Attempts are listed oldest first with a 1-based ordinal.

The item read returns the prompt and options plus, **only after the item has at least one practice
attempt**, the correct option, explanation, sanitized sources and every attempt. Before the first
practice submission the response omits those fields (`revealed: false`), so the practice page cannot
show the answer early. Once revealed, the client shows the original wrong answer (“原始错答”, from the
snapshot's selected index and time) separately from “第 N 次复练” attempts. There is no separate
“practice session” entity in the first increment — one attempt per request is enough to satisfy
“save independent attempts”.

### D5 — Ownership and project boundaries

Every query filters by `user_id`. Bank creation derives the project from the assessment, never from the
request. Listing accepts an optional `projectId`, which must be an owned project (`404` otherwise, not
an empty list). By-id bank/review/practice endpoints return `404` for another account; no endpoint
reveals existence through a different error. Review items and attempts inherit their project through
the bank item and never accept a project from the client.

Deletion is explicit, matching the existing project/assessment transactions: SQLite runs with
`PRAGMA foreign_keys=0` in this application, so `ON DELETE CASCADE`/`SET NULL` must not be relied on.
`ProjectService.delete_project` additionally calls `delete_question_bank_for_project(session, project_id)`,
which deletes attempts, then review items, then bank items for that project in the same transaction
before the assessment cleanup. `AssessmentService.delete` (and the project-deletion path through
`delete_assessments_for_project`) calls `detach_question_bank_from_assessment(session, assessment_id)`,
which sets `assessment_id`/`assessment_question_id` to null for matching items; the snapshot, review
items and attempts stay. Tests verify zero residual rows after both deletions instead of trusting
constraints.

### D6 — HTTP contract

- `POST /api/question-bank/items` `{assessmentId, questionId}` → 201 created / 200 existing.
- `GET /api/question-bank/items?projectId=` → owner's items, optional owned-project filter.
- `GET /api/question-bank/items/{id}` → `{id, projectId, assessmentId, assessmentQuestionId, prompt,
  options, originalSelectedIndex, originalAnsweredAt, revealed}`; when `revealed` is true it also
  returns `correctIndex`, `explanation`, sanitized `source` and
  `attempts: [{selectedIndex, isCorrect, answeredAt}]`. The identifier lets the result page restore
  its collected state from the bank list instead of page memory.
- `POST /api/review-items` `{bankItemId, plannedDate?}` → 201 created / 200 existing.
- `PATCH /api/review-items/{id}` `{plannedDate}` → moved date; same date is a no-op.
- `GET /api/plan?…` → existing fields plus `reviewEntries`.
- `POST /api/question-bank/items/{id}/attempts` `{selectedIndex}` → 201 graded attempt.
- Stable errors: `question_not_wrong` (422), `invalid_correct_index`/`invalid_input` (422), `not_found`
  (404), `invalid_date` (422).

### D7 — Frontend slices

- Result page: incorrect questions get “收藏到题库”; the collected state is read from the project's
  bank list on load, so a refresh keeps “已收藏” with a link to the bank item. Correct questions show
  no action.
- `/question-bank` (nav “题库” under 知识与资源): project filter, loading/empty/error, prompt, first
  wrong attempt, “加入待复习 / 调整日期”, “去复练”.
- `/question-bank/:itemId`: prompt, options, submit, deterministic feedback, explanation, sources
  (unavailable markers included), attempt history (“第 1 次 / 第 2 次”, selected vs correct).
- Study plan: a review section listing `reviewEntries` with date move and “复练” link; task sections
  unchanged.
- Query keys include identity and project; favorite/review/attempt mutations invalidate the bank,
  review/plan and the relevant item, so a refresh and a mutation converge on the same state.

### D8 — Migration numbering

Current head is `0019_mentor_confirm_token`. This change uses `0020_question_bank`; the unimplemented
Lab migrations move to `0021/0022` in its design note. No existing rows are rewritten.

## Risks / Trade-offs

- **Snapshot vs live assessment** → the snapshot is authoritative for the bank; source citations are
  still re-checked so removed files never resurface.
- **Duplicate favorite/review races** → unique constraints plus catch-and-read; tests cover repeats.
- **Plan semantics** → review entries are additive and excluded from the task summary; spec scenarios
  pin this.
- **Grading drift** → one shared helper with tests used by both paths.
- **Large attempt history** → first increment returns all attempts for one item; bounded by learner
  activity, acceptable for a single question.
- **Cross-project leakage** → every query is owner-scoped; foreign project filters are 404.

## Migration Plan

1. Add `0020_question_bank` with the three tables, indexes and constraints; SQLite upgrade/downgrade
   test plus a PostgreSQL check when available.
2. Implement domain + APIs with ownership/duplicate tests.
3. Wire the result-page favorite, bank/plan/practice UI and tests.
4. Run the browser acceptance script; roll back by dropping the three tables (no existing data is
   rewritten).

## Open Questions

- Whether learners should be able to delete a bank item or dismiss a review item: deferred; the first
  increment only adds and reschedules. Removing a project is the existing cleanup path.
- Whether review dates should default to tomorrow or today: today is chosen; the learner can move it.
