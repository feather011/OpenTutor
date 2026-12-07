# mentor-project-resource-search Specification

## Purpose
让学习者控制导师回答时使用的项目资源范围：选择哪些资源参与回答、看到回答引用了哪些段落，
并让每条引用都能回到原文位置。

## Requirements

### Requirement: The learner controls the scope of resource-answering turns

A project-bound mentor workspace SHALL expose an explicit resource-answering mode with a visible scope. The project scope SHALL be the default when the learner enables this mode from the composer. The learner SHALL be able to restrict it to explicitly selected resources.

#### Scenario: Ask without knowing the source file
- **WHEN** a learner enables resource answering from a project session and leaves its default scope
- **THEN** retrieval considers readable resources linked to that session's project without requiring a file selection

#### Scenario: Stay within selected resources
- **WHEN** a learner opens from a resource detail or chooses selected-resource scope
- **THEN** the scope is visible before asking and retrieval uses only currently authorized selected resources
- **AND** an empty or unavailable selection produces an actionable state without widening the scope

#### Scenario: Stale selection inside selected scope
- **WHEN** some selected resources were deleted or detached from the project
- **THEN** retrieval uses only the remaining valid selections and names the unavailable ones without disclosing foreign metadata
- **AND** the scope stays restricted to selected resources

#### Scenario: Retry keeps the original scope
- **WHEN** the learner retries a failed resource answer, including after reloading the workspace
- **THEN** the retried turn uses the same question, the same answer mode and the resource IDs recorded when it was sent
- **AND** those IDs are rechecked against the current project links, and detached ones are reported as unavailable
- **AND** changing the scope requires sending a new question rather than retrying

#### Scenario: History stays inside the answer scope
- **WHEN** a resource-answering turn follows earlier answers made under a different or wider scope
- **THEN** those earlier questions and answers are not replayed into the model context
- **AND** a selected-scope turn only replays selected-scope history whose recorded resources are still part of the current selection

### Requirement: Retrieval ranks bounded paragraphs against the current question

The service SHALL rank authorized TXT, Markdown and web-snapshot text paragraphs against the current question, use stable original paragraph identifiers and apply turn-level processing and excerpt limits. The search uses lexical matches, including Chinese terminology and technical identifiers.

#### Scenario: Locate evidence late in the right file
- **WHEN** a qualifying passage sits beyond the first excerpt length in a readable candidate within the processing limits
- **AND** another file has the same resource title but no qualifying body text
- **THEN** the qualifying paragraph is returned with the original resource ID and paragraph ID
- **AND** the same-title file is not returned as evidence, because filenames do not count

#### Scenario: Retrieval reaches a coverage limit
- **WHEN** retrieval cannot process the full requested scope because a processing or extraction limit was reached
- **THEN** the learner sees a partial-coverage state
- **AND** the answer represents only searched evidence

#### Scenario: Web snapshot participates in project search
- **WHEN** a confirmed web snapshot is linked to the current project and its stored paragraphs match the question
- **THEN** retrieval returns the snapshot's resource ID, stable paragraph ID and stored quote
- **AND** the resulting citation verifies against the same stored snapshot

#### Scenario: Web snapshot is outside the scope
- **WHEN** a web snapshot is linked to another project or belongs to another account
- **THEN** retrieval neither returns its paragraphs nor reveals its metadata or content

### Requirement: Grounded answers surface evidence and its absence

Resource answers SHALL use the excerpts supplied for that turn and present expandable citations that resolve to actual returned paragraphs. The service SHALL distinguish no qualifying match, no readable documents and partial coverage.

#### Scenario: Verify an answer citation
- **WHEN** a resource answer cites a retrieved paragraph
- **THEN** the learner can open its original paragraph through the existing verification path

#### Scenario: No qualifying evidence
- **WHEN** readable files in the searched scope return no sufficiently relevant paragraph
- **THEN** the resource answer states that it found no supporting evidence within that scope and suggests a next action
- **AND** it produces no verified citations

#### Scenario: Documents are unreadable
- **WHEN** the authorized scope contains only documents for which the system cannot extract supported text
- **THEN** the learner sees a no-readable-documents state with an actionable explanation
- **AND** resources that have metadata but no original file are counted as unreadable, not searched

#### Scenario: Partial coverage offers a manual narrowing
- **WHEN** retrieval reaches a processing limit
- **THEN** the answer states that coverage was partial and shows how much was searched
- **AND** the learner can manually switch to selected resources and resend; the system never changes the scope by itself

### Requirement: Retrieval and citation access enforce current account and project boundaries

Retrieval SHALL derive its account and project from the authenticated mentor session and apply current project links before reading files. Citation expansion SHALL independently check current membership.

#### Scenario: Evidence exists outside the session scope
- **WHEN** a better matching paragraph exists in another account or a different project
- **THEN** retrieval and direct citation access reveal no text or metadata for that paragraph

#### Scenario: A resource is removed after use
- **WHEN** a used resource is deleted or detached from the project
- **THEN** a later question cannot return that resource
- **AND** an earlier citation uses the existing unavailable state when expanded

### Requirement: Web snapshots obey existing retrieval limits and provenance

Web snapshot text MUST use the same per-turn resource, paragraph, result-count and excerpt limits as readable files. A snapshot's saved text bytes MUST count against the same 20 MiB turn budget as stored file bytes. A missing or invalid snapshot MUST be reported as unreadable rather than skipped silently.

#### Scenario: Snapshot text is missing
- **WHEN** a linked web resource has no usable stored snapshot text
- **THEN** retrieval reports it as unreadable in coverage
- **AND** it does not invent substitute text from the live URL

#### Scenario: Snapshot hits the processing budget
- **WHEN** adding a web snapshot would exceed the per-turn byte or paragraph budget
- **THEN** retrieval marks coverage partial and returns only evidence actually searched
- **AND** no citation is created for unsearched snapshot text

#### Scenario: Mixed file and snapshot budget
- **WHEN** a turn searches uploaded files and web snapshots together
- **THEN** stored file bytes and saved snapshot text bytes count against the same 20 MiB turn budget
- **AND** the resource and paragraph limits count both source kinds under the existing rules
- **AND** the reported coverage identifies which source kind could not be processed
