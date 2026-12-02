# Tasks

## 0. Design approval and PDF feasibility

- [x] 0.1 Write proposal, design, spec delta, tasks, mixed reading/PDF fixtures and the browser
  acceptance script; record the text-PDF, scanned-PDF, real-Agent and browser-page-jump results in
  `.scratch/immersive-reading-first-batch/pdf-feasibility.md`.
- [x] 0.2 Human review of the focus contract, citation/page semantics, reading-position boundary and
  the PDF decision before implementation.

## 1. Reading text and PDF extraction

- [x] 1.1 Extend `ResourceTextService` with ordered blocks `{paragraphId, text, page?}` and a reading
  text result (`kind`, `pageCount`, `truncated`); keep the existing `pN` splitter and limits for
  TXT/Markdown. Verify deterministic ids, UTF-8 errors and truncated documents.
- [x] 1.2 Add direct `pypdf` dependency and page-wise PDF extraction: 1-based physical pages, global
  `pN` in page order, empty-page markers, 200-page/400k-character limits with coverage
  (`truncationReason`, `pagesProcessed`), `pdf_no_text` only after a complete zero-text pass,
  `pdf_extraction_limited` when a limit stops before any text, and `pdf_encrypted` / `pdf_invalid`.
  Verify the three-page fixture, scanned fixture, 205-page over-limit fixture (200 processed /
  page_limit), 201-page zero-text fixture (`details.coverage` 201/200/0/page_limit on both text
  and segment endpoints), parser errors not `500`, and original bytes still downloadable.
- [x] 1.3 Add `GET /resources/{id}/text?projectId=` and optional `page` on the existing
  `/segments/{paragraphId}` response. Verify ownership/project 404, cross-account 404, TXT page
  `null`, PDF page numbers, and truncation metadata; update backend README.

## 2. Selection focus and evidence

- [x] 2.1 Add migrations `0022_reading_focus`, `0023_reading_context` and data-only
  `0024_reading_context_backfill` (focus ids, inherited-context flag, citation-based repair) with
  SQLite/PostgreSQL upgrade/downgrade and data-upgrade tests; move the Lab handoff to `0025/0026`.
- [x] 2.2 Extend the message request with optional `focus` and validate it server-side: selected
  scope only, resource in the selected snapshot, segment re-read under owner/project, unreadable
  focus rejected before persistence. Verify foreign project/account 404, malformed/non-canonical
  paragraph (`p00`) 422, empty selection focus 404 vs non-focus selected 422, PDF no-text 422 and
  no message rows written on rejection.
- [x] 2.3 Use the verified focus segment as the **only** evidence for that turn, seed exactly one
  citation, persist focus ids on the user message, and rebuild the same evidence on retry. Verify no
  search excerpts are added, the fake runtime quotes only the selected paragraph, retry keeps the
  focus, and retry fails explicitly when the paragraph/resource became unavailable. Verify ordinary
  dialogue remains in history while earlier resource answers are excluded.
- [x] 2.4 Keep prior resource-grounded answers and inherited general restatements out of the model
  history for focus turns, computing the inherited flag after the history budget. Verify “ordinary
  chat, ask A, uncited restatement of A, focus B” on send and retry, plus a resource turn dropped by
  the budget: ordinary chat replays, A and the restatement are excluded, B is the only evidence and
  citation.

## 3. Page-aware citations

- [x] 3.1 Extend citation JSON/schema with optional positive `page` copied only from verified
  evidence; never infer it from model text. Verify backward compatibility for existing citations
  without `page`, PDF citations carry the correct physical page, TXT citations stay page-less, and
  historical `0` / negative / boolean page values are omitted without dropping the citation.
- [x] 3.2 Update `MentorCitation` parsing/rendering to label PDF citations as “第 N 页” and keep
  “第 N 段” for TXT/Markdown. Before navigation, re-read the segment (fresh request), verify project
  permission and quote equality, and only then navigate/highlight; `404` or changed text shows the
  reason and does not navigate. Verify changed/unavailable sources and that opening a cross-resource
  citation does not mutate the session's selected resources.

## 4. Reading page and shared mentor panel

- [x] 4.1 Extract shared message/citation rendering (`MentorMessageItem`) and build a compact
  `ReadingMentorPanel` on the existing stream hook, preserving send/stop/retry; verify mentor
  component and E2E scenarios (send, stop, retry, citations, scroll) still pass.
- [x] 4.2 Add `/read/:resourceId` with reading/mentor split layout, mobile tabs, paragraph blocks
  with `data-paragraph-id`, PDF page sections with `data-page`, unreadable/scanned notice and
  original download. Verify loading/404/unreadable states and TXT/PDF rendering.
- [x] 4.3 Add resource-detail “沉浸阅读” entry with single/multiple project handling. Verify direct
  navigation with one project, project picker with several, and no entry for a resource with no file.
- [x] 4.4 Implement single-paragraph selection and the focus chip/composer flow; reject multi-block
  selections with a hint. Verify the request carries only `{resourceId, paragraphId}`, the fake
  runtime answer uses the selected quote, and no request is sent for a cross-paragraph selection.

## 5. Citation jump, highlight and reading position

- [x] 5.1 After the D3 verification passes, navigate/scroll to the cited paragraph and apply a
  visible temporary highlight; cross-resource navigation carries project/session/paragraph only.
  Verify the highlighted block text equals the verified quote, wrong ids are impossible, and opening
  the reading page or a cross-resource citation leaves the session's selected resources unchanged.
- [x] 5.2 Persist reading position in `localStorage` keyed by authenticated user, project and
  resource; restore after refresh, prefer an explicit citation target, and fall back safely when
  storage/paragraph is missing. Verify against a long document whose target starts outside the
  reading viewport: reload restores the saved `scrollTop`/paragraph, account/project isolation holds
  and positions are not shared across resources.
- [x] 5.3 Surface unavailable or changed citations as unavailable without fabricated text/location,
  and handle the reading page’s 404/unreadable download path. Verify after project unlink and after
  replacing the file text (quote mismatch).

## 6. Acceptance, regression and review

- [x] 6.1 Complete `frontend/e2e/immersive-reading.spec.ts` (remove `fixme`) covering Markdown
  reading/selection/one-citation/highlight/restore with `reading-long.md` (target initially outside
  the viewport, compare restored `scrollTop`), text-PDF page-2 citation, scanned-PDF download with a
  byte-for-byte comparison, and the 205-page PDF coverage warning.
- [x] 6.2 Run full backend/frontend suites, Ruff/format/mypy, frontend typecheck/lint/build, both
  question-bank E2E specs and the new reading spec; record commands and results under
  `.scratch/immersive-reading-first-batch/verification-log.md`.
- [x] 6.3 Human acceptance of reading → selection question → citation jump/highlight → refresh
  restore, including the PDF page and scanned boundaries. Accepted 2026-11-30: the B → A → B
  round trip scrolls to the off-screen `p50` and highlights it without a refresh, the session's
  selected resources stay unchanged, and the 16 reading/mentor/question-bank Playwright cases pass.
  Record: `.scratch/immersive-reading-first-batch/frontend-verification.md`.

## Acceptance cases

Fixtures: `frontend/e2e/fixtures/reading-long.md` (60 paragraphs; `LONG-RESTORE-P50`),
`reading-multipage.pdf` (3 text pages, page markers `PAGE-ONE/TWO/THREE`), `reading-scanned.pdf`
(image only), `reading-over-limit.pdf` (205 pages).

| # | Case | Expected |
| --- | --- | --- |
| 1 | Open Markdown resource in its project | Paragraphs render in order as `p0…pN`; title/source shown; original downloadable |
| 2 | Open with foreign account or wrong project | `404`; no text or existence disclosure |
| 3 | Select within `p2` and ask | Server uses only `p2`; fake answer quotes exactly that paragraph; exactly one citation stores `p2`; no other evidence |
| 4 | Select across two paragraphs | UI asks to select one paragraph; no request |
| 5 | Activate citation for `p2` | Segment re-check passes; reading pane scrolls to `p2`, highlights it; text equals quote |
| 6 | Activate citation to another resource | Opens that resource’s reading page with project/session; highlights cited paragraph |
| 7 | Remove cited resource from project | Citation shows unavailable; no fabricated text/location |
| 8 | Refresh after scrolling to `p50` in a 60-paragraph document | Target is initially outside the viewport; reload restores the saved `scrollTop` and `p50` |
| 9 | Arrive via citation while a position exists | Citation paragraph wins over remembered position; cross-resource navigation does not change session selection |
| 10 | Switch account or project | No previous position applied |
| 11 | Open 3-page text PDF | Three page sections in order; page-2 paragraphs report page `2` |
| 12 | Ask from selected page-2 PDF paragraph | Citation carries paragraph + page `2`; jump lands in page-2 section |
| 13 | PDF page with no text | Page marked “no extractable text”; no citation points to it |
| 13a | 205-page PDF | Only first 200 pages processed; coverage `200/205`, `truncated`, `page_limit`; warning shown; page 201 absent |
| 14 | Open scanned PDF | After a complete zero-text pass, explicit likely-scan/`pdf_no_text` notice; selection disabled; downloaded bytes equal the fixture |
| 14a | Extraction stops before any text due to a limit | `pdf_extraction_limited`, not `pdf_no_text`; coverage shown; original downloadable |
| 15 | Existing TXT citation without page | Still labels “第 N 段”; component stays backward compatible |
| 16 | Citation text changed after file replacement | Re-check detects quote mismatch; shows changed reason and does not navigate |
| 17 | Retry a focus answer after resource unlink | Explicit failure; no fallback search and no fabricated citation |

## Workflow follow-up

- Do not start implementation before 0.2 is approved.
- Keep web pages, audio/video, OCR, saved highlights and cross-device position sync out of this batch.
- Update the Lab migration handoff if another migration lands first.
