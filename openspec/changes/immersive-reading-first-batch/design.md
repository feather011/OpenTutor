# Design

## Context

See `proposal.md` for motivation and `specs/resource-reading/spec.md` for the behavior contract.

Current state that shapes this design:

- `ResourceTextService` extracts deterministic `pN` paragraphs from UTF-8 TXT/Markdown; `pN` is the citation and segment identifier. PDFs are rejected as `unsupported_format`.
- Mentor resource answers are grounded in server-selected evidence; citations are seeded from evidence by `MentorService._record_citations`, never parsed from model text. Citations currently carry `{resourceId, paragraphId, quote, sourceName}`.
- The mentor workspace (`MentorWorkspacePage`, 839 lines) owns session selection, streaming, message rendering and citations; there is no reusable conversation panel.
- Resource access already requires ownership and a project link; removing the resource from the project makes segment expansion return `404`.
- Dev DB has an active DeepSeek credential for `demo`; the fake runtime returns the first evidence quote and is suitable for deterministic browser acceptance.

## Goals / Non-Goals

**Goals:**

- One screen for original text and the project mentor, with server-verified selection evidence and citation navigation.
- Stable paragraph ids across TXT/Markdown and text PDFs; PDF citations also carry physical page numbers.
- A reading position that is convenient but explicitly non-authoritative.
- A measured PDF decision, including a scanned-PDF failure mode, before implementation.

**Non-Goals:**

- OCR, web pages, audio/video, annotations/highlights saved as learning evidence, cross-device position sync.
- Native PDF embedding as the reading surface (see D5).
- Replacing the existing mentor session model or AgentScope runtime.

## Decisions

### D1 — A dedicated reading-text API over the existing extractor

Add `GET /api/resources/{id}/text?projectId=` returning ordered blocks:

```json
{
  "resourceId": "…", "title": "…", "sourceName": "…", "kind": "text|pdf",
  "pageCount": 3,
  "paragraphs": [{"paragraphId": "p0", "text": "…", "page": 2}],
  "truncated": false
}
```

`paragraphId` remains the only cross-system locator. Existing `GET /segments/{paragraphId}` stays for citation expansion and gains optional `page`. TXT/Markdown blocks have `page: null`; PDF blocks have a 1-based physical page. The endpoint reuses the existing limits (2000 chars/paragraph, 5000 paragraphs) and enforces ownership plus project link.

Alternative: reuse only the single-segment endpoint and request paragraphs one by one. Rejected: the reading page needs the whole document for layout, scroll position and page sections; N requests also recompute extraction N times.

### D2 — Selection focus is a server-resolved evidence item, not client text

`POST /mentor/sessions/{id}/messages` gains optional:

```json
"focus": {"resourceId": "…", "paragraphId": "p3"}
```

Rules:

- `focus` is only valid with `answer_scope: "selected"`, and the resource must be in the session's selected snapshot at request time. An empty snapshot is treated as “not selected” and returns `404`; the non-focus selected-scope empty-selection `422` remains unchanged.
- The server loads the paragraph through `ResourceTextService.segment(user, resource, paragraph, project)`. Unreadable PDF/TXT yields the existing `resource_unreadable` `422` **before** any message row or model call is written.
- The verified segment is the **only** evidence item for this turn: no resource search runs and no other excerpt is appended. Exactly one citation is seeded from it, so the answer cannot drift to other paragraphs and the model never writes locators.
- The paragraph id must be canonical (`p0`, `p1`, …). Non-canonical forms such as `p00` are rejected with `422 invalid_segment` before persistence, so no citation can point at an id the reading text does not expose.
- The user message stores `answer_focus_resource_id` / `answer_focus_paragraph_id`; retry rebuilds the same focus and fails explicitly if the paragraph is no longer readable or linked. Migration `0022_reading_focus` adds two nullable columns to `mentor_messages`.
- Each user turn also records `answer_context_has_resource`: whether the model history for that turn contained resource material. The history builder first applies the message/character budget, then computes the flag from the messages actually retained; a resource turn dropped by the budget does not taint a later ordinary turn. A general turn whose retained history included resource material is marked even when it cites nothing, and focus history excludes it.
- Migration `0023_reading_context` adds the boolean and marks direct resource-scoped turns. Data-only `0024_reading_context_backfill` repairs already-upgraded databases by pairing old user turns with completed assistant citations (false→true only).
- The client may display the selected text, but only the server-resolved quote enters evidence.
- Focus turns MUST NOT receive prior resource-grounded answers in model history: those messages may contain other documents' quotes. The history builder excludes resource-scoped turns, assistant turns with citations, and general turns whose `answer_context_has_resource` is true. That flag is set when the history sent to a general turn contained resource material, so an uncited restatement of A is still excluded. Truly independent ordinary dialogue (flag false) is preserved. Verify “ordinary chat, then ask A, then a general restatement, then focus B” on send and retry: ordinary chat is replayed, A and the restatement are excluded, B is the only evidence, and only B's citation is stored.

Alternative: put the selection text into the chat message. Rejected: it would let arbitrary text masquerade as a citation, and retry/citation verification would lose the exact source.

### D3 — Citations carry optional page metadata; jumps use paragraph ids

`MentorCitation` gains optional `page` (positive integer, PDF only). `_record_citations` accepts `page` only from server evidence, stores it in the existing citations JSON, and the response schema exposes it. Frontend labels `第 N 页` when present, otherwise `第 N 段`.

Before any navigation, the citation component re-reads the paragraph through the existing segment API (fresh request, not stale cache) and compares the current text with the stored quote. Only when the project permission holds and the text matches does it navigate: same-resource citations scroll/highlight in place, cross-resource citations open `/read/{resourceId}?projectId=…&session=…&paragraph=pN` and highlight there. A `404` or mismatch shows a stable unavailable/changed reason and does not navigate. Opening a reading page or a cross-resource citation only navigates; it does not mutate the session's selected resources.

The page always comes from extraction metadata, never from model output. Existing citations without `page` remain valid. The public schema requires a strict positive integer; when reading historical citation JSON, any other value (`0`, negative, boolean, string) is omitted while the quote and locator fields are preserved. A resource deleted or unlinked still yields `404` when verified.

### D4 — Reading position is local, scoped by identity, project and resource

Store `{paragraphId, offset, updatedAt}` in `localStorage` under
`opentutor.reading-position.v1.<userId>.<projectId>.<resourceId>`. The key is derived from the authenticated identity already used for cache dimensions; no cross-account reuse is possible. Capture on scroll (throttled) and on citation jump; restore in a layout effect after text loads. If the paragraph no longer exists or storage is unavailable, fall back to the top (or the explicit citation target). This is intentionally not a database table: it is not evidence/mastery and cross-device sync is out of scope.

Alternative: server table. Rejected for this batch because it adds a second migration and implies authoritative learner state without a product need.

### D5 — PDF feasibility outcome: page-wise text extraction in-app, no native viewer

Measured on 2026-11-29 (details in `.scratch/immersive-reading-first-batch/pdf-feasibility.md`):

- A 3-page text PDF extracted page-by-page with `pypdf` (`47/59/46` chars), markers `PAGE-ONE/TWO/THREE` isolated per page.
- A raster-only PDF (one page) yielded `0` chars on every page.
- The real `demo` DeepSeek credential answered a page-2 question from all three pages of evidence correctly (`第 2 页`, quoted the page-2 key sentence; no page-1/3 markers), in ~4.0 s.
- System Chrome honors `#page=2`/`#page=3` and renders the requested page (screenshots captured). Playwright's bundled Chromium downloads the PDF instead of rendering it, so browser acceptance must not depend on the native PDF viewer.

Decision:

- Add `pypdf` as a direct backend dependency. Extract each page in order; split page text with the existing paragraph splitter; assign global `pN` in page order and attach `page = index + 1`.
- Hard limits per resource: **200 physical pages**, **400,000 extracted characters**. Stop at the page boundary or when the character budget is exhausted; return `coverage = {pageCount, pagesProcessed, textChars, truncated, truncationReason: page_limit|char_limit}`. The reading page shows “仅处理了前 N 页 / 部分文本” when truncated.
- Render extracted text in the reading page, not an embedded PDF. This gives consistent selection, highlighting, scroll restore and acceptance in Playwright.
- Physical page index is authoritative; printed page labels are never inferred.
- Empty pages inside a text PDF are rendered with an explicit "本页没有可提取的文本" block and cannot be cited.
- `pdf_no_text` is only valid after a **complete** pass over every page with zero text. If a limit stops extraction with zero text (later pages unexamined), return `pdf_extraction_limited` with `details.coverage` (e.g. 201 pages / 200 processed / 0 chars / `page_limit`); the full-text and segment endpoints must surface identical details, and the original stays downloadable. Encrypted/unparsable PDFs map to `pdf_encrypted` / `pdf_invalid`; parser exceptions must never become `500`.
- The original file remains downloadable; the reading page offers download and, in browsers that render PDFs, an optional "在浏览器打开原件到本页" link using `#page=N`.
- Extraction is on demand; no extracted-text cache in this batch. The 10 MB upload limit bounds the cost, and the page/character limits bound parser work.

Alternative: store extracted page text in a new table. Deferred: requires another migration and invalidation rules; on-demand is acceptable at 10 MB first.

### D6 — Reading page composes reading and a shared mentor conversation panel

New route `/read/:resourceId?projectId=&session=&paragraph=`. Desktop: reading pane + 380–420 px mentor panel; mobile: tabs. Resource detail gains "沉浸阅读": one linked project navigates directly, multiple projects reuse the existing project picker.

Opening from the detail page creates/reuses the project session and navigates with it, but does **not** mutate its selected resources. A cross-resource citation or direct URL likewise only navigates. When the learner actually sends a focus question, the reading page ensures the resource is in the session's selected snapshot through the existing session-resource endpoint, then sends the focus; the server still validates membership. Reading itself does not require a credential; asking shows the existing credential-required state.

Extract the message/citation rendering into a shared `MentorMessageItem` used by both pages. A compact `ReadingMentorPanel` uses the existing `useMentorStream` hook and the same message rendering, with send/stop/retry and a focus chip; `/mentor` keeps its session/source/chrome around the shared item. The full 839-line workspace is not moved, avoiding a risky wholesale refactor while still sharing streaming and citation presentation.

Selection: listen to `selectionchange`/`mouseup`; resolve the anchor and focus nodes to the nearest `[data-paragraph-id]`; only a selection whose endpoints share one block is accepted. Show a floating "问导师" control; clicking sets a focus chip and focuses the composer. Multi-block selection shows a hint and does not send.

### D7 — Boundaries and failure behavior stay server-enforced

- Reading text and focus both require the authenticated owner and an active project link.
- Citations only enter through verified evidence; focus is re-read at send time.
- Unlink/delete after load returns `404` on the next text/segment/focus request; the UI shows unavailable rather than stale content.
- Page numbers appear only when extraction produced them.

### D8 — Acceptance uses fake runtime and real fixtures

Browser acceptance (`frontend/e2e/immersive-reading.spec.ts`) uses the existing fake mentor runtime, which echoes the first evidence quote; with focus-only evidence this deterministically verifies the one selected paragraph. PDF/Agent feasibility is recorded separately with the real credential. Fixtures: `reading-long.md` (60 paragraphs; target paragraph is initially outside the reading viewport), `reading-multipage.pdf`, `reading-scanned.pdf`, `reading-over-limit.pdf` (205 pages, exercises the 200-page cap). The acceptance script compares the downloaded scanned PDF byte-for-byte and checks the restored `scrollTop`/paragraph after reload.

Acceptance selectors: `reading-pane`, `reading-paragraph[data-paragraph-id]`, `reading-page[data-page]`, `reading-select-ask`, `reading-mentor-panel`, `reading-composer`, `reading-send`, `mentor-citation`, `citation-jump`, `reading-highlight`, `reading-unreadable`, `reading-download`.

## Risks / Trade-offs

- **pypdf extraction quality varies** → feasibility covers simple text pages; keep per-page empty detection, never guess missing text, and treat parser errors as stable `4xx`.
- **Paragraph ids may change if the file is replaced** → resource content is immutable in the current model; if replacement is added later, invalidate stored positions and treat old citations as changed.
- **Physical vs printed page mismatch** → always label "PDF 第 N 页" and document that it is the file page; never claim a printed page.
- **Native PDF viewer differences** → product renders extracted text; the `#page` link is a convenience only.
- **Refactoring the mentor workspace can regress chat** → extract in one behavior-preserving step with existing mentor tests plus new panel tests; keep SSE/stop/retry semantics unchanged.
- **On-demand PDF extraction cost** → 10 MB cap plus 200-page/400k-character limits bound work; coverage warns when later content is unprocessed. Revisit caching if real documents show latency.
- **localStorage unavailable/cleared** → reading still works from the top; position is explicitly non-critical.
- **Migration numbering** → `0022_reading_focus` is taken by this change; Lab's planned migrations move to `0023/0024` (handoff noted in its design).

## Migration Plan

1. `0022_reading_focus`: add nullable `answer_focus_resource_id`, `answer_focus_paragraph_id` to `mentor_messages`; downgrade drops them. No backfill, no data rewrite.
2. `0023_reading_context`: add `answer_context_has_resource`; backfill resource-scoped turns and general turns after the first resource turn conservatively. Downgrade drops it.
3. `0024_reading_context_backfill`: data-only repair for existing databases; no schema change. Downgrade leaves flags intact.
4. Declare `pypdf` in backend dependencies; no schema change for PDF text.
5. Update Lab design handoff to `0025/0026`.
6. Rollback: downgrade `0024` (no-op) then `0023`/`0022` is safe (flags/columns are metadata); extracted text is derived, so no data loss.

## Open Questions

None for this batch. Cross-device position sync, OCR and cached extraction are explicitly deferred.
