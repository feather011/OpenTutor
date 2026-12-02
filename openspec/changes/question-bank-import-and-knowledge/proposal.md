# Proposal

## Why

The question bank currently only holds wrong answers collected from assessments. Stage 2 also needs
existing question sets (CSV) and a way to organise both imported and collected questions by the
project's knowledge nodes. Without a preview that separates valid, duplicate and broken rows, and
without duplicate-resistant import, a repeated file would pollute the bank and the learner could not
tell what will be saved.

## What Changes

- Add a two-step CSV import: a side-effect-free preview that classifies every row as importable,
  duplicate or invalid (with line numbers and reasons), then an explicit confirmation that saves only
  the valid, non-duplicate rows. Importing the same file again adds nothing.
- Make imported questions first-class bank items: they can be reviewed, practised and filtered, but
  they have no original assessment or wrong answer. The UI states that honestly instead of inventing
  an original attempt.
- Let a bank item link to the project's existing knowledge nodes and filter the bank by node. Links
  are owner- and project-scoped; deleting a node keeps the question.
- Cover ownership, cross-project rejection, deleted-node retention and refresh persistence in the
  design and acceptance cases.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `question-bank`: adds CSV import, imported-question semantics and knowledge-node association to the
  existing collection/review/practice capability.

## Impact

- Backend: migration `0021_question_bank_import`, imported-item fields and fingerprints, knowledge
  link table, import preview/confirm endpoints, node link/filter endpoints, explicit cleanup on node
  and project deletion.
- Frontend: import dialog with row-level preview, imported badge and honest practice view, node chips
  and node filter on the bank page.
- Tests: CSV parser/classification, duplicate and concurrent import, ownership and deletion,
  component tests, a reusable mixed CSV fixture and a browser acceptance script.
- No change to assessment grading, review scheduling or practice grading semantics.
