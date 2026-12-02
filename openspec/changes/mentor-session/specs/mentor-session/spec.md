# Spec Delta

## Purpose

Lets a learner hold a persisted, project-bound conversation with an AI mentor whose answers are
grounded in that project's real learning data and whose generated claims never replace assessment
evidence.

## ADDED Requirements

### Requirement: Sessions belong to exactly one learning project

Creating a mentor session SHALL require an authenticated account and a learning project owned by
that account. The session SHALL store the project id and a project-name snapshot. A session's
project SHALL NOT be changed after creation.

#### Scenario: Creating a session for an owned project
- **WHEN** the owner creates a session with one of their project ids
- **THEN** the session is created with that project id and the project's current name as a snapshot

#### Scenario: Creating a session for another account's project
- **WHEN** the client creates a session with a project id owned by another account
- **THEN** the request is reported as not found
- **AND** no session is created

#### Scenario: Changing a session's project
- **WHEN** a session is read after it has messages
- **THEN** it still reports the project id from creation
- **AND** no operation can replace that project id

### Requirement: Sessions and history are scoped to the owner

Listing sessions SHALL return only the authenticated account's sessions, newest updated first, and
SHALL support filtering by project id. Session details SHALL include the project name snapshot but
SHALL NOT embed an unbounded message list.

#### Scenario: Listing own sessions
- **WHEN** the owner lists sessions
- **THEN** only their sessions are returned
- **AND** the order is by most recent update

#### Scenario: Filtering history by project
- **WHEN** the owner filters sessions by one of their project ids
- **THEN** only sessions bound to that project are returned

#### Scenario: Listing another account's sessions
- **WHEN** a client lists sessions while authenticated as another account
- **THEN** none of the first account's sessions are returned

### Requirement: Sessions can be deleted by their owner

The owner SHALL be able to delete a session. Deleting a session SHALL remove its messages and SHALL
NOT delete the learning project or its data.

#### Scenario: Deleting a session
- **WHEN** the owner deletes one of their sessions
- **THEN** the session and its messages are no longer readable
- **AND** the learning project and its data remain

#### Scenario: Deleting another account's session
- **WHEN** the client deletes another account's session
- **THEN** the request is reported as not found
- **AND** the session and its messages remain unchanged

#### Scenario: Deleting a session with an active run
- **WHEN** the owner deletes a session while a run is active
- **THEN** the request is rejected as a conflict
- **AND** the active run and its messages are unaffected

### Requirement: Sending a message persists the user turn before generation

Sending a message SHALL persist the user message before any model work starts. Empty or
over-length content SHALL be rejected without persisting. A session that already has an active
run SHALL reject a second send with a conflict.

#### Scenario: Accepted message
- **WHEN** the owner sends non-empty content to their session
- **THEN** a user message is persisted
- **AND** a generation run is started

#### Scenario: Invalid content
- **WHEN** the owner sends empty content or content beyond the documented limit
- **THEN** the request is rejected as invalid input
- **AND** no message is persisted

#### Scenario: Concurrent send
- **WHEN** the owner sends a second message while the session already has an active run
- **THEN** the request is rejected as a conflict
- **AND** the active run is unaffected
- **AND** no second user message is persisted

#### Scenario: Duplicate client message id
- **WHEN** the owner sends a message whose `clientMessageId` was already used in the session
- **THEN** the request is rejected as a duplicate conflict
- **AND** no second user message is persisted
- **AND** the existing message id is reported

### Requirement: The response stream follows the OpenTutor SSE contract

A successful send SHALL return a `text/event-stream` response that emits `message_start`,
`text_delta`, optionally `tool_start` and `tool_end`, and exactly one terminal `message_end` or
`error` event. Each event SHALL be JSON data, and the stream SHALL carry a stable assistant
message id. The stream SHALL send periodic heartbeats.

#### Scenario: Normal streamed reply
- **WHEN** a run produces text
- **THEN** the client receives `message_start`, one or more `text_delta` events and `message_end`
- **AND** the assistant message id is stable across the stream

#### Scenario: Tool invocation
- **WHEN** the agent invokes a read-only tool during a run
- **THEN** the client receives `tool_start` and `tool_end` with the tool name and outcome

#### Scenario: Failure after streaming started
- **WHEN** the run fails after the stream has started
- **THEN** the client receives one terminal `error` event with a stable error code and no raw
  provider details

### Requirement: Interrupting a run preserves partial output

The owner SHALL be able to interrupt an active run. The run SHALL stop producing tokens, the
assistant message SHALL be persisted as interrupted with the text produced so far, and a later
message SHALL be allowed.

#### Scenario: Owner stops generation
- **WHEN** the owner interrupts an active session run
- **THEN** the response stops producing text
- **AND** the assistant message is stored with status `interrupted` and its partial content
- **AND** the session is no longer reported as running

#### Scenario: Interrupting a finished run
- **WHEN** the owner interrupts a session with no active run
- **THEN** the request is accepted as a no-op
- **AND** existing messages are unchanged

### Requirement: Streamed assistant content survives disconnects

While a run is streaming, the assistant message SHALL be updated periodically with the text already
produced. A browser refresh or network disconnect SHALL NOT erase assistant content that was
already persisted. On an abnormal process exit, the last persisted partial content SHALL remain
readable and the message SHALL not stay `streaming` forever.

#### Scenario: Refresh during a run
- **WHEN** the owner refreshes the workspace while the assistant is streaming
- **THEN** the assistant message read after refresh contains the content persisted so far
- **AND** the session is eventually reported as not running

#### Scenario: Network disconnect
- **WHEN** the browser connection drops during a run
- **THEN** the assistant message keeps the last persisted partial content
- **AND** a later run is not blocked once the old run is recovered or interrupted

#### Scenario: Process exits during a run
- **WHEN** the service process exits while a run is streaming
- **THEN** the last persisted partial content remains readable
- **AND** stale-run recovery marks the message interrupted rather than leaving it `streaming`

### Requirement: Stale streaming messages are recovered safely

Recovery SHALL mark a `streaming` assistant message as `interrupted` only when its heartbeat is
older than the configured threshold. Messages with a fresh heartbeat SHALL remain untouched.
Repeated recovery SHALL be idempotent, and a process crash SHALL not leave a permanent `streaming`
message.

#### Scenario: Stale message is recovered
- **WHEN** a streaming message's heartbeat is older than the threshold
- **THEN** recovery marks it `interrupted` with a stale-run error code
- **AND** its persisted partial content remains readable

#### Scenario: Fresh run is not touched
- **WHEN** another run is still updating its heartbeat
- **THEN** recovery leaves its message `streaming`
- **AND** its run lock and output are unaffected

#### Scenario: Repeated recovery is idempotent
- **WHEN** recovery runs again after a message is already interrupted
- **THEN** the message status and content are unchanged
- **AND** no additional failure record is created

#### Scenario: Crash leaves no permanent running state
- **WHEN** the process exits during a run and later restarts
- **THEN** startup, periodic, or lazy recovery eventually marks the message interrupted
- **AND** no message remains `streaming` forever

### Requirement: Failed runs remain visible and retryable without duplicating the user message

A failed model or tool run SHALL persist an assistant message with a stable error code. The
original user message SHALL remain. Retrying SHALL create a new assistant attempt for that same
user message rather than persisting another user message.

#### Scenario: Model failure
- **WHEN** the provider call fails before or during streaming
- **THEN** the assistant message is stored with status `failed` and a stable error code
- **AND** the user message remains readable

#### Scenario: Retrying a failed turn
- **WHEN** the owner retries a failed assistant message
- **THEN** a new assistant attempt is started for the existing user message
- **AND** no additional user message is created

### Requirement: Sessions survive refresh and service restart

Sessions, user messages and terminal assistant messages SHALL be recoverable from OpenTutor
persistence after a page refresh or service restart. A run that was active when the process
stopped SHALL NOT remain reported as running forever.

#### Scenario: Refresh restores the conversation
- **WHEN** the owner refreshes the workspace
- **THEN** the session and its persisted messages are returned in order

#### Scenario: Restart during a run
- **WHEN** the service stops while a session has an active run
- **THEN** that run is eventually reported as interrupted or failed, never permanently running
- **AND** the persisted user message remains

#### Scenario: Rebuilding a run from messages
- **WHEN** a new run starts after a restart
- **THEN** it rebuilds a bounded transcript from persisted user and assistant messages
- **AND** it does not depend on a serialized agent state
- **AND** the conversation remains usable

### Requirement: Only complete turns are replayed to the agent

The service SHALL replay only complete turns — a complete user message followed by a complete
assistant message — into the runtime. Streaming, interrupted and failed assistant messages, their
user turns, and system messages SHALL NOT be replayed as prior answers. All persisted messages
SHALL remain visible in the history.

#### Scenario: Failed assistant output is not replayed
- **WHEN** a later run starts after a failed or interrupted turn
- **THEN** that partial assistant output is not injected as a complete prior answer
- **AND** the failed/interrupted messages remain visible in the session

#### Scenario: Retry replays history once
- **WHEN** the owner retries the latest failed assistant message
- **THEN** prior complete turns are replayed before the target user message
- **AND** the target user message is supplied exactly once as the current input
- **AND** it is not also present in the replayed transcript
- **AND** no new user message is created

#### Scenario: Retry of a non-latest failure
- **WHEN** the owner retries a failed assistant message that is not the latest session message
- **THEN** the retry is rejected as invalid input
- **AND** no generation or message is created

### Requirement: Mentor data is isolated across accounts

Every session, message, credential and stream endpoint SHALL be scoped to the authenticated
account. Another account's resource SHALL be reported as not found, without revealing its
existence or content.

#### Scenario: Reading another account's session
- **WHEN** the client requests another account's session or messages
- **THEN** the request is reported as not found
- **AND** no title, content or project name is returned

#### Scenario: Interrupting another account's session
- **WHEN** the client interrupts another account's session
- **THEN** the request is reported as not found
- **AND** the owner's run is unaffected

### Requirement: Provider credentials are stored only as authenticated ciphertext

Provider secrets SHALL be persisted only as server-side authenticated ciphertext. The encryption
key SHALL come from server configuration and SHALL NOT be stored in the database or repository.
Credential APIs SHALL return metadata only. Logs, SSE events and error responses SHALL NOT contain
the secret.

#### Scenario: Saving a credential
- **WHEN** the owner saves a provider credential
- **THEN** only ciphertext is stored in the database
- **AND** the response contains metadata without the secret

#### Scenario: Encryption key is missing
- **WHEN** the server has no valid credential-encryption key
- **THEN** credential operations and mentor runs fail closed with an explicit unavailable error
- **AND** no plaintext fallback is used

#### Scenario: Reading credential metadata
- **WHEN** the owner reads their credential configuration
- **THEN** the provider, model and status are returned
- **AND** the raw secret is never returned

### Requirement: Credential lifecycle is explicit and account-scoped

An account SHALL have at most one active provider credential. Updating replaces the stored secret;
deleting removes it. Deleting or invalidating the credential SHALL prevent new runs with an
explicit error while leaving existing sessions and messages readable.

#### Scenario: Updating a credential
- **WHEN** the owner saves a new credential value
- **THEN** the previous ciphertext is replaced
- **AND** no old secret is returned

#### Scenario: Deleting a credential
- **WHEN** the owner deletes their credential
- **THEN** subsequent sends fail with an explicit “credential not configured” error
- **AND** existing sessions and messages remain readable

#### Scenario: Provider rejects the stored credential
- **WHEN** a run uses a credential the provider rejects
- **THEN** the run fails with a stable authentication error code
- **AND** the secret is not returned or logged
- **AND** the owner can replace the credential and retry

#### Scenario: Credential operations are account-scoped
- **WHEN** two accounts each save a provider credential
- **THEN** each account reads only its own metadata
- **AND** neither account can observe or use the other's secret

### Requirement: Tools are read-only and bound to the session's owner and project

Tools SHALL be executed by the server with the authenticated user id and the session's project id
injected outside the model. The model SHALL NOT supply another user id or project id. Tools SHALL
only read the current project and SHALL reject cross-project or cross-account identifiers as not
found. No write tool and no generic database tool SHALL be available.

#### Scenario: Tool reads the current project
- **WHEN** the agent calls a learning-data tool
- **THEN** the tool reads only the session owner's current project
- **AND** the tool result identifies its source

#### Scenario: Model supplies another project id
- **WHEN** the model supplies a project or resource id outside the current project
- **THEN** the tool returns no data and reports not found
- **AND** the response does not reveal whether that resource exists

#### Scenario: Tool activity is recorded
- **WHEN** a tool call completes
- **THEN** the assistant message records the tool name, status, input summary, result summary and
  duration
- **AND** the record is available when the session is read again

#### Scenario: Write attempt
- **WHEN** the model attempts to create, update or delete learning data
- **THEN** no such tool is available
- **AND** no learning data is changed

### Requirement: The base context contains only the current project basics

The default model context SHALL contain only the current project's name, goal, subject, status,
availability, current date and the mentor's operating rules. Detailed learning data — tasks,
knowledge structure, mastery, assessment summaries — SHALL be retrieved through read-only tools.
The context SHALL NOT contain another project's data, full assessment questions or answers,
resource full text, activities, plans, long-term memory, or a duplicate snapshot of the tool data.

#### Scenario: Building the base context
- **WHEN** a run starts for a project-bound session
- **THEN** the context contains only the current project's basics and operating rules
- **AND** it contains no task, knowledge, mastery or assessment dump
- **AND** no other project's data is included

#### Scenario: Learning detail is retrieved on demand
- **WHEN** the mentor needs a task, knowledge node, mastery value or assessment summary
- **THEN** it obtains the data through a read-only tool
- **AND** the result is not duplicated from a preloaded context snapshot

#### Scenario: Assessment privacy
- **WHEN** a tool returns assessment information
- **THEN** it contains summary fields only
- **AND** it does not contain the full question set or the user's per-question answers

### Requirement: Context and tool results declare provenance and unknowns

The project brief and every tool result SHALL carry `source` and `asOf`. Bounded tool results SHALL
mark `truncated`; absent data SHALL carry `unknownReason` rather than a fabricated value.

#### Scenario: Bounded tool result
- **WHEN** a tool result exceeds its bound
- **THEN** the result is trimmed deterministically
- **AND** it is marked as truncated

#### Scenario: Missing data
- **WHEN** a requested learning fact is absent
- **THEN** the result reports it as unavailable with an unknown reason
- **AND** no value is invented

### Requirement: Mastery claims require assessment evidence

The mentor SHALL only state mastery returned by the mastery tool and backed by completed
assessment evidence. The project progress percentage SHALL NOT be presented as real learning
progress. A statement by the model SHALL NOT create or modify mastery.

#### Scenario: Evidence-backed mastery
- **WHEN** the mastery tool returns a node with completed assessment evidence
- **THEN** the mentor may report that mastery together with its evidence basis

#### Scenario: No evidence
- **WHEN** the mastery tool returns no evidence for a node
- **THEN** the mentor reports it as not assessed
- **AND** no percentage or mastery level is stated

#### Scenario: Model claims mastery
- **WHEN** the model claims the learner has mastered a node in conversation
- **THEN** no learner mastery state is changed

### Requirement: Project deletion preserves history but blocks new generation

Deleting a learning project SHALL NOT delete its mentor sessions or messages. Historical sessions
and messages SHALL remain readable with the project-name snapshot. New sends and retries SHALL be
rejected with a conflict stating that the project is unavailable; an active run for that project
SHALL be stopped by the project-deletion flow.

#### Scenario: History after project deletion
- **WHEN** the owner deletes a project that had mentor sessions
- **THEN** the sessions and their messages remain readable
- **AND** the project name snapshot is still shown
- **AND** the session reports that the project is unavailable

#### Scenario: Sending after project deletion
- **WHEN** the owner sends a message or retries in a session whose project was deleted
- **THEN** the request is rejected with a project-unavailable conflict
- **AND** no new generation starts

#### Scenario: Project deleted during a run
- **WHEN** a project is deleted while one of its mentor runs is active
- **THEN** the project-deletion flow cancels that run
- **AND** its assistant message is persisted as interrupted

#### Scenario: Cancellation blocks project deletion
- **WHEN** the project-deletion flow cannot stop an active mentor run before the timeout
- **THEN** the project is not deleted
- **AND** the deletion request reports that the project deletion is blocked
- **AND** the project remains usable after the temporary guard is cleared

#### Scenario: Project deletion fails after cancellation
- **WHEN** project deletion fails after its mentor runs have been stopped
- **THEN** the project and its mentor sessions remain
- **AND** new generation is allowed again after the temporary guard is cleared

### Requirement: Project responses expose real mentor-session relations

A project response SHALL report mentor-session relation availability as available and SHALL
include the ids of the owner's sessions bound to that project, ordered deterministically.

#### Scenario: Project with mentor sessions
- **WHEN** the owner reads a project that has mentor sessions
- **THEN** `mentorSessionIds` contains those session ids
- **AND** the relation availability is reported as available

#### Scenario: Project without mentor sessions
- **WHEN** the owner reads a project with no mentor sessions
- **THEN** `mentorSessionIds` is an empty list
- **AND** the availability is still reported as available

### Requirement: The mentor workspace uses real session data

The mentor workspace and history page SHALL read sessions and messages from the mentor API rather
than demonstration data. In API mode a failed request SHALL show an error state and SHALL NOT fall
back to demonstration sessions. The workspace SHALL show the session's project and the source of
the data.

#### Scenario: Real session list
- **WHEN** the user opens the mentor workspace in API mode
- **THEN** sessions come from the mentor API
- **AND** no mock session is displayed

#### Scenario: API failure
- **WHEN** the mentor API request fails
- **THEN** the workspace shows an error with a retry path
- **AND** it does not display demonstration sessions
