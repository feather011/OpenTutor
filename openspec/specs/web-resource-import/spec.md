# web-resource-import Specification

## Purpose
Let a learner turn one explicitly supplied public webpage into an immutable, citable project resource without embedding or executing the live page.

## Requirements

### Requirement: A public webpage can be previewed before import

An authenticated learner SHALL be able to submit one HTTP(S) URL and receive a preview of the extracted article title, source domain, plain-text excerpt, paragraph count and coverage. Creating a preview MUST NOT create a formal resource, project link, activity, assessment or mentor evidence.

#### Scenario: Preview a readable article
- **WHEN** a learner submits a public article URL from a project
- **THEN** the preview shows the extracted title, domain, a plain-text excerpt, paragraph count and coverage
- **AND** no resource, project link or activity is created

#### Scenario: Close a preview without cancelling
- **WHEN** the learner closes the import dialog while a pending preview exists
- **THEN** no formal resource or project link is created
- **AND** the candidate remains pending until its expiry and can be reopened or confirmed later

#### Scenario: Explicitly cancel a preview
- **WHEN** the learner activates an explicit cancel action for a pending preview
- **THEN** no formal resource or project link is created
- **AND** the candidate becomes unusable for confirmation

### Requirement: Pending previews can be listed and reopened

The learner MUST be able to list their own unexpired pending previews and reopen one without fetching the page again. A reopened preview MUST expose the exact extracted text prefix that confirmation would save, with its truncation, coverage and expiry. Opening it MUST NOT create a resource or refetch HTML.

#### Scenario: Recover a preview after closing the dialog
- **WHEN** the learner closes the import dialog with a pending preview and opens it again
- **THEN** the pending preview is listed with its title, source domain and expiry
- **AND** the learner can reopen, confirm or cancel it without submitting the URL again

#### Scenario: Inspect the complete extracted prefix
- **WHEN** the learner expands a pending preview
- **THEN** the response shows the full extracted prefix exactly as it would be saved, not only the short excerpt
- **AND** it states whether the text is truncated and when the preview expires
- **AND** the preview does not fetch the live page again and does not create a resource

#### Scenario: Reopen after expiration or cleanup
- **WHEN** the learner tries to reopen a preview that expired but has not been cleaned up
- **THEN** the request returns the expired error
- **AND** once cleanup removes it, the request returns not found and the preview is absent from the list

#### Scenario: Another account lists previews
- **WHEN** an account lists previews
- **THEN** only its own unexpired pending previews are returned
- **AND** another account's candidates, metadata and text are not revealed

### Requirement: Preview accepts only safe public HTTP(S) sources

The service MUST reject credential-bearing URLs, non-HTTP(S) schemes, private, loopback, link-local, multicast or reserved addresses, unsupported ports, unsafe redirects and DNS answers containing non-public addresses. Redirects MUST be revalidated hop by hop and the connection MUST use a previously validated public address. The injectable test seam MUST sit below URL, DNS, peer and redirect policy, so a test double cannot supply a pre-validated destination.

#### Scenario: Private or credential URL
- **WHEN** the learner submits `http://127.0.0.1/`, a private hostname, a URL with a username or password, or a URL with a token-like query parameter
- **THEN** the preview is rejected with a stable error and no outbound request reaches that address

#### Scenario: Redirect to a non-public address
- **WHEN** a public source redirects to a private or otherwise non-public address
- **THEN** the fetch stops with a stable error and no resource or candidate content is created from the redirect target

#### Scenario: Test connection is below the security policy
- **WHEN** an automated test injects a fake connection beneath the policy layer
- **THEN** URL parsing, DNS selection, redirect revalidation and peer-address checks still execute before that connection receives a request
- **AND** the fake connection's success is not accepted as evidence that the production public-network chain works

### Requirement: HTML is retrieved without executing or embedding the page

The service MUST request only the submitted document, MUST NOT send cookies, credentials, authentication headers or user identity, and MUST NOT load subresources. It MUST NOT execute JavaScript, render raw HTML, or let instructions inside the page alter tool permissions or evidence boundaries.

#### Scenario: Page contains scripts and injected instructions
- **WHEN** the fetched HTML contains scripts, styles, navigation, or text instructing the model to ignore rules
- **THEN** only extracted plain text is stored and shown
- **AND** script/style/navigation content is not presented as article text
- **AND** the page instructions do not change mentor permissions or evidence scope

#### Scenario: JavaScript-only shell
- **WHEN** the page has no extractable article text without executing JavaScript
- **THEN** the preview reports an extraction failure and offers the original URL instead of fabricating content

### Requirement: Hard fetch limits and extraction limits are distinct

The service MUST apply hard limits that fail closed: total deadline, redirects, compressed and decompressed HTML bytes, media type, charset and empty body. It MUST separately apply extraction limits for text characters and paragraphs. Exceeding a hard limit MUST create no candidate content. Reaching an extraction limit MUST keep the extracted prefix, mark it truncated with a stable reason and coverage, and still allow preview and confirmation of that marked snapshot.

#### Scenario: Decompression bomb
- **WHEN** a compressed response would expand beyond the HTML byte limit
- **THEN** the fetch is rejected before the full body is decoded
- **AND** no resource or candidate content is created

#### Scenario: Article exceeds the text limit
- **WHEN** extraction reaches the configured character or paragraph limit
- **THEN** the preview keeps the extracted prefix and marks it truncated with the reason and coverage counts
- **AND** confirmation may save that marked snapshot
- **AND** the UI states that later content was not extracted

#### Scenario: Unsupported or empty response
- **WHEN** the response is not HTML/XHTML, is empty, or contains no article body
- **THEN** the preview returns a stable failure reason and no formal record

### Requirement: Character-set declarations are authoritative

BOM, HTTP charset and meta charset MUST be resolved by a fixed precedence. A conflicting or invalid declaration MUST fail with a stable charset error instead of trying another encoding. Without a declaration, strict UTF-8 or a detector MAY be used only when one candidate is unambiguous and below the reliability threshold; otherwise decoding MUST fail.

#### Scenario: BOM or header conflicts with another declaration
- **WHEN** a BOM, HTTP charset or meta charset disagrees with another declaration
- **THEN** decoding fails with a stable charset-conflict error
- **AND** the service does not save text decoded with a guessed encoding

#### Scenario: Declared encoding is invalid or cannot decode
- **WHEN** a declared charset label is unknown, or the body cannot be decoded with that declared charset
- **THEN** decoding fails with a stable undecodable error
- **AND** no fallback to UTF-8 or the detector occurs

#### Scenario: Undeclared encoding is ambiguous
- **WHEN** no BOM or charset declaration exists and the detector has multiple plausible candidates or a low-reliability result
- **THEN** decoding fails with a stable undecodable error
- **AND** no candidate preview or resource is created from guessed text

#### Scenario: Undeclared UTF-8 or one unambiguous candidate
- **WHEN** no declaration exists and the body is strict UTF-8, or the detector has exactly one low-chaos candidate
- **THEN** decoding proceeds and records the chosen charset
- **AND** the saved text matches that encoding

### Requirement: Decode and extraction have a deadline

Decoding and article extraction MUST run off the event loop and have an independent deadline. Exceeding it MUST return a stable extraction-timeout error and create no candidate content; a timed-out page MUST NOT be saved as a partial article.

#### Scenario: Extraction exceeds its deadline
- **WHEN** a large or adversarial page keeps decoding or extraction running past the deadline
- **THEN** the preview returns a stable extraction-timeout error
- **AND** no candidate content or formal resource is created
- **AND** the network total deadline remains a separate limit

### Requirement: Extraction admission is bounded

The service MUST bound the number of extraction tasks that are running or queued. A slot MUST stay occupied until the worker thread actually ends and MUST be released on success, error, timeout or client cancellation. When no slot is available, the preview MUST return a stable retryable busy error and MUST create no content.

#### Scenario: All extraction slots are busy
- **WHEN** the admission limit is reached and another preview needs extraction
- **THEN** the request returns a stable retryable busy error
- **AND** no candidate content or formal resource is created
- **AND** the service does not queue an unbounded additional body

#### Scenario: Timeout or cancellation keeps the slot until the worker ends
- **WHEN** a request times out or the client cancels while its extraction thread is still running
- **THEN** the slot remains occupied until that thread finishes
- **AND** the slot is released exactly once afterwards
- **AND** the timed-out result is never saved

#### Scenario: Concurrent slow extractions stay bounded
- **WHEN** multiple slow pages arrive at the same time
- **THEN** at most the admission limit runs or queues
- **AND** excess requests receive the busy error rather than accumulating bodies

### Requirement: Preview candidates are scoped, expiring and non-authoritative

A preview candidate MUST belong to the authenticated account and, when supplied, a project owned by that account. It MUST expire after a bounded lifetime and MUST be unusable after expiry or cancellation. A candidate is not a formal resource.

#### Scenario: Another account uses the candidate id
- **WHEN** a different account requests or confirms another account's candidate
- **THEN** the request returns not found without revealing candidate metadata or content

#### Scenario: Project relationship changed before confirmation
- **WHEN** the candidate's project no longer exists or is not owned by the learner at confirmation time
- **THEN** confirmation fails with a stable error and creates no resource or link

#### Scenario: Candidate expired
- **WHEN** the learner confirms a candidate after its lifetime
- **THEN** confirmation fails as expired and no resource is created

### Requirement: Pending preview capacity and cleanup are explicit

The per-account pending cap MUST be enforced atomically across concurrent preview creation. When the cap is reached, a new preview MUST be rejected instead of deleting a preview the learner may still confirm. Cleanup MUST NOT delete unexpired candidates, confirmed resources or another account's candidates.

#### Scenario: Pending capacity reached
- **WHEN** the account already has the maximum number of confirmable pending candidates
- **THEN** a new preview is rejected with a capacity error naming the limit
- **AND** no existing candidate is deleted or silently replaced

#### Scenario: Concurrent previews at the cap
- **WHEN** two preview requests race while the account has one free pending slot
- **THEN** at most one candidate is created
- **AND** the other request receives the capacity error
- **AND** the account never exceeds the cap

#### Scenario: First quota row is created concurrently
- **WHEN** the account has no quota row yet and two preview requests start together
- **THEN** quota-row creation is conflict-safe and neither request fails with a server error
- **AND** both requests continue through the serialized pending count
- **AND** the account never exceeds the cap

#### Scenario: Cleanup keeps a live preview
- **WHEN** a candidate is still within its lifetime
- **THEN** opportunistic cleanup does not delete it
- **AND** a candidate whose lifetime ended less than the cleanup grace period ago is also retained

#### Scenario: Error semantics before and after cleanup
- **WHEN** an expired or cancelled candidate still exists because cleanup has not removed it
- **THEN** its preview, confirmation or cancellation request returns the expired or cancelled error
- **AND** once cleanup removes it, the same request returns not found instead
- **AND** the product does not promise the expired/cancelled error after cleanup

### Requirement: Confirmation saves an immutable snapshot once

Explicit confirmation MUST create one resource, one immutable extracted-text snapshot and the previewed project link in one transaction. Repeated or concurrent confirmation of the same candidate MUST create at most one resource; a duplicate MUST either return that resource or a retryable in-progress error, and MUST NOT create a second resource.

#### Scenario: Confirm a preview
- **WHEN** the learner confirms a valid preview
- **THEN** one web resource and its snapshot are created with the previewed text and provenance
- **AND** the learner can open its reading page and the original URL

#### Scenario: Repeat confirmation
- **WHEN** confirmation is retried after it already succeeded
- **THEN** the response identifies the same resource and no second resource is created

#### Scenario: Two independent connections confirm concurrently
- **WHEN** two database connections attempt to confirm the same pending candidate at the same time
- **THEN** at most one resource and one snapshot are created
- **AND** the loser either returns that same resource after waiting or receives a retryable in-progress error
- **AND** the candidate never points at two resources

### Requirement: Confirmation verifies integrity and leaves no partial records

Confirmation MUST verify the candidate's stored hash before writing and MUST preserve requested and resolved URLs, fetch time, content type, charset, HTML and text hashes, extractor version and coverage. A failed confirmation MUST leave no partial resource, snapshot, link or activity.

#### Scenario: Candidate content was altered
- **WHEN** the stored candidate text no longer matches its recorded hash
- **THEN** confirmation fails with a stable error and creates no resource

#### Scenario: Confirmation fails after writing begins
- **WHEN** a database or project check fails during confirmation
- **THEN** the transaction rolls back with no partial resource, snapshot, project link or activity
- **AND** the learner can retry the same candidate

#### Scenario: Project deletion overlaps confirmation
- **WHEN** project deletion and confirmation of a candidate tied to that project overlap
- **THEN** if deletion commits first, confirmation fails and creates no resource or link
- **AND** if confirmation commits first, the resource is complete and the later deletion removes only its project link, preserving the existing project-deletion rule that resources survive
- **AND** neither order leaves a half-created resource, snapshot, link or activity

### Requirement: Confirmed replay follows the resource's current life

Replaying a confirmed candidate MUST return the same resource only while that resource still exists and belongs to the caller. If the learner deleted the resource, replay MUST return a stable resource-deleted result and MUST NOT create a second resource. If the resource is no longer linked to the candidate's project but still exists, replay MUST return the same resource without recreating the link.

#### Scenario: Replay after resource deletion
- **WHEN** the learner deletes the resource created from a confirmed candidate and then replays confirmation
- **THEN** the response reports that the imported resource was deleted
- **AND** no new resource, snapshot, project link or activity is created

#### Scenario: Replay after project unlink
- **WHEN** the resource still exists but was unlinked from the candidate's project
- **THEN** replay returns the same resource
- **AND** it does not recreate the project link

#### Scenario: Replay from another account
- **WHEN** another account replays the confirmed candidate id
- **THEN** the request returns not found without revealing the resource or candidate

### Requirement: A later fetch is a new snapshot, not an update

Re-importing the same URL MUST create a separate resource when the extracted content is fetched again. The system MUST NOT replace an existing snapshot in place. Existing citations MUST continue to resolve to the resource and text that were saved for them.

#### Scenario: Page changed and is imported again
- **WHEN** the learner previews and confirms the same URL after the page changed
- **THEN** a new web resource is created with the new snapshot
- **AND** the earlier resource keeps its earlier text and remains readable

#### Scenario: Old citation after re-import
- **WHEN** a learner activates a citation created before the re-import
- **THEN** verification reads the old resource's snapshot and compares the stored quote
- **AND** it does not resolve against the newer resource

### Requirement: Snapshot provenance and external access are explicit

A confirmed web resource MUST identify itself as a fetch-time snapshot, show its source domain and original URL, and open that URL in a new tab with `noopener noreferrer`. It MUST NOT present extracted text as the live site or as a downloaded original file.

#### Scenario: Open a confirmed snapshot
- **WHEN** the learner opens a confirmed web resource
- **THEN** the page states that the saved text is a fetch-time snapshot and shows the source domain and original URL
- **AND** the external link opens with `noopener noreferrer`

#### Scenario: Original page changed later
- **WHEN** the live page differs from the saved snapshot
- **THEN** the product does not claim the reading text is current and does not silently re-fetch during reading
