# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
