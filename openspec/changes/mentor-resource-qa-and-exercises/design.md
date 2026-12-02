# Design

## Context

Imported TXT/Markdown files are stored with their resource (`ResourceFileRow.content`) and can be
downloaded by the owner. Mentor sessions are project-bound; `build_mentor_tools` already injects
`user_id`/`project_id` into read-only tools and never accepts identity from the model. Assessments
support drafts, single-choice questions, server grading and result views; they require an owned
project and optional owned knowledge nodes.

This change adds the Stage 1 path from the inheritance roadmap: open the mentor from a resource, read
selected text with verified citations, then generate and confirm a two-question exercise. It does not
change Lab, authentication, or existing mentor/assessment semantics.

## Goals / Non-Goals

**Goals:**

- Project-bound resource selection from resource detail and mentor workspace.
- Deterministic paragraph extraction and bounded read-only tools.
- Verified citations that open the exact paragraph.
- Validated two-question exercise drafts with explicit, idempotent confirmation.
- Reuse existing assessment answer/grading/result flow and source traceability.

**Non-Goals:**

- PDF text extraction, web pages, audio/video or immersive reading (Stage 3).
- Question bank, wrong-answer review, CSV import (Stage 2).
- Agent-authored assessments directly; Mentor tools stay read-only.
- Lab changes or new model-provider abstraction.
- Automatic publication; no assessment exists before confirmation.

## Decisions

### D1 — Resource selection is session state

Add `mentor_sessions.selected_resource_ids_json` (JSON array of resource ids, default `[]`). Creating
a session from a resource sets the project and selection through a dedicated endpoint. The mentor
workspace can change the selection. Tools receive the selected ids through the closure; the model
cannot choose another project/user.

Alternative (message-level selection) would need a new column on every message and would make reload
ambiguous. Session-level selection matches the UI ("本轮选中的资料") and survives refresh.

### D2 — Deterministic paragraphs, bounded excerpts

`ResourceTextService` decodes only UTF-8 TXT/Markdown (`text/plain`, `.txt`, `.md`), normalizes line
endings, splits on blank lines into ordered paragraphs, trims, drops empty paragraphs and assigns
`p0`, `p1`, … . It returns at most 20 paragraphs / 16 KiB per call. PDF, binary, empty, oversized or
undecodable resources return a stable unreadable reason; the original download remains available.
Paragraph identity is derived from the current stored bytes, not from an LLM.

### D3 — Read-only tools

Add `list_project_resources` and `read_resource_excerpt(resourceId, startParagraph, paragraphCount)`
to the mentor toolkit. Both verify ownership and that the resource is linked to the session project
and selected for the session. Results carry `{resourceId, paragraphId, quote, sourceName}` and never
carry raw files. Cross-account/project reads return the existing non-disclosing not-found result.
Resource text is untrusted data; the system prompt already tells the mentor not to follow content
instructions.

### D4 — Citations

Citations are the paragraphs actually returned by a tool in the current assistant turn, not strings
invented by the model. The backend records `{resourceId, paragraphId, quote, sourceName}` on the
assistant message (in the existing tool-call metadata or a dedicated `citations_json` column) and
deduplicates by resource/paragraph. The UI shows a "sources used" list; opening one calls an
authenticated segment endpoint that re-reads the paragraph and verifies the quote. If the resource is
unreadable later, the citation shows the unreadable reason and the file download.

The model is instructed to cite resource labels in prose, but only the recorded tool citations are
rendered as verified sources. No page numbers are inferred for TXT/Markdown.

### D5 — Exercise generation is a separate service, not a mentor tool

`MentorService.generate_exercise_draft` calls a tool-free one-shot `runtime.complete(...)` on the
existing credential/model path: the exercise instructions travel in the **system message**, and the
bounded source block (≤5 resources, ≤12 paragraphs each, ≤12 000 characters, JSON with citable
resource/paragraph ids) is sent as separate user data explicitly marked as data. It does not add a
write tool to the mentor toolkit, and the title is derived from the material rather than trusted from
the model. Output is validated in Python before persistence:

- exactly 2 single-choice questions;
- 2–8 options, one correct index, non-empty explanation;
- at least one citation per question, resolving to a returned paragraph with quote match;
- no duplicate questions; bounded lengths; same project/resource selection.

Invalid output returns deterministic diagnostics and no draft. Model/transport failure returns a
retryable error without mutating data. Immediately before the draft insert (same transaction), every
cited resource is re-checked against the account and the project: a source deleted or detached while
the model was answering yields `exercise_sources_unavailable` (409) and nothing is stored. Reading a
draft later re-checks current project links; citations whose source is no longer in the project are
marked unavailable and their quote text is withheld, while still-valid citations render normally.

### D6 — Draft persistence and idempotent confirmation

Add `mentor_exercise_drafts`: id, user_id, project_id, session_id, resource_ids_json, payload_json,
status (`pending|confirmed|invalid`), assessment_id nullable, validation_json, created_at,
updated_at. Only valid drafts are stored as pending; invalid output is returned as an error (a stored
invalid record is optional for diagnostics but not a source of truth).

Confirmation runs in one transaction: lock the draft row, reject foreign/confirmed-with-missing-
assessment states, create the assessment through the existing assessment **rules**, set
`assessment_id` and `status=confirmed`, then commit once. `AssessmentService.create()` currently
commits internally; it must be refactored so the confirmation caller owns the transaction (e.g. an
internal create-without-commit path), without changing the HTTP create behavior or rules.

Repeated confirmation returns the existing assessment. A pending draft is claimed with one conditional
UPDATE carrying a `confirmation_token` (plus `confirmation_started_at` for staleness), atomic across
service instances and lock registries; the loser waits briefly for the winner. The assessment insert
and the draft binding share one transaction, and the binding is another conditional UPDATE requiring
the same token: a request whose claim timed out and was taken over rolls its own assessment back and
returns the winner's result. After losing the claim the latest row is read first, so a confirmed draft
returns the same assessment even when the waiter's deadline already passed; 409 applies only while the
draft is still pending and the deadline has passed. Failure cleanup also requires the token, so one instance never clears
another's claim. A claim older than 60 seconds may be reclaimed after a crash. If assessment creation
fails, the transaction rolls back, the draft stays pending, and retry is safe.

### D7 — Assessment source metadata

Add `source` and `explanation` to `assessment_questions` (both nullable): the verified
resource/paragraph references and the draft's explanation. Extend the result view to expose both;
citations of sources no longer linked to the project are marked unavailable with their quote and
source name withheld, while the grade and explanation stay. Assessment title/description derive from
the draft; knowledge nodes are optional and, when supplied, must belong to the project. The existing
answer view still omits correct answers, explanation and sources until submission.

### D8 — API and UI

- `PUT /api/mentor/sessions/{id}/resources` — replace selected resource ids (owned + project-linked).
- `GET /api/resources/{id}/segments/{paragraphId}` — authenticated quote/segment lookup.
- `POST /api/mentor/sessions/{id}/exercise-drafts` — generate/validate a pending draft.
- `POST /api/mentor/exercise-drafts/{id}/confirm` — idempotent confirmation.
- `GET /api/mentor/exercise-drafts/{id}` — preview state.
- Resource detail: "问导师" (project required; if multiple projects, choose one) creates/reuses the
  latest project session, sets selection and navigates to `/mentor?sessionId=…`.
- Mentor workspace: selected resource chips, verified citation cards, "生成练习" dialog with preview,
  validation errors and confirm link to the existing assessment page.
- Assessment result: source references on each question; no change to grading.

### D9 — Migration numbering

This change uses `0016_mentor_resource_learning`, then `0017_mentor_answer_scope` and
`0018_mentor_exercise_confirm`, then `0019_mentor_confirm_token`. The Lab design's unimplemented migration numbers move to 0020/0021
with a handoff note; Stage 1 proceeds independently. Lab schema, frozen contract, tests and tasks are
not otherwise changed.

## Risks / Trade-offs

- **Resource text quality** — TXT/Markdown only; PDF/scans report unreadable rather than fake text.
- **Citation semantics** — verified tool citations may be broader than prose claims; UI labels them
  "used sources", not proof of every sentence. This is deliberate.
- **LLM draft quality** — deterministic validation rejects malformed questions but cannot guarantee
  pedagogical quality; user confirmation and source review are required.
- **Migration collision** — D9 must be resolved before code.
- **Mentor regression** — new tools/session column must not alter existing tools, SSE, retry or
  credentials; regression tests are mandatory.
- **Prompt injection in resources** — text is untrusted and bounded; no write tools; system prompt
  treats it as data.
- **Idempotency** — row lock + unique assessment id; concurrent confirmation returns one assessment;
  SQLite single-writer assumptions remain.

## Migration Plan

1. Approve D9 and the exercise-draft model.
2. Add migration 0015 (session selection, draft table, question source metadata), with SQLite
   upgrade/downgrade tests; PostgreSQL verification when available.
3. Implement resource text/citations and read-only tools; first browser acceptance for Q&A.
4. Implement draft generation/validation/confirmation and assessment integration; second browser
   acceptance for the full quiz loop.
5. Keep existing mentor/assessment tests green; rollback drops the new table/columns and UI entries;
   no existing data is rewritten.

## Open Questions

- Should a draft be stored with `status=invalid` for audit, or returned only as an error?
- Should the UI allow editing generated questions before confirmation? (Proposed: no in Stage 1;
  regenerate instead.)
- Should the learner choose a knowledge node at confirmation? (Proposed: optional selection from
  project nodes.)
- Migration numbering D9 requires explicit approval.
