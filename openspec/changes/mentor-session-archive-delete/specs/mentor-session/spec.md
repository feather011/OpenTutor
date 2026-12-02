# Spec Delta

## ADDED Requirements

### Requirement: Sessions and history are scoped to the owner

Listing sessions SHALL return only the authenticated account's sessions, newest updated first, and SHALL support filtering by project id and lifecycle status. The default status SHALL be `active` for backwards compatibility. `archived` sessions SHALL only appear when explicitly requested by an owner-scoped archive listing.

#### Scenario: Default listing hides archived sessions
- **WHEN** the owner lists sessions without a lifecycle status
- **THEN** only active sessions are returned
- **AND** archived sessions are omitted

#### Scenario: Listing archived sessions
- **WHEN** the owner requests archived sessions
- **THEN** only their archived sessions are returned
- **AND** project filtering and pagination still apply

### Requirement: Sessions can be deleted by their owner

The owner SHALL be able to permanently delete a session. The service SHALL transactionally remove the session, all messages, and all mentor exercise drafts owned by that session, regardless of draft status. The deletion SHALL NOT delete the learning project or independently confirmed assessments, attempts, or learning evidence. Another account SHALL NOT be able to discover whether a session exists.

#### Scenario: Permanently deleting a session
- **WHEN** the owner confirms permanent deletion
- **THEN** the session and all its messages are no longer readable
- **AND** all mentor drafts associated with the session are removed
- **AND** the project and independently confirmed learning records remain

#### Scenario: Delete transaction fails
- **WHEN** any session-owned cleanup step fails
- **THEN** the transaction is rolled back
- **AND** the session, messages, and drafts remain unchanged

#### Scenario: Deleting another account's session
- **WHEN** the client deletes another account's session
- **THEN** the request is reported as not found
- **AND** no data is changed

#### Scenario: Deleting a session with an active run
- **WHEN** the owner deletes a session while a run is active
- **THEN** the request is rejected as a conflict
- **AND** the run and its messages are unaffected

### Requirement: Owners can archive and restore sessions

The owner SHALL be able to archive an active session and restore an archived session. Archiving SHALL retain all session data. Repeating the current transition SHALL be idempotent. An archived session SHALL be read-only until restored.

#### Scenario: Archive an inactive session
- **WHEN** the owner archives a session with no active run
- **THEN** it is marked archived
- **AND** it disappears from active history, recent-session navigation, and project active-session summaries
- **AND** its messages and citations remain readable from the archived-session view

#### Scenario: Archive during an active run
- **WHEN** the owner archives a session with an active run
- **THEN** the request is rejected with `409 mentor_run_conflict`
- **AND** the run and session state remain unchanged

#### Scenario: Restore an archived session
- **WHEN** the owner restores one of their archived sessions
- **THEN** it becomes active and appears in active history and recent-session navigation
- **AND** messages, citations, and project snapshot are unchanged

#### Scenario: Archived session is read-only
- **WHEN** a client attempts to send, retry, interrupt, change selected resources, or create a mentor exercise draft in an archived session
- **THEN** the operation is rejected with `409 mentor_session_archived`
- **AND** no message, run, or draft is created

#### Scenario: Archive or restore another account's session
- **WHEN** the client archives or restores a session owned by another account
- **THEN** the request is reported as not found
- **AND** no data is changed

### Requirement: Archived sessions are managed in Settings

The product SHALL provide an archived-session view under Settings. Owners SHALL be able to open an archived conversation read-only, restore it, or permanently delete it. Opening it SHALL NOT implicitly restore it.

#### Scenario: Open an archived session
- **WHEN** the owner opens an archived session
- **THEN** messages and citations are readable
- **AND** the view indicates the session is archived and offers restore
- **AND** sending controls are unavailable

#### Scenario: Restore from Settings
- **WHEN** the owner selects restore in the archived-session view
- **THEN** the session is removed from that list and becomes available in active history

### Requirement: Permanent deletion is explicit in the interface

The interface SHALL distinguish reversible archive from permanent deletion. Before deletion, it SHALL explain that session messages, citations, and associated mentor drafts cannot be recovered, while independent assessments and attempts are retained. Archive SHALL be available as the reversible action.

#### Scenario: Confirm permanent deletion
- **WHEN** the owner selects permanent delete and confirms the warning
- **THEN** the permanent deletion API is called
- **AND** the session disappears from the current list

#### Scenario: Cancel permanent deletion
- **WHEN** the owner cancels the confirmation
- **THEN** the dialog closes
- **AND** the session remains unchanged
