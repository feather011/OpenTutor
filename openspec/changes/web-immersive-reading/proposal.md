# Proposal

## Why

OpenTutor can read imported TXT, Markdown and text PDFs, but a learner who finds a public article on the web must first download a file or paste its content manually. Adding a webpage as a project resource should preserve the same reading, selection-question and citation-verification loop without embedding the live site, executing its scripts, or implying that the page stays synchronized.

This change also fixes a real gap in the existing fetcher: `safe_public_fetch` already applies the project's SSRF and redirect rules, but it only accepts PDF/TXT/Markdown and rejects HTML. Web reading needs a shared, bounded HTML path rather than a second, weaker fetch implementation.

## What Changes

- Add a project-aware **webpage import preview**: submit one public HTTP(S) URL, safely fetch and extract article text, and show title, source domain, excerpt, paragraph count and coverage. A preview creates no resource and no project link.
- Add explicit **confirmation** that saves the preview's extracted text as an immutable web snapshot resource. The snapshot records requested/resolved URL, fetch time, content hashes, charset, extractor version and coverage. Repeated or concurrent confirmation returns the same resource.
- Reuse the existing reading page for the snapshot: stable `pN` paragraphs, selection focus, mentor citations, citation verification, cross-resource jumps and reading position. Show the original URL as an external `noopener noreferrer` link and state that the saved text is a fetch-time snapshot.
- Extend `ResourceTextService` and project/selected retrieval to read web snapshots through the same text provider. No parallel reading or mentor pipeline is introduced.
- Harden the shared public transport: one SSRF-checked, DNS-pinned, redirect-revalidated, deadline-bounded path for both file downloads and HTML; bounded gzip/deflate inflation; explicit HTML content types, charset decoding, byte/text/paragraph limits and stable failure codes.
- Importing the same URL again creates a **new** snapshot resource when the page changed; existing snapshots and their citations remain tied to the original resource. No in-place refresh, historical version browser, crawling, search or authentication support.

### Out of scope

- Logged-in, paywalled, CAPTCHA-protected or JavaScript-rendered pages; the product reports that extraction failed and offers the original link.
- Site crawling, feed watching, automatic link discovery, image/iframe/style loading, JavaScript execution, or rendering the original HTML.
- In-place snapshot refresh, snapshot version history, diffing two fetches, OCR, or importing binary office formats.
- Search-engine discovery or fetching any URL the learner did not explicitly submit.
- Automatic resource association, task creation, assessment generation or mentor execution after import.

## Capabilities

### New Capabilities

- `web-resource-import`: public webpage preview, safe HTML retrieval, deterministic text extraction, candidate lifetime, and idempotent snapshot confirmation with project ownership.

### Modified Capabilities

- `resource-reading`: a web snapshot is readable and citable through the same paragraph, focus, citation-verification and position-restoration requirements as text resources, while exposing its snapshot provenance instead of a downloadable original.
- `mentor-project-resource-search`: project and selected-resource retrieval must consider readable web snapshots as text sources under the existing account, project, limit and citation rules.

## Impact

- Backend: `safe_public_fetch.py` / new policy and connection layers (shared transport, HTML acceptance and bounded decompression), `resource_text.py` (snapshot provider), `resource_search.py` (web source classification), new web-import domain/service and routes, new snapshot/candidate models and Alembic migration, schemas and tests.
- Frontend: resource import entry (file and webpage modes), preview/confirm dialog with loading, empty, failure and retry states, reading page provenance/external link and web coverage, resource detail external link, API types/parsers and tests.
- Data: new candidate table (short-lived, user/project-scoped) and one-to-one web snapshot table; no change to existing resource file bytes or historical citations.
- Dependencies: one maintained HTML extraction library (feasibility favours `trafilatura`, Apache-2.0). Final dependency and license decision belongs in design review.
- Verification: a controlled connection below the security policy for HTTP/HTML business integration, separate production-policy SSRF tests, existing regression, backend/frontend suites, Playwright desktop and 390px, and OpenSpec strict. A fake connection's success does not count as proof of the production SSRF chain. Real public-network smoke is environment-dependent because this machine's DNS resolves public hosts to a non-public fake-IP range; the production SSRF check must not be bypassed to compensate.
- Delivery order: this change starts after the archived mentor/next-step and learning-path work; it has no dependency on unarchived lab changes. Archive only after implementation and verification; specs are not synced during this design phase.
