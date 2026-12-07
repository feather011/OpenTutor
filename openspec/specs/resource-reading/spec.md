# resource-reading Specification

## Purpose
让学习者在原文旁边完成阅读与提问：选段可问，回答能回到被引用的原文位置；刷新后继续读到原处，
并保留阅读焦点、上下文与最近阅读位置。页码与章节只在原文确实提供时显示。

## Requirements

### Requirement: Reading page shows the original in deterministic order

A learner with access to a resource in a project MUST be able to open a reading page that renders the original's readable text in source order. Each rendered block MUST carry the same stable paragraph identifier (`pN`) used by citations. The page MUST show the resource title, source name, and whether the text was truncated, and MUST NOT invent text, paragraph numbers, or pages.

#### Scenario: Open a TXT or Markdown resource
- **WHEN** an authenticated learner opens the reading page for a UTF-8 TXT/Markdown resource linked to a project they own
- **THEN** the page shows the paragraphs in original order, each block identified as `p0`, `p1`, … and the original file remains downloadable

#### Scenario: Resource belongs to another account or project
- **WHEN** the learner requests the reading text with a resource that is not theirs, or with a `projectId` the resource is not linked to
- **THEN** the request returns `404` without revealing the resource's existence

#### Scenario: Non-UTF-8 or binary text
- **WHEN** the stored file is not valid UTF-8 text (and is not a supported PDF)
- **THEN** the reading page reports the stable unreadable reason and still offers the original download

### Requirement: Selection questions are grounded in the selected paragraph

The reading page MUST let the learner select text within one paragraph and ask the existing project mentor. The request MUST identify the resource and paragraph; the server MUST re-read it under the current account and project permissions and use only that paragraph as this turn's evidence. Exactly one citation for the selected paragraph MUST be stored; no other search excerpts may be added. Client quote text MUST NOT be trusted. Missing, multi-paragraph or foreign selections MUST be rejected.

#### Scenario: Ask about a selected paragraph
- **WHEN** the learner selects text inside paragraph `p3` and sends a question
- **THEN** the mentor answer is produced from server-resolved paragraph `p3`, exactly one citation is stored for that resource/paragraph, and no other paragraph is supplied as evidence

#### Scenario: Selection spans paragraphs
- **WHEN** the learner selects text across two paragraph blocks
- **THEN** the UI asks them to select within one paragraph and does not send a request

#### Scenario: Resource left the project before sending
- **WHEN** the resource was removed from the project after the reading page loaded but before the question is sent
- **THEN** the request returns `404` and no answer or citation is created

#### Scenario: Non-canonical paragraph id
- **WHEN** a focus request uses `p00` while the reading text exposes `p0`
- **THEN** the request is rejected with `422 invalid_segment` and no citation is stored with `p00`

#### Scenario: Empty selection with a focus
- **WHEN** the session has no selected resources and the learner sends a focus question
- **THEN** the request is treated as an unselected resource and returns `404`; a non-focus selected-scope question still returns the existing empty-selection `422`

### Requirement: Focus turns exclude inherited resource context

For a focus turn, the model history MUST exclude prior resource-grounded turns and any general turn whose own model history contained resource material, even if that general answer has no citations of its own. Truly independent ordinary dialogue MUST remain in history. The same rule MUST apply on retry.

#### Scenario: Uncited restatement of earlier material
- **WHEN** the learner asks about resource A, then sends a general question that restates A without new citations, then focuses resource B
- **THEN** neither the A turn nor the restating general turn is sent to the model, B is the only evidence, and only B's citation is stored

#### Scenario: Independent ordinary dialogue survives
- **WHEN** an ordinary general exchange happened before any resource material was introduced
- **THEN** it remains in the focus turn's model history

#### Scenario: Resource turn dropped by the history budget
- **WHEN** a resource answer exceeds the history budget, so the following ordinary turn actually receives empty history
- **THEN** that ordinary turn is not marked as inherited-resource context and remains eligible for a later focus turn

### Requirement: Focus retries reuse the original paragraph

A retry of a focus answer MUST reuse the original selected resource and paragraph. If that paragraph is no longer readable or linked to the project, the retry MUST fail explicitly instead of falling back to other search results or fabricating a citation.

#### Scenario: Retry after the selected paragraph became unavailable
- **WHEN** a failed focus answer is retried after the resource left the project or the paragraph no longer exists
- **THEN** the retry fails explicitly and does not fall back to other search results or fabricate a citation

### Requirement: Citation activation verifies the source first

Before navigating, activating a citation MUST re-read the cited paragraph through the existing segment API and verify the current project permission and that the current text equals the stored quote. Only a verified citation may navigate; a missing or changed paragraph MUST show the reason and MUST NOT navigate to a fabricated or stale location.

#### Scenario: Citation text changed
- **WHEN** the current paragraph text no longer equals the stored quote
- **THEN** the citation shows a changed-source reason and does not navigate or highlight

#### Scenario: Citation resource was unlinked
- **WHEN** the cited resource is no longer linked to the project
- **THEN** the segment request returns `404`, the citation shows an unavailable reason, and navigation does not occur

### Requirement: Verified citations navigate to and highlight the cited passage

A verified citation MUST navigate to its resource's reading page and highlight the paragraph whose identifier equals the citation's paragraph id. A citation to the current resource MUST scroll within the page; a citation to another resource MUST open that resource's reading page in the same project. Opening a reading page or a cross-resource citation MUST only navigate and MUST NOT mutate the mentor session's selected resources; selection is handled when the learner asks a question.

#### Scenario: Jump to a verified citation in the same resource
- **WHEN** the learner activates a verified citation for paragraph `p2`
- **THEN** the reading pane scrolls to the `p2` block, highlights it, and the displayed text equals the citation quote

#### Scenario: Verified citation belongs to another resource
- **WHEN** the learner activates a verified citation for another resource in the same project
- **THEN** the reading page opens that resource with the project and session context, scrolls to and highlights the cited paragraph, and leaves the session's selected resources unchanged

### Requirement: Unavailable citations never fabricate a location

A citation whose resource was deleted or removed from the project MUST be shown as unavailable. Activating it MUST NOT display fabricated text or a fabricated location.

#### Scenario: Cited resource is no longer available
- **WHEN** the cited resource was deleted or removed from the project
- **THEN** the citation is marked unavailable and activating it does not show fabricated text or a fabricated location

### Requirement: Reading position is restored per account, project and resource

The reading page MUST remember the last position for the current authenticated account, project and resource. It MUST restore that position on refresh or when reopened, and an explicit citation target MUST take precedence. The saved position is a reading convenience only: it MUST NOT be treated as learning evidence, mastery, or a server-authoritative learner record, and it MUST NOT be reused across accounts or projects.

#### Scenario: Refresh restores the paragraph
- **WHEN** the learner scrolls to paragraph `p8`, refreshes the page, and opens the same resource in the same project
- **THEN** the reading pane restores to `p8`

#### Scenario: Citation target takes precedence
- **WHEN** a remembered position exists but the learner arrives through a citation for `p2`
- **THEN** the page scrolls to `p2`, not the remembered paragraph

#### Scenario: Another account or project
- **WHEN** a different account, or the same account without that project context, opens the resource
- **THEN** no position from the previous account/project is applied

### Requirement: Text PDFs are readable by physical page and citable

A PDF with an extractable text layer MUST be readable in the same page. Text MUST be extracted page by page in physical order (1-based) and split into the same stable paragraph identifiers used for citations. A citation for PDF content MUST carry both its paragraph id and its physical page number; that page number MUST be the PDF file's page index, never a guessed printed page label. Pages with no extractable text MUST be shown as having no readable text and MUST never be cited.

#### Scenario: Open a three-page text PDF
- **WHEN** the learner opens a text PDF with three extractable pages
- **THEN** the reading page shows three page sections in order, and paragraphs from page 2 report page `2`

#### Scenario: Ask from a PDF paragraph
- **WHEN** the learner selects a paragraph on physical page 2 and asks a question
- **THEN** the answer's citation identifies both the paragraph and page `2`, and activating it jumps to that paragraph in the page-2 section

#### Scenario: Mixed PDF with an empty page
- **WHEN** a PDF has readable text on some pages and no extractable text on another
- **THEN** the empty page is marked as having no readable text and no citation points to it

#### Scenario: Invalid historical page value
- **WHEN** a stored citation has page `0`, a negative number, or a boolean instead of a positive integer
- **THEN** the API omits the invalid page and keeps the citation's resource, paragraph and quote intact

### Requirement: PDF extraction has explicit page and text limits

PDF extraction MUST process at most 200 physical pages and 400,000 extracted characters per resource. When a limit stops extraction before the document ends, the reading result MUST be marked as truncated with a stable reason (`page_limit` or `char_limit`) and coverage counts, and the page MUST show that later pages or text were not processed. A partial scan MUST NOT be reported as `pdf_no_text`; that reason is reserved for a complete pass over all pages that yields no text.

#### Scenario: PDF exceeds the page limit
- **WHEN** a 205-page PDF is opened
- **THEN** at most the first 200 pages are processed, coverage reports `pagesProcessed: 200` and `pageCount: 205` with `truncated: true` / `page_limit`, and the reading page warns that later pages were not processed

#### Scenario: Text exceeds the character limit
- **WHEN** extraction reaches 400,000 characters before the last page
- **THEN** the result keeps the processed text, marks `truncated: true` / `char_limit`, and the reading page shows the limited-coverage warning

#### Scenario: No text before the page limit
- **WHEN** the page limit stops extraction and no processed page yielded text
- **THEN** the result is `pdf_extraction_limited` rather than `pdf_no_text`, its `details.coverage` reports total pages, processed pages, zero characters, `truncated: true` and `page_limit`, the full-text and segment endpoints return the same error details, and the original remains downloadable

### Requirement: Scanned or textless PDFs fail closed with the original available

When no page of a PDF yields extractable text, the system MUST report a dedicated unreadable reason indicating a likely scanned document or missing text layer. It MUST NOT fabricate text, paragraphs, pages, or citations, and it MUST NOT run OCR. The original file MUST stay downloadable, and mentor questions from that resource MUST be disabled with the same explanation.

#### Scenario: Scanned PDF
- **WHEN** the learner opens a PDF whose pages contain images but no text layer
- **THEN** the reading page states that no text could be extracted (possibly a scan), disables selection questions, and offers the original download

#### Scenario: Original download
- **WHEN** the learner downloads the unreadable PDF from the reading page
- **THEN** the response is the exact original bytes with an attachment disposition

### Requirement: A web snapshot is readable as deterministic text

A learner with access to a confirmed web resource MUST be able to read its stored text snapshot in the existing reading page. The page MUST render the snapshot's paragraphs in stored order with the same stable `pN` identifiers, MUST report the resource title, source domain, fetch-time snapshot status and any extraction truncation, and MUST NOT claim that the text is the live page or synthesize paragraphs or pages.

#### Scenario: Open a web snapshot
- **WHEN** an authenticated learner opens a confirmed web resource linked to a project they own
- **THEN** the reading page shows the saved paragraphs in order with stable `pN` identifiers
- **AND** it states that the text is a fetch-time snapshot and shows the source domain

#### Scenario: Truncated web snapshot
- **WHEN** extraction stopped at the configured text or paragraph limit
- **THEN** the reading page reports truncated coverage and its stable reason
- **AND** it does not present the saved text as the complete article

#### Scenario: Web resource in another account or project
- **WHEN** the learner requests the text with a resource that is not theirs or with a project the resource is not linked to
- **THEN** the request returns `404` without revealing the resource or snapshot

#### Scenario: No downloadable original
- **WHEN** the learner opens a web snapshot that has no uploaded or downloaded original file
- **THEN** the page does not offer a download that would imply the extracted text is the original page
- **AND** it offers the verified original URL as an external link

### Requirement: Web snapshot citations verify against the snapshot

Selecting text in a web snapshot MUST use the same server-resolved paragraph contract as other readable resources. Stored citations MUST refer to the snapshot resource and paragraph, and activating or expanding them MUST re-read the stored snapshot under the current account and project, compare the current text with the stored quote, and refuse to navigate when the resource, paragraph or quote is unavailable. Live-page changes MUST NOT affect snapshot citation verification.

#### Scenario: Ask from a web snapshot paragraph
- **WHEN** the learner selects text in paragraph `p2` of a web snapshot and asks the mentor
- **THEN** the server sends only its stored `p2` text as focus evidence
- **AND** the stored citation identifies the snapshot resource and paragraph

#### Scenario: Expand a web snapshot citation later
- **WHEN** the learner activates the citation after reopening the reading page
- **THEN** the server re-reads the stored snapshot, verifies the quote and highlights the paragraph
- **AND** no live page request is made

#### Scenario: Web resource was unlinked or deleted
- **WHEN** the cited web resource was removed from the project or deleted
- **THEN** the citation is unavailable, shows no snapshot text and does not navigate

#### Scenario: Live page changed
- **WHEN** the original URL now shows different content
- **THEN** an existing snapshot citation still verifies against the saved snapshot
- **AND** the product does not silently replace that snapshot with the live page
