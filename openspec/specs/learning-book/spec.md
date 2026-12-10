# learning-book Specification

## Purpose

Defines a project-scoped, editable learning book built from project resources: a reviewed outline, on-demand chapters, verified source snapshots, protected edits, fenced generation, recoverable failures, isolated practice, and explicit deletion boundaries.

## Requirements

### Requirement: A book is project-scoped and has an explicit lifecycle

Creating a book SHALL require an owned project and a goal. The first version SHALL allow one book per project while keeping an independent book id. Deleting a book SHALL remove its chapters, runs, previews and book practice drafts, and SHALL retain independent assessments, attempts, question-bank entries and activities.

#### Scenario: Create a book
- **WHEN** the owner creates a book with a goal and project resources
- **THEN** one book exists for that project
- **AND** no assessment, task, knowledge node or plan entry is created

#### Scenario: Delete and restart
- **WHEN** the owner deletes the book and creates a new one
- **THEN** book content is removed and independent assessments remain readable

#### Scenario: Foreign account
- **WHEN** another account requests the book
- **THEN** the request fails as not found

### Requirement: Selected resources can change only before outline confirmation

Before outline confirmation, the learner SHALL be able to change the selected project resources. A change SHALL mark the existing outline as requiring review and SHALL invalidate results based on the old sources; it SHALL NOT silently reuse them. A change SHALL be rejected while an outline run is active. After confirmation, the selection SHALL be fixed; resource deletion or unlinking SHALL leave the selection but mark its sources unavailable.

#### Scenario: Change before confirmation
- **WHEN** the learner changes selected resources before confirming the outline
- **THEN** the outline is marked for review and must be regenerated or reconfirmed before chapter generation

#### Scenario: Change during generation
- **WHEN** an outline run is active
- **THEN** changing selected resources is rejected

#### Scenario: After confirmation
- **WHEN** the outline is confirmed and a resource is later unlinked
- **THEN** the selection is unchanged and the affected sources are marked unavailable

### Requirement: Book content is separate from knowledge structure and learning paths

Book chapters SHALL be stored independently from knowledge chapters, knowledge nodes and learning-path steps. Generating, editing or reading a chapter SHALL NOT create or change knowledge structure, plans, tasks, mastery or assessments by itself.

#### Scenario: Generate a chapter
- **WHEN** a chapter is generated and saved
- **THEN** no knowledge node, plan entry, task or assessment is created

#### Scenario: Reading does not imply mastery
- **WHEN** the learner reads or edits a chapter
- **THEN** no mastery claim or learning evidence is produced

### Requirement: Outline generation produces an editable draft

Outline generation SHALL use only selected resources still linked to the project and SHALL persist chapter placeholders. In the draft, the learner SHALL be able to add blank chapters, edit titles, reorder and delete empty chapters. These mutations SHALL use the outline version and SHALL be rejected while an outline run is active.

#### Scenario: Edit the draft
- **WHEN** the learner adds a blank chapter, renames or reorders
- **THEN** the draft is saved with a new outline version

#### Scenario: Delete an empty chapter
- **WHEN** the learner deletes a chapter with no saved content
- **THEN** it is removed from the draft
- **AND** a chapter with content or a pending preview cannot be deleted this way

#### Scenario: Mutation during generation
- **WHEN** an outline run is active and the learner edits the outline
- **THEN** the request is rejected as a conflict

#### Scenario: Stale outline edit
- **WHEN** the outline changed after the learner's version
- **THEN** the edit is rejected and the draft remains unchanged

### Requirement: Outline confirmation keeps chapter identity while allowing safe edits

Confirming an outline SHALL require the current outline version and no active outline run. After confirmation, the learner MAY add blank chapters, rename and reorder chapters; chapters with saved content or a pending preview SHALL NOT be deleted. Reordering SHALL change only positions and SHALL preserve chapter ids and bodies. Confirming SHALL NOT create chapter bodies or assessments.

#### Scenario: Confirm
- **WHEN** the learner confirms the current outline
- **THEN** the book becomes confirmed and existing chapter ids are preserved

#### Scenario: Add and reorder after confirmation
- **WHEN** the learner adds a blank chapter or reorders chapters after confirmation
- **THEN** the structure is saved with a new outline version
- **AND** existing chapter bodies remain attached to their original ids

#### Scenario: Delete a chapter with content
- **WHEN** the learner tries to delete a chapter with saved content or a pending preview
- **THEN** the deletion is rejected

#### Scenario: Stale confirmation
- **WHEN** the outline changed after the learner's version
- **THEN** confirmation is rejected and the draft remains unchanged

### Requirement: Generation runs use database claims and request binding

The system SHALL atomically claim at most one active outline run per book and one active chapter run per chapter using database uniqueness. A run SHALL be bound to a request fingerprint covering user, book, chapter, kind, base versions, selected resource ids and prompt version, not live source hashes. Replaying the same id and fingerprint SHALL return the existing run with its first source snapshot; a different fingerprint SHALL be rejected.

#### Scenario: Replay uses the first snapshot
- **WHEN** resources changed after a run and the same request id is replayed
- **THEN** the existing run and its first source snapshot are returned
- **AND** the fingerprint is not recomputed from current resource text

#### Scenario: Replay filters current sources
- **WHEN** a replayed result contains citations whose sources are now unlinked or changed
- **THEN** the run identity and status are returned
- **AND** the citation quote and source name are still filtered by current permissions and hashes

#### Scenario: Duplicate request
- **WHEN** the same client request id and inputs are replayed while running
- **THEN** the existing run state is returned and no new model call is made

#### Scenario: Replay after success
- **WHEN** the same request id and inputs are replayed after success
- **THEN** the existing result or preview is returned and no new model call is made

#### Scenario: Replay after failure
- **WHEN** the same request id and inputs are replayed after failure
- **THEN** the failed run is returned and no automatic retry starts

#### Scenario: Same id, different inputs
- **WHEN** the same client request id is reused with different inputs
- **THEN** the request is rejected as a conflict

#### Scenario: Concurrent chapter generation
- **WHEN** two requests target the same chapter
- **THEN** one run owns generation and the other is rejected as running

### Requirement: Generation uses fencing and stale recovery

A run SHALL have a claim token and lease. Completion SHALL write only while the token, running status and unexpired lease still match. A new run or stale recovery SHALL invalidate older tokens so a late worker cannot write results, release a newer lock or overwrite newer state. Provider calls SHALL NOT be described as exactly once.

#### Scenario: Late worker
- **WHEN** an expired run's worker returns after a newer run started
- **THEN** its result is discarded and no chapter or preview is changed
- **AND** it cannot release the newer run's active claim or overwrite its state

#### Scenario: Expired lease
- **WHEN** a run exceeds its lease
- **THEN** a later request may mark it stale and start a new run

#### Scenario: Failure
- **WHEN** the model call fails or output is invalid
- **THEN** the run is failed and saved chapters remain unchanged

### Requirement: Generation input and output are bounded and verified

Generation SHALL use a bounded source snapshot and SHALL validate output structure, lengths and citation references before saving any preview. Truncated, incomplete, oversized or malformed output SHALL fail without changing saved chapters. The default model token limit SHALL NOT be treated as a guarantee of sufficient chapter length.

#### Scenario: Invalid output
- **WHEN** output is not valid JSON, incomplete, too long or cites unknown paragraphs
- **THEN** the run fails with a stable reason and no preview is saved

#### Scenario: Source budget
- **WHEN** selected sources exceed the configured budget
- **THEN** only the bounded snapshot is used and truncation is recorded

### Requirement: Citations use server snapshots and detect changes

The system SHALL persist a source snapshot with paragraph hashes for each run. Model output SHALL reference only snapshot paragraphs, and the server SHALL fill citation metadata from its own snapshot, never from a model quote. Every book, chapter, preview, run and practice response SHALL hide quote and source name when the resource is unlinked or the current paragraph hash differs from the snapshot.

#### Scenario: Citation accepted
- **WHEN** the model cites a snapshot paragraph
- **THEN** the citation stores the server's hash and metadata without storing a model quote

#### Scenario: Citation outside snapshot
- **WHEN** the model cites an unoffered paragraph
- **THEN** the output is rejected and no preview is saved

#### Scenario: Source changed
- **WHEN** the resource is unlinked or the paragraph text hash changed
- **THEN** the citation is marked unavailable or changed with no quote text

#### Scenario: Compare a changed paragraph
- **WHEN** the learner opens the current paragraph of a changed citation
- **THEN** the current text is shown with an explicit “different from generation” label
- **AND** it is not presented as the verified original quote

#### Scenario: Chapter body retained
- **WHEN** a citation becomes unavailable
- **THEN** the saved explanation body remains readable and is not presented as verified source text

### Requirement: Previews and edits follow one versioned state machine

Generated chapter content SHALL be stored as a preview, not applied directly. A chapter SHALL have at most one pending preview. Confirming SHALL require the preview id and the chapter version the learner saw; the chapter body and citations SHALL update atomically and the version SHALL increase. Editing after generation SHALL make confirmation conflict. Second generation with a pending preview SHALL be rejected.

#### Scenario: Confirm preview
- **WHEN** the learner confirms a pending preview with the current chapter version
- **THEN** body and citations are replaced atomically

#### Scenario: Edit after preview
- **WHEN** the chapter version differs from the preview base version at confirmation
- **THEN** confirmation is rejected and the edited body remains
- **AND** the stale preview remains viewable with an offer to discard and regenerate

#### Scenario: Repeat confirm
- **WHEN** the same preview is confirmed again after its confirmation
- **THEN** the recorded confirmation result and confirmed chapter version are returned
- **AND** a later edited chapter is not presented as that earlier result

#### Scenario: Discard
- **WHEN** the learner discards a pending preview
- **THEN** the chapter is unchanged and repeating discard has no further effect

#### Scenario: Concurrent confirm
- **WHEN** two confirms of the same preview race
- **THEN** one applies and the other returns the confirmed chapter or a conflict without double update

#### Scenario: Second generation with a pending preview
- **WHEN** a pending preview exists and the learner starts another generation
- **THEN** the request is rejected and the pending preview is unchanged

#### Scenario: Concurrent discard
- **WHEN** two discards or a confirm and a discard race
- **THEN** exactly one terminal preview state wins and the chapter is updated at most once

### Requirement: Chapter edits require an expected version

Saving chapter title or body SHALL require the version the learner saw. A stale write SHALL be rejected as a conflict and SHALL NOT modify the saved chapter.

#### Scenario: Save edit
- **WHEN** the learner saves with the current version
- **THEN** the chapter is updated and the version increases

#### Scenario: Stale save
- **WHEN** the learner saves with an outdated version
- **THEN** the write is rejected and the stored chapter is unchanged

### Requirement: Book practice is isolated from mentor and reading drafts

Book practice SHALL use origin `book` and a book/chapter identifier, with dedicated generation, read and confirm entry points. Mentor and reading endpoints SHALL NOT read or confirm book drafts, and book endpoints SHALL NOT read or confirm mentor/reading drafts. Confirm SHALL revalidate ownership, chapter and citation hashes.

#### Scenario: Cross-origin access
- **WHEN** a mentor or reading endpoint receives a book draft id
- **THEN** it returns not found

#### Scenario: Citation invalid before confirm
- **WHEN** a cited source was unlinked or changed before confirmation
- **THEN** confirmation fails with a stable conflict and creates no assessment

#### Scenario: Chapter changed before practice confirm
- **WHEN** the chapter or its citation set changed after the practice draft was generated
- **THEN** confirmation fails and no assessment is created

#### Scenario: Duplicate confirm
- **WHEN** the same book practice is confirmed again
- **THEN** the same assessment is returned and no second assessment is created

### Requirement: Practice generation and assessment follow existing rules

Book practice SHALL generate two single-choice questions from the chapter's currently verified citations, validate them with the existing exercise rules and require explicit confirmation before creating an assessment. Correct answers SHALL NOT be returned by the assessment read API before submission. No knowledge-node link or mastery claim SHALL be created automatically.

#### Scenario: Generate and confirm
- **WHEN** the learner confirms a valid book practice draft
- **THEN** one assessment is created in the project

#### Scenario: Answers before submission
- **WHEN** the learner opens the assessment before submitting
- **THEN** correct answers and explanations are not exposed

#### Scenario: No automatic mastery
- **WHEN** practice is generated or confirmed
- **THEN** no knowledge-node link or mastery claim is created automatically

#### Scenario: Book citation hashes
- **WHEN** a book practice draft, confirmation or result is shown
- **THEN** its citations carry and check the book source hashes
- **AND** existing mentor and reading citations keep their current behavior

### Requirement: Deletion and locking preserve data boundaries

Mutations SHALL lock the project, then book, then chapter, run, preview or draft. Project deletion SHALL remove book data and book drafts before its existing dependent cleanup, leaving no orphan book. Book deletion SHALL NOT cascade to independent assessments. Resource removal SHALL keep book text but make citations unavailable. Degrading the schema SHALL refuse while book data or book drafts exist.

#### Scenario: Project deletion
- **WHEN** the owner deletes the project
- **THEN** book, chapters, runs, previews and book drafts are removed
- **AND** no request can recreate them afterwards

#### Scenario: Book deletion
- **WHEN** the owner deletes only the book
- **THEN** independent assessments and attempts remain

#### Scenario: Downgrade with data
- **WHEN** a migration downgrade runs while book data exists
- **THEN** it is refused with a stable explanation

### Requirement: Resource row serializes link changes including zero links

Resource link mutations and deletion SHALL first lock the resource row before reading the link set, including when the resource currently has no project links. This SHALL serialize updates and deletes on the same resource. No operation SHALL hold a project lock and then wait for a resource row.

#### Scenario: Zero links and concurrent link
- **WHEN** a zero-link resource is deleted while another request adds project B
- **THEN** one operation wins on the resource row
- **AND** either the delete commits before the link and the update returns not found, or the update commits and the delete removes the new link with the resource

#### Scenario: Same resource updates
- **WHEN** two updates change the same resource's project links
- **THEN** the resource row serializes them and no link is silently lost

#### Scenario: Project deletion interleaves
- **WHEN** project deletion and resource deletion interleave
- **THEN** they use the resource row and project row protocol without a lock-order cycle
- **AND** the final state contains no orphan link

#### Scenario: Foreign-key cascade path
- **WHEN** PostgreSQL reaches the link rows through a foreign-key cascade instead of the explicit delete
- **THEN** the same no-orphan and no-deadlock guarantees hold

### Requirement: Resource mutations lock and re-read surviving projects

After the resource row lock, resource mutations SHALL lock linked project rows in ascending order and re-read. Link additions require the same row lock, so none can appear later; project deletions MAY remove links and SHALL be dropped. An unlocked project SHALL cause rollback and at most three retries, then a retryable error. Book operations SHALL lock the project and revalidate before commit.

#### Scenario: Cross-project update
- **WHEN** an update adds project B while another request deletes the resource
- **THEN** the resource row serializes them and the final state has either the updated links with the resource or no resource and no links

#### Scenario: Project deletion removes a link
- **WHEN** a linked project is deleted while a resource mutation waits on it
- **THEN** the mutation re-reads and drops the removed project without creating an orphan link

#### Scenario: Unlocked project appears
- **WHEN** an unlocked project is still present after locking
- **THEN** the mutation rolls back and retries from a fresh transaction
- **AND** it does not append locks out of order while holding a higher lock

#### Scenario: Retry exhaustion
- **WHEN** the link set keeps changing beyond the retry limit
- **THEN** the request returns a retryable 409 conflict without deleting anything

#### Scenario: Deletion commits first
- **WHEN** resource deletion commits before a book confirmation
- **THEN** the confirmation sees the unlinked source and fails without creating a preview

#### Scenario: Book commits first
- **WHEN** book confirmation commits before resource deletion
- **THEN** the saved citation later becomes unavailable and the chapter body remains

#### Scenario: Multi-project resource
- **WHEN** a resource belongs to several projects
- **THEN** its mutation locks those projects in sorted order and preserves all links

### Requirement: Isolation and retry boundaries are explicit

Under PostgreSQL READ COMMITTED the server SHALL re-read committed links after acquiring resource and project locks. Under SQLite it SHALL rely on transaction serialization. State transitions SHALL use conditional updates and rowcount checks. Retries SHALL restart the whole transaction with at most three attempts and SHALL NOT repeat a completed model call.

#### Scenario: PostgreSQL re-read
- **WHEN** another transaction committed a link change before the locks were granted
- **THEN** the re-read observes it and the operation covers or rejects it

#### Scenario: SQLite serialization
- **WHEN** two write transactions overlap on SQLite
- **THEN** the database serializes them and conditional updates decide the winner

#### Scenario: Model result already returned
- **WHEN** a lock retry is needed after the model call returned
- **THEN** the model is not called again
- **AND** an unsaved result is recorded as failed or superseded with an explanation that regeneration may cost

### Requirement: Recovery and observability are explicit

Book reads SHALL expose active runs and pending previews for reload. Terminal run retention SHALL be bounded but SHALL NOT prune any request record within the idempotency window, a pending preview or audit. Replay SHALL be guaranteed only inside that window; afterwards the same id MAY start a new run. Failed runs SHALL retry only with a new id. Reading position SHALL be stored per account, project and book with a missing-chapter fallback.

#### Scenario: Reload during generation
- **WHEN** the learner reloads while a run is active
- **THEN** the page shows the active run state and does not start another run automatically

#### Scenario: Reload with preview
- **WHEN** the learner reloads with a pending preview
- **THEN** the preview remains available for confirm or discard

#### Scenario: Retry a failed run
- **WHEN** the learner retries after a failure
- **THEN** a new request id is required and the failed run remains as history

#### Scenario: Replay after the idempotency window
- **WHEN** the same request id is used after its run was pruned beyond the window
- **THEN** a new run MAY start
- **AND** the system does not claim the original result or non-duplication

#### Scenario: Missing chapter position
- **WHEN** the saved chapter no longer exists
- **THEN** the reader falls back to the first chapter or the outline

### Requirement: The interface has one project entry and clear states

The project SHALL expose one learning-book entry without duplicating mentor, reading, practice or knowledge entries. The page SHALL cover empty, loading, generation, failure, pending preview, editing conflict, citation unavailable/changed and practice confirmation states, and SHALL remain usable at 390 px without horizontal page overflow.

#### Scenario: Empty state
- **WHEN** the project has no book
- **THEN** the page offers resource selection and a goal

#### Scenario: Failure state
- **WHEN** generation fails
- **THEN** saved chapters remain readable and a retry is offered

#### Scenario: Narrow viewport
- **WHEN** the book is used at 390 px
- **THEN** outline, chapter, citations and actions remain usable without horizontal page overflow
