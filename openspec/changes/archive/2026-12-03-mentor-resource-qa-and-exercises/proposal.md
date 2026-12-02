# Proposal

## Why

Imported TXT/Markdown resources are currently only files: the mentor cannot read them, answers cannot
cite exact passages, and creating a quiz from a resource is manual. Learners need one traceable path
from source material to explanation, practice and assessment.

## What Changes

- Add a resource-detail "ask the mentor" entry that carries the resource and current project into the
  existing project mentor session and shows the selected material.
- Add read-only resource tools: ownership/project checks, deterministic TXT/Markdown paragraph
  extraction, bounded excerpts and stable citation identifiers.
- Persist and verify answer citations; the UI can expand the exact source paragraph, and unreadable
  material reports a reason while preserving file download.
- Add bounded generation of a two-question single-choice exercise draft with prompt, options, correct
  answer, explanation and source evidence. Generation is validated before preview.
- Confirm the draft explicitly through the existing assessment service; repeated confirmation is
  idempotent and yields one assessment. Existing answer, grading and result pages are reused.
- Keep Mentor tools read-only; exercise generation is a separate service, not a write tool.
- No changes to Lab, and no weakening of existing authentication, ownership or assessment rules.

## Capabilities

### New Capabilities

- `mentor-resource-learning`: project-bound resource reading, traceable citations and exercise drafts
  that become assessments only after explicit confirmation.

### Modified Capabilities

None at the main-spec level. This change builds on the existing `mentor-session`, `resource-domain`
and `assessment-domain` changes without redefining their requirements.

## Impact

- Backend: `app/domain/mentor_tools.py`, a resource-text/citation service, mentor session selection,
  exercise-draft service/API, assessment source metadata, migration.
- Frontend: resource detail entry, mentor workspace source panel/citation cards, exercise draft
  preview/confirm, existing assessment flow.
- Tests: backend tools/ownership/idempotency, frontend component tests, browser E2E.
- No new external dependencies or services; no Lab changes.
