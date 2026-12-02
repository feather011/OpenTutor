# Proposal

## Why

Stage 1 produces assessments from selected resources, but a wrong answer currently disappears into a
result page. Learners need a small, durable loop from “I got this wrong” to “collect it, schedule it,
practise it again, and compare both attempts” without inventing a parallel assessment system.

## What Changes

- Add “favorite this question” on the result page for questions the learner actually answered
  incorrectly. A favorite stores a snapshot in the project's question bank; repeating it returns the
  same bank item.
- Add review scheduling: a bank item can be placed on a date, moved to another date, and appears in
  the existing study plan for its range. Opening it from the plan leads to practice.
- Add re-practice: answering a bank item uses the same single-choice grading rule as assessments,
  but each attempt is stored independently and never mutates the original assessment.
- Show both attempts for a bank item (selected answer, correctness), the explanation, and source
  citations that are re-checked against the current project on every read.
- Keep all state server-side and owner-scoped; deleting a project removes its bank and review items.

## Capabilities

### New Capabilities

- `question-bank`: wrong-answer collection, review scheduling and re-practice attempts for a project,
  including their projection into the study plan and source-access rules.

### Modified Capabilities

None. The `study-plan` capability keeps its task-placement requirements; review entries are additive
data in the same range response and are owned by `question-bank`.

## Impact

- Backend: new `question_bank_items`, `review_items`, `question_bank_attempts` tables (migration
  `0020`); a small shared grading rule extracted from the assessment service; new bank/review/practice
  endpoints; the plan range response gains `reviewEntries`.
- Frontend: result-page favorite action, a question-bank page, practice page with attempt comparison,
  and a review section in the study plan.
- Tests: ownership and duplicate-operation API tests, grading/practice tests, source-removal checks,
  component tests and one browser acceptance script.
- No change to existing assessment creation, grading, submission or result contracts.
