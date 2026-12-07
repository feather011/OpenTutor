# Design

## Context

See `proposal.md` for motivation. The relevant current state, verified in the repository:

- `backend/app/domain/safe_public_fetch.py` already implements public-IP classification, DNS pinning, TLS hostname checks, peer-address verification, hop-by-hop redirect validation, a 20-second total deadline, header limits and a 10 MiB body limit. It sends `Accept-Encoding: identity`, rejects any other content encoding, and its `_validate_content` explicitly rejects `text/html`. The fetch path is not a public seam: tests monkeypatch the private `_request_one`.
- `backend/app/domain/resource_text.py` reads only uploaded `.txt`, `.md`, `.markdown` and `.pdf` bytes through `resource_files`. Paragraph IDs are deterministic `pN` values derived from that stored content; `ResourceSearchService` and mentor focus/citations both go through this service.
- `backend/app/domain/resource_search.py` pre-filters by `resource.file.name` suffix and skips resources with no file. `mentor.py` re-reads focus paragraphs through `ResourceTextService.segment`; the reading page verifies citation quotes through the segment API before navigating.
- The resource model already has a `web` type and `source_url`, but no snapshot storage. `ResourceDetailPage` opens the source with `rel="noreferrer"`; the reading page always offers a file download and only enables quick practice when a file exists.
- Migration head is `0034_mentor_suggestions`. The learning-path candidate table demonstrates the project's pattern for draft-owned binary candidates, but it is bound to a path draft and is not reusable as a general resource preview.
- Current verification baseline: backend 840 tests, frontend 1025 tests, OpenSpec 40/40 after adding this change.

Feasibility evidence (`.scratch/web-immersive-reading/feasibility.py`, run with `uv run --with trafilatura python`):

- `trafilatura 2.4.0` (Apache-2.0, Python >=3.10) extracted a Chinese article title and three paragraphs, removed script/style/nav/footer markers, and returned no body for a JavaScript-only shell.
- A bounded gzip decoder rejected a compressed body that expands past 10 MiB, while normal gzip and gb18030 content decoded successfully.
- The feasibility script's `_request_one` injection only exercised the redirect loop; it bypassed DNS and peer policy and is **not** the proposed test seam. That shortcut proves the loop shape, not SSRF enforcement; the design places the seam below policy and tests the production policy chain separately.
- Real public-network smoke is not available on this machine: `example.com` resolves to `198.18.1.66`, a non-public fake-IP address, and the production resolver correctly rejected it. The design must not bypass that check to make a smoke test pass.

## Goals / Non-Goals

**Goals:**

- One shared, auditable public transport for existing file downloads and the new HTML preview; no second SSRF implementation.
- A preview that is useful before commit, and a confirm transaction that creates exactly one immutable snapshot resource.
- Reading, focus, retrieval and citation verification through the existing text/paragraph contract.
- Explicit, tested failure and truncation states instead of best-effort content.

**Non-Goals:**

- Rendering the live page, executing JavaScript, loading subresources, authentication, paywall bypass, crawling or search.
- In-place snapshot refresh or a historical-version browser.
- Reworking the mentor runtime, reading page or citation pipeline beyond the text-source seam.
- Enabling quick practice or PDF-style page numbers for web snapshots in this increment.

## Decisions

### D1. Split policy from the network boundary; inject only the boundary

Refactor the existing fetcher into layers with stable behavior:

- `safe_public_policy.py`: URL parsing/validation, DNS resolution and public-address selection, redirect target validation and the peer-address check. This layer is never injectable.
- `public_connection.py`: the only injected seam: `connect(validated_url, address) -> streams`. The production default is `asyncio.open_connection` with the validated address and TLS server hostname. A test double can supply bytes, but it receives only a destination that already passed policy.
- `safe_public_transport.py`: request construction, response parsing, redirect loop, deadline, header/body limits, bounded decompression and content-type handling, built on policy + connection.
- `safe_public_fetch.py`: the existing `fetch_public_file` facade keeps PDF/TXT/Markdown validation and its public functions unchanged for callers and regression tests.

The web-import service receives the connection factory from application composition; `create_app` passes the real factory. It is never accepted from a request body, query parameter or model context. A business-integration test that injects a fake connection therefore still executes the real URL, DNS, redirect and peer policy; its success is not evidence that the public network chain works. A separate security suite exercises the real policy with controlled DNS answers and real response parsing.

Alternative rejected: a fake whole-transport injection. It would bypass precisely the URL/DNS/peer/redirect checks the test claims to verify. Alternative rejected: a separate `fetch_html` module or per-request transport parameter; both create a second SSRF surface or an input-controlled bypass.

### D2. Keep HTTP semantics strict and add bounded compression support

- Keep HTTP(S), ports 80/443, no username/password, no known token/signature query keys, public-address-only DNS answers, at most five redirects, per-hop revalidation and fixed-IP connections.
- Send `Accept-Encoding: gzip, deflate` for documents. Compressed bytes are bounded by the existing body limit; decompressed output is bounded independently at 10 MiB. Reject unknown encodings, invalid streams and output beyond the limit. The existing file download uses the same bounded decoder, which is a behavior improvement and needs regression tests.
- HTML responses must declare `text/html` or `application/xhtml+xml` (parameters allowed). Other media types fail with `unsupported_content_type`. Empty bodies and bodies with no extractable article fail closed.
- Distinguish hard fetch limits from extraction limits: deadline, redirects, compressed/decompressed bytes, media type, charset and empty body are hard failures; the 400,000-character and 5,000-paragraph extraction limits keep a marked prefix and allow confirmation.
- Do not forward cookies, authorization headers or user identity. Do not fetch subresources. Reject HTML containing `<!ENTITY` or an external DTD declaration before parsing; parse as HTML with entity resolution and network access disabled. The extracted result is plain text, never injected as HTML.

### D3. Decode charset explicitly, then extract with a maintained library

Charset resolution is a strict precedence, not a candidate list:

- BOM > HTTP `Content-Type` charset > HTML meta charset. A lower-priority declaration that conflicts with a higher-priority one fails with `html_charset_conflict`.
- A declared encoding is authoritative. An unknown label, a strict decode failure, NUL or replacement characters fails with `html_undecodable`; UTF-8 and the detector are never tried after a declaration fails.
- Only a document with no BOM and no declaration may use strict UTF-8, then `/charset-normalizer`. The detector is usable only when it returns exactly one candidate with `percent_chaos <= 5`; multiple plausible candidates or a higher chaos score fail with `html_undecodable`.
- Canonical names come from `codecs.lookup`; UTF-8/UTF-8-SIG and UTF-16 endian variants are treated as the same family for conflict checks.

The exact policy is covered by explicit conflict, invalid-label, declared-decode-failure, ambiguous-detector and unambiguous-detector tests.

Use `trafilatura` in precision mode (`favor_precision=True`, tables enabled, comments/links/images disabled) lazily inside the web-import domain module. It is Apache-2.0, actively maintained and already proved to remove page noise and reject a JS shell. Keep the extractor version constant (`extractor-v1` plus the library version) in every snapshot so a future extractor change is visible.

Decoding and extraction run in a bounded two-worker thread pool with `EXTRACTION_TIMEOUT_SECONDS = 5`. The request awaits the result with `asyncio.wait_for`, so a large page cannot block the event loop and a timeout returns `html_extraction_timeout` without creating candidate content. A timed-out worker may finish in the background because Python threads cannot be killed; the two-worker pool bounds concurrent CPU work, and the result is discarded.

Admission is bounded independently of the worker count: a `threading.BoundedSemaphore` with `MAX_IN_FLIGHT_EXTRACTIONS = 4` is acquired non-blockingly before the HTML fetch, so both network bodies and extraction work are bounded. The guard releases the slot in the worker's `finally`, so a timeout or client cancellation keeps the slot occupied until the thread actually ends; `asyncio.shield` prevents cancellation from skipping the worker. With no slot, the request returns retryable `html_extraction_busy` and performs no fetch. This bounds both running and queued extraction bodies.

Normalize each extracted block by trimming and collapsing internal whitespace, join blocks with blank lines, then feed the text through the existing `_split_paragraphs` rule. This gives the snapshot one canonical text form; the reading and segment APIs therefore derive the same `pN` IDs from the stored text. Apply the 400,000-character limit before splitting and the 5,000-paragraph limit after splitting; in either case keep the prefix, set `truncated=true` and record `char_limit` or `paragraph_limit` in coverage. Text reaching these limits is not a fetch failure.

Alternative considered: `readability-lxml`; it is lighter but kept navigation in the small fixture and returns HTML that still needs sanitizing. Trafilatura's output is already plain text and its precision mode fits the preview-first product. Dependency cost (lxml and supporting packages) is accepted for a core reading capability.

### D4. Persist candidates and snapshots separately; never pretend extracted text is a file

Two new data tables and one serialization row:

- `web_import_candidates`: `id`, `user_id`, optional `project_id`, requested/resolved URL, title, source name, content type, charset, `text`, `text_sha256`, `text_bytes`, `html_sha256`, `fetched_at`, `expires_at`, `extractor_version`, coverage JSON, excerpt fields, status (`pending` / `confirming` / `confirmed` / `cancelled`), `confirmed_resource_id` (nullable, unique), `confirm_started_at`, `created_at`.
- `resource_web_snapshots`: `resource_id` primary key/FK to `resources`, requested/resolved URL, `fetched_at`, content type, charset, `html_sha256`, `text_sha256`, `text_bytes`, `extractor_version`, coverage JSON, `text`, `created_at`.
- `web_preview_quotas`: `user_id` primary key, `touched_at`. It carries no business count; it is the per-account serialization row used to enforce the pending cap atomically.

A confirmed resource uses `type="web"`, `source_url=resolved_url`, `source_name=domain`, `summary_basis="none"`, and no `resource_files` row. The snapshot is the readable source. This is why the design rejects storing a synthetic `.txt` in `resource_files`: it would make the reading page and download UI imply the extracted text is the original webpage. `text_bytes` is the UTF-8 byte length of the exact stored snapshot text and is the only byte figure used by retrieval budgeting. The snapshot `text` column is deferred: resource list/detail queries load provenance metadata only, and the reading/search path explicitly loads the body for the one resource it is about to read.

Candidates are not resources and never appear in resource lists. Their text is deferred/large like candidate binaries; the preview response returns only title, domain, an excerpt, counts and coverage. Confirmed candidates are retained for replay and are not removed by this cleanup; cancellation is explicit. Opportunistic cleanup may remove only non-confirmed candidates after expiry plus a 24-hour grace period.

### D5. Candidate lifetime, capacity and confirmation transaction

- TTL: 30 minutes from fetch. At most 10 confirmable (`pending`, unexpired) candidates per account. Preview creation does not evict anything; at the cap it returns `409 web_preview_capacity_reached` and the UI offers the pending list so the learner can confirm, reopen or cancel an existing preview.
- Capacity is enforced atomically across connections: ensure the account's `web_preview_quotas` row exists with a dialect-safe insert-if-absent, treat a concurrent duplicate-key insert as "already exists" rather than a 500, then `UPDATE ... SET touched_at=:now` on it (PostgreSQL row lock; SQLite write-lock serialization), then count `pending` unexpired candidates in the same transaction. If the count is at the cap, roll back and return the capacity error; otherwise insert the candidate and commit. Two previews racing for one free slot cannot both succeed, including when both are the account's first previews and the quota row does not exist yet. SQLite lock/busy failures retry the whole transaction under the same bounded policy as confirmation.
- `GET /api/resources/web/previews` lists the caller's unexpired pending candidates without full text; `GET .../{candidateId}` reopens one with the exact extracted text that would be saved, its truncation/coverage and expiry. Neither endpoint fetches the live page or creates a resource.
- Cleanup is opportunistic but conservative: it removes only non-confirmed candidates whose expiry is more than 24 hours in the past. It never deletes an unexpired candidate, a `confirming`/`confirmed` row, a snapshot, a confirmed resource or another account's rows. This keeps a preview the learner is still looking at confirmable. Before cleanup, an expired/cancelled candidate returns its expired/cancelled error; after cleanup the same request returns not found.
- Candidate IDs are server-generated UUIDs. Every list/preview/confirm/cancel query is scoped by `user_id`; cross-account access returns `404`.
- Preview candidate creation re-validates and locks the project under the same project-delete lock order before inserting the candidate. A fetch that was paused while its project was deleted therefore fails with `web_preview_project_unavailable` and writes no candidate.
- Cancel is a conditional update `WHERE status='pending'`; it never writes an object read earlier. If the update affects no row, the service re-reads the current status: cancelled is idempotent, confirmed/confirming returns the corresponding conflict, and a still-pending row retries under the bounded lock policy. It cannot overwrite a concurrent confirmation.
- Error semantics: confirmed replay returns the existing resource (`200`) while it exists; if that resource was deleted, replay returns `410 web_preview_resource_deleted` and creates nothing; `pending` but expired returns `410 web_preview_expired`; cancelled returns `410 web_preview_cancelled`; a concurrent uncommitted claim returns retryable `409 web_preview_confirm_in_progress`; a missing/altered candidate hash returns `409 web_preview_hash_mismatch`; a missing project returns `404 web_preview_project_unavailable`; unknown, foreign or cleaned-up IDs return `404 web_preview_not_found`. Cancel is idempotent for a pending/cancelled candidate and returns `409 web_preview_already_confirmed` for a confirmed one.
- Confirmed replay does not recreate a project link. If the resource still exists but was unlinked, replay returns the same resource with its current links (possibly empty); if the resource was deleted, it returns the deleted-resource error. It never creates a second resource.

Confirmation uses a database-verifiable claim, not a read-then-write check and not `SELECT ... FOR UPDATE`:

1. Load the candidate as the caller. If it has a project, acquire the same project-row lock used by resource creation and project deletion (stable project order), then verify the project still exists and is owned by the caller. This establishes the same `project → resource/link` lock order as deletion.
2. Generate a claim token first, then issue one conditional update:
   `UPDATE web_import_candidates SET status='confirming', confirmed_resource_id=:claim, confirm_started_at=:now WHERE id=:id AND user_id=:user AND status='pending' AND expires_at > :now`.
   A row count of one means this connection owns the claim. A row count of zero means the candidate was confirmed, cancelled, expired or claimed by another transaction; re-read it and return the matching result. On PostgreSQL the update blocks on the row and then observes the committed status. On SQLite it is a write transaction serialized by the database write lock; `database is locked` is retried a bounded number of times and then returned as `409 web_preview_confirm_in_progress`.
3. In the same transaction, re-verify the text hash, create the resource, create the snapshot, replace the project link, record the resource activity, and conditionally set the candidate `confirmed` with the actual `resource.id`. Commit once. Any error before commit rolls back the claim and all writes, leaving the candidate `pending` for a retry. Immediately after the claim (which may have waited on a lock), TTL is re-checked with the current clock; a candidate that expired during the wait is rolled back and returns `web_preview_expired` before any resource write.
4. The unique `confirmed_resource_id` and the snapshot's primary key are secondary guards. An `IntegrityError` rolls back and re-reads the confirmed candidate; if no resource is visible, the request returns the retryable in-progress error rather than creating another resource. Confirmed replay is evaluated before TTL, so an existing snapshot resource remains replayable after the candidate expiry.

A crash before commit commits nothing. A crash after commit leaves the resource, snapshot, link, activity and confirmed candidate all present. No single-worker assumption is needed for correctness; the single-worker deployment only limits throughput, not the invariant. Because SQLite can fail when a transaction that already read tries to upgrade to a writer after another connection committed, the whole confirmation transaction is rolled back and retried from its start a bounded number of times, not just the update; exhaustion returns the retryable in-progress error.

Project deletion does not cascade a candidate row (no candidate FK), so a stale candidate cannot silently become a library-only resource: confirmation re-checks under the project lock. If deletion commits first, confirmation finds no project and creates nothing. If confirmation commits first, the resource is complete and deletion removes only its project link, preserving the existing rule that resources survive project deletion. Snapshot rows are explicitly deleted when the resource is deleted, because SQLite foreign keys are not relied upon.

### D6. Extend the text provider; do not create a second reading path

`Resource` gains optional snapshot metadata (`fetchedAt`, `charCount`, `truncated`, `extractorVersion`) loaded with the resource. `ResourceTextService.load` chooses:

1. uploaded file (existing behavior), else
2. web snapshot text (UTF-8 stored form), split with the shared rule, `kind="web"`.

`ResourceText.kind` adds `web`; a new `WebCoverage` carries `htmlBytes`, `textChars`, `paragraphCount`, limits, `truncated` and `truncationReason`. PDF coverage remains unchanged. `ResourceTextResponse` exposes `webCoverage` only for web snapshots.

`ResourceSearchService` replaces the file-suffix pre-filter with a text-source classification: uploaded readable file or snapshot. Uploaded files contribute `file.size_bytes`; snapshots contribute the stored `text_bytes` (the UTF-8 length of the same saved text returned for reading), not the fetched HTML byte length. Both count against the same 20 MiB per-turn budget, the same 32-resource limit and the same paragraph limit. A missing/invalid snapshot is reported as `unreadable`, and every hit keeps the same `resourceId/paragraphId/quote/sourceName` shape. Quick practice remains file-based and is explicitly hidden for web snapshots.

### D7. API shape

| Method | Path | Behavior |
| --- | --- | --- |
| `POST` | `/api/resources/web/previews` | Body `{url, projectId?}`; fetches and extracts, creates a candidate via the atomic quota check, returns `201` preview metadata, or `409 web_preview_capacity_reached`. |
| `GET` | `/api/resources/web/previews?projectId=` | Lists the caller's unexpired pending candidates; optional project filter; no full text; newest first. |
| `GET` | `/api/resources/web/previews/{candidateId}` | Reopens one candidate with the exact extracted text prefix, truncation/coverage and expiry; no refetch and no resource creation. Confirmed candidates may return their resource ID without text. |
| `DELETE` | `/api/resources/web/previews/{candidateId}` | Cancels a pending candidate; `204`; repeat cancel is `204`; a confirmed candidate returns `409 web_preview_already_confirmed`. |
| `POST` | `/api/resources/web/previews/{candidateId}/confirm` | Creates the snapshot resource; `201`; replay returns `200` with the same resource while it exists, or `410 web_preview_resource_deleted`; a concurrent uncommitted claim returns retryable `409 web_preview_confirm_in_progress`. |

Stable preview failure codes: `web_preview_invalid_url`, `web_preview_private_address`, `web_preview_unsupported_content`, `web_preview_too_large`, `web_preview_timeout`, `web_preview_redirect`, `web_preview_fetch_failed`, `web_preview_invalid_response`, `web_preview_no_content`, `web_preview_undecodable`, `web_preview_charset_conflict`, `web_preview_extraction_timeout`, `web_preview_extraction_busy`, `web_preview_expired`, `web_preview_cancelled`, `web_preview_hash_mismatch`, `web_preview_project_unavailable`, `web_preview_not_found`, `web_preview_capacity_reached`, `web_preview_confirm_in_progress`, `web_preview_already_confirmed`, `web_preview_resource_deleted`. Messages are actionable Chinese text; the UI branches on `code`, not message text.

### D8. Frontend flow and provenance

- Extend the resource import entry with two modes: upload file (existing) and add webpage. The dialog owns URL input, project selection (defaulting to the current project; library entry may leave it empty), preview loading/error/empty/truncated states, `保存为资料`, `重新获取` and `取消`.
- On opening the webpage mode, load the pending-preview list. It shows title, domain and expiry with `继续查看`, `确认` and `取消`, so a preview survives closing the dialog or refreshing. At the capacity error, the same list is shown with guidance to confirm or cancel an existing preview; the URL is not silently refetched.
- The preview panel shows the short excerpt by default and `查看完整提取内容` loads the candidate detail. The full extracted prefix is rendered as plain pre-wrapped text with truncation/coverage and expiry visible; it is never rendered as HTML. Confirmation uses the candidate ID, so the text the learner reviewed is the text the server saves.
- On success show `开始阅读` (when a project context exists) and `打开原网页`; also navigate to the resource detail as the existing file import does. A confirmed replay whose resource was deleted shows the deleted-resource error and offers a new preview; it does not silently import a second copy.
- Reading page: detect `kind === 'web'`; show `网页快照 · 获取于 …`, source domain and external link. Hide the original-file download and quick-practice actions for web snapshots. Show `webCoverage.truncated` with its reason.
- Resource detail: label web resources as snapshots and change the external link to `rel="noopener noreferrer"`.
- UI errors map stable codes to specific guidance; a failed or expired preview never shows a fabricated title or body.

### D9. Migration and rollback

Add migration `0035_web_import_candidates_snapshots` after `0034`:

- Create all three tables and their indexes/unique constraint with SQLite batch-compatible operations.
- Downgrade refuses when any `resource_web_snapshots` row exists or any candidate exists with status other than `cancelled`, including expired pending candidates. It may drop the quota, candidate and snapshot tables only when every candidate has been explicitly cancelled and no snapshot exists.
- Migration tests cover upgrade, downgrade with no data, downgrade with only cancelled candidates, downgrade refused for a snapshot, downgrade refused for pending/confirmed/confirming candidates, and the full chain.
- No existing resource columns or file rows are rewritten. Historical citations remain valid because their resource IDs and paragraph text are unchanged.

### D10. Verification approach

- Unit: URL/DNS/redirect/peer/encoding/limit decisions, decompression-bomb rejection, charset and extractor fixtures (article, CJK, script/nav injection, JS shell, malformed HTML, truncation).
- Charset/extraction: BOM/header/meta conflicts, invalid label, declared decode failure with no fallback, ambiguous and single-candidate detector results, strict UTF-8, and extraction timeout. Assert no candidate/resource content is produced from a failed decode or timeout.
- Admission: all slots busy returns the busy error; a slow worker keeps its slot through timeout and client cancellation and releases it exactly once when it ends; concurrent slow pages stay within the admission limit. Assert no content is created from rejected or timed-out work.
- Security chain: real policy with controlled DNS answers (public and non-public), redirect hop validation, peer mismatch, deadline, compressed/decompressed limits and content-type checks. The fake connection sits below this policy; its success alone is never reported as proof of the production SSRF chain.
- Service/API: preview creates zero resource/link/activity; list/reopen returns only the caller's unexpired pending candidates and the exact full text prefix without refetching; confirm idempotent; hash mismatch, expiry, cancellation, capacity, concurrent capacity, cross-account/cross-project, deleted project, rollback; snapshot text read/segment/citation equality.
- Candidate boundaries: cancel is a conditional update, tested with confirmation-first and cancellation-first orders; a fetch paused while the project is deleted then resumes to `web_preview_project_unavailable` and creates no candidate.
- Lifecycle replay: confirmed candidate after resource deletion returns the deleted-resource error and creates nothing; after project unlink returns the same resource without recreating the link; after cross-account access returns not found. Cleanup before/after semantics return expired/cancelled then not found.
- Query behavior: resource list/detail SQL selects snapshot metadata but not `resource_web_snapshots.text`; reading/search tests load the body explicitly. Migration tests separate snapshot-only, pending, confirming, confirmed, cancelled-only and no-data downgrade cases and verify refused data remains.
- Concurrency: two independent database connections confirm the same candidate. Cover winner-commits (loser waits then returns the same resource or retryable conflict), winner-rolls-back (loser claims and succeeds), and at most one resource/snapshot/link/activity. Run on SQLite and, when a real PostgreSQL instance is available, separately on PostgreSQL; record the two results separately.
- Confirm/cancel interleaving: real `confirm_candidate` holding its claim (with resource creation paused) and real `cancel_preview` in another connection. Cancel waits and then returns `web_preview_already_confirmed`; exactly one resource exists. Also test cancellation-first and hash mismatch.
- Expiry during lock wait: confirmation starts before expiry, waits on another connection's lock until after expiry, then returns `web_preview_expired` with no resource/snapshot/link/activity. Confirmed replay after TTL expiry still returns the existing resource. SQLite and PostgreSQL are reported separately; PostgreSQL row-lock timing requires a real instance.
- Project deletion order: deletion-lock-first (confirm waits, then fails with no resource), confirm-first (resource survives, project link removed), and deletion transaction still uncommitted (confirm waits, does not commit, then fails after deletion commits). Report SQLite and PostgreSQL separately; PostgreSQL row-lock behavior requires a real instance.
- Search/mentor: web snapshot hits; file bytes and snapshot `text_bytes` share the 20 MiB budget; paragraph/resource limits; unreadable snapshot coverage; focus quote verification; no live refetch.
- Frontend: dialog preview/confirm/cancel/error/truncated/capacity states, pending-list recovery after closing/reopening, full extracted-prefix expansion, deleted-resource replay message, reading provenance and hidden download/practice, external link attributes, parser strictness.
- Browser: isolated backend with a controlled connection factory serving HTML, desktop and 390px full path, close/reopen pending preview, full-prefix expansion, capacity recovery, cancel, failure retry, reload, citation jump; no horizontal overflow; screenshots and trace retained.
- Regression: existing safe fetch tests, resource reading/search/mentor suites, full backend/frontend, typecheck/lint/build, OpenSpec strict. PostgreSQL only after a real run; the fake-IP DNS environment means a real public smoke is reported as unavailable, not as a pass.

## Risks / Trade-offs

- **Trafilatura may extract navigation or miss short articles** → preview-first confirmation, precision mode, fixtures for nav/script/JS-shell, and an extractor version on every snapshot. The learner sees the text before saving; no auto-import.
- **A new parser dependency expands the supply chain** → pin and review the resolved version/license (Apache-2.0), import lazily, and keep the extraction seam small. Revisit if a lighter maintained extractor proves sufficient.
- **HTML parsing is an attack surface** → 10 MiB input cap, no entity/external DTD, HTML parser with network/entity resolution disabled, plain-text output only, no raw HTML rendering.
- **Wrong or ambiguous charset can corrupt text** → declarations are authoritative; conflicts and decode failures fail closed; undeclared text requires strict UTF-8 or one low-chaos detector candidate.
- **Large pages can monopolize the event loop** → decode/extract run in a two-worker thread pool with a 5-second request deadline and a four-slot admission bound; timed-out work is discarded and creates no candidate. Residual: Python cannot kill the worker thread, so the pool bounds, rather than eliminates, background CPU use, and a timed-out slot stays occupied until that thread ends.
- **SQLite has no row locks** → use a conditional `UPDATE ... WHERE status='pending'` claim inside one transaction, unique resource/snapshot constraints, bounded busy retry, and two-connection tests; do not rely on `SELECT ... FOR UPDATE` or a single-worker assumption for correctness.
- **Existing file downloads change compression behavior** → shared regression tests for PDF/TXT/Markdown, plus a rollback-safe migration that does not touch files.
- **Fake-IP DNS blocks real network smoke** → inject only the byte connection below the real policy; never bypass the production resolver. Report the unavailable real smoke as a limitation.
- **Project deletion can race confirmation** → acquire the existing project lock before the candidate claim, re-verify under that lock, and test deletion-first, confirmation-first and deletion-uncommitted orders on each database.
- **Candidate capacity and cleanup can surprise the learner** → reject at the cap instead of evicting; show a recoverable pending list; clean up only after expiry plus a 24-hour grace; keep confirmed candidates for replay and define resource-deleted replay explicitly.
- **A learner may confirm text they only partly reviewed** → the reopen endpoint returns the exact full extracted prefix, not only the excerpt, and confirmation uses the candidate ID rather than client text.

## Migration Plan

1. Land the transport refactor first with no behavior change for files, then add HTML acceptance and gzip support behind the new preview service; run existing safe-fetch regression.
2. Add the migration and models, then candidate preview/confirm, then the text-provider/search/reading integration.
3. Add the UI entry and reading provenance; run isolated browser acceptance.
4. On rollback before release, downgrade only when no snapshot exists and every candidate is explicitly cancelled; otherwise leave data intact and roll back application code, because the snapshot is the only copy of the extracted text and a pending preview must not be destroyed. After release, archival requires a forward migration, not a destructive downgrade.

## Open Questions

None that change the specs or approach. The exact dependency pin and any future extractor upgrade can be decided during implementation without changing observable behavior, provided the extractor version remains recorded per snapshot.
