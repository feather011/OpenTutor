# Spec Delta

## ADDED Requirements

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
