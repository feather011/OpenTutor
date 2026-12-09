# mentor-teaching-approaches Specification

## Purpose
Defines how a learner chooses, per mentor message, whether the mentor decides the approach (`auto`), explains directly, offers a hint first or guides the learner's thinking, and how that request is recorded, retried, displayed and kept independent of answer scope, evidence and assessment semantics.

## Requirements

### Requirement: A teaching approach is chosen per turn

A send request SHALL accept an optional teaching approach of `auto`, `direct`, `hint` or `guided`, defaulting to `auto` when omitted. The approach SHALL apply to that message only and SHALL NOT become a persisted session preference. An unknown value SHALL be rejected as invalid input without persisting a message.

#### Scenario: Default approach
- **WHEN** a message is sent without a teaching approach
- **THEN** the turn uses `auto` and the recorded request is `auto`

#### Scenario: Explicit approach
- **WHEN** the learner sends a message with `hint`
- **THEN** that turn uses `hint`

#### Scenario: Automatic approach
- **WHEN** a turn uses `auto`
- **THEN** the mentor is instructed to choose an approach from the question and available context
- **AND** the system does not build a separate classifier or claim accurate recognition of the learner's state
- **AND** it does not record which style the model actually used

#### Scenario: Unknown approach
- **WHEN** a request carries a value outside the four allowed approaches
- **THEN** the request fails as invalid input and no user message is persisted

#### Scenario: Next message is independent
- **WHEN** the learner sends one message with `guided` and the next with no explicit approach
- **THEN** the second turn uses `auto`

### Requirement: The user turn records the requested approach

The server SHALL persist the effective teaching approach on the user message of that turn and SHALL report it on the turn's stream. Assistant messages SHALL NOT claim an approach of their own. Messages created before this change SHALL keep a NULL value meaning no request was recorded; they SHALL behave as before the change and SHALL NOT be presented as if the user had chosen `direct`.

#### Scenario: Persisted across refresh
- **WHEN** a message sent with `hint` is reloaded from the message list
- **THEN** its user turn reports `hint`

#### Scenario: Legacy message
- **WHEN** a user message stored before this change is loaded
- **THEN** it reports no recorded request and behaves as before the change
- **AND** the interface does not label it as `direct`

#### Scenario: Server confirms the recorded request
- **WHEN** a new turn starts streaming
- **THEN** the stream reports the recorded teaching approach for that turn
- **AND** the client treats a missing report as an unsupported backend and tells the learner the choice was not confirmed
- **AND** it does not treat the absence as the choice having been applied

#### Scenario: Duplicate client message id
- **WHEN** the same client message id is sent again
- **THEN** the server rejects the duplicate without changing the original turn's recorded request
- **AND** the client does not present the newer control value as applied

### Requirement: Retry reuses the recorded request

Retrying a failed assistant answer SHALL repeat the teaching approach recorded on its user turn, regardless of the current composer selection. An `auto` turn SHALL retry as `auto`. A legacy turn with no recorded request SHALL retry with the pre-change behavior. Retry SHALL NOT create another user message and SHALL NOT change the recorded value.

#### Scenario: Retry after changing the composer
- **WHEN** the learner sent with `hint`, changes the composer to `auto` and retries the failed answer
- **THEN** the retry uses `hint`

#### Scenario: Retry an automatic turn
- **WHEN** a failed turn was sent with `auto`
- **THEN** the retry uses `auto`

#### Scenario: Legacy retry
- **WHEN** the failed turn predates this change
- **THEN** the retry uses the pre-change behavior and records no user request
- **AND** the stream reports an explicit empty request rather than an absent report
- **AND** the client does not treat it as an unsupported backend

### Requirement: The approach is independent of scope, evidence and authorization

The teaching approach SHALL NOT change the answer scope, the selected-resource snapshot, project authorization, retrieval, evidence passed to the model, tool permissions or citation verification. It SHALL apply only to the guidance given to the model for that turn.

#### Scenario: Same evidence under different approaches
- **WHEN** the same question and scope are sent with `direct` and with `hint`
- **THEN** both turns use the same scope rules and the same evidence sources

#### Scenario: Selected snapshot unchanged
- **WHEN** the learner sends a `hint` message in selected scope
- **THEN** the turn uses the resource ids recorded at send, not the current selection

#### Scenario: Ownership unchanged
- **WHEN** another account tries to read or retry a message with any approach
- **THEN** the request behaves as the existing ownership rules require

### Requirement: The approach is guidance, not an enforced behavior

The approach SHALL be expressed to the model as guidance and SHALL NOT be described to the learner as a guarantee that hints hide the answer. The interface SHALL state that the mentor will try to follow the chosen approach and that the learner may ask for a full explanation or answer at any time. `auto` SHALL NOT be described as a reliable assessment of the learner's understanding.

#### Scenario: Honest interface copy
- **WHEN** the learner selects `hint`
- **THEN** the interface says the mentor will try to offer a hint first
- **AND** it does not promise that the answer is hidden

#### Scenario: Automatic copy
- **WHEN** the learner leaves the control at `auto`
- **THEN** the interface says the mentor will choose an approach for each question
- **AND** it does not promise that the choice matches the learner's actual state

#### Scenario: Learner asks for the full answer
- **WHEN** the learner follows a hint turn with a request for the complete answer
- **THEN** the next turn is answered normally under its own approach

### Requirement: Fixed-text branches depend on the actual turn conditions

A turn SHALL keep fixed text without a model call only when it is `suggestion_only` or when its scope is not `general` and it has no evidence. Other turns, including `general`-scope suggestion questions and suggestion questions with evidence, MAY call the model and SHALL use the requested approach. The server-owned suggestion block SHALL remain unchanged by the approach.

#### Scenario: Suggestion-only turn
- **WHEN** a pure suggestion question in project or selected scope has no evidence
- **THEN** the fixed suggestion answer is returned without a model call
- **AND** the requested approach is still recorded

#### Scenario: Project-scope question without evidence
- **WHEN** a composite question in project scope finds no evidence
- **THEN** the fixed no-evidence answer is returned with its suggestion block
- **AND** no model answer is generated even though the question is composite

#### Scenario: General-scope suggestion question
- **WHEN** a message in general scope only asks what to do next
- **THEN** it is not `suggestion_only` and the model answer follows the requested approach
- **AND** the server-owned suggestion block is unchanged

#### Scenario: Suggestion question with usable evidence
- **WHEN** a pure or composite suggestion question finds usable evidence
- **THEN** the model answer follows the requested approach
- **AND** the server-owned suggestion block is unchanged

#### Scenario: Retry meeting a fixed branch
- **WHEN** a failed `guided` turn is retried and now meets a fixed-text branch
- **THEN** the retry returns that fixed text and keeps `guided`

#### Scenario: Retry meeting a model branch
- **WHEN** a failed `hint` turn is retried and now has usable evidence
- **THEN** the retry uses `hint` for the model answer

### Requirement: Stop and failure semantics are unchanged

Interrupting a run SHALL preserve the existing behavior: partial text is kept, the assistant message is marked interrupted and it is not retryable. A failed run SHALL remain retryable with the recorded request and no duplicated user message.

#### Scenario: Interrupted turn
- **WHEN** the learner stops a `hint` run and sends a new message
- **THEN** the interrupted answer keeps its partial text and the new message uses its own approach

#### Scenario: Failed turn
- **WHEN** a `guided` run fails
- **THEN** the user turn remains and a retry uses `guided`

### Requirement: Both mentor composers offer the teaching approach

The mentor workspace composer and the reading mentor panel SHALL each offer `auto`, `direct`, `hint` and `guided`, defaulting to `auto` and affecting only subsequently sent messages. The control SHALL keep the learner's choice while the page stays open and its copy SHALL state that it affects subsequently sent messages. Both controls SHALL be keyboard operable and SHALL NOT cause horizontal page overflow at 390 px.

#### Scenario: Workspace selection
- **WHEN** the learner chooses `guided` in the workspace composer and sends
- **THEN** the request carries `guided`
- **AND** the control keeps `guided` until the learner changes it

#### Scenario: First message of a new session
- **WHEN** the learner sends with `hint` and changes the control before the session finishes being created
- **THEN** the first message still carries `hint`
- **AND** if that send fails and the draft returns, the next attempt uses the composer's current selection and no unconfirmed request is presented as applied

#### Scenario: Existing conversation
- **WHEN** the learner sends in an existing conversation and changes the control immediately after
- **THEN** that message carries the value selected when send was activated

#### Scenario: Reading panel selection
- **WHEN** the learner chooses `hint` in the reading panel and sends with a focused paragraph
- **THEN** the request carries `hint` and keeps selected scope with that paragraph

#### Scenario: Re-enter the workspace
- **WHEN** the learner reloads or reopens the workspace after choosing `hint`
- **THEN** the control shows `auto`

#### Scenario: Narrow viewport
- **WHEN** either composer is used at a 390 px viewport
- **THEN** the teaching control remains operable without horizontal page overflow

### Requirement: History labels the user request

The interface SHALL show the recorded approach on a user message after refresh and in history. The label SHALL describe the user's request, such as “请求：先给提示”, and SHALL NOT claim the answer followed it. The label SHALL appear for `hint` and `guided`, including deterministic answers, SHALL NOT appear for `auto` or legacy messages, and SHALL NOT appear on assistant messages.

#### Scenario: Refresh a hint turn
- **WHEN** a conversation containing a `hint` turn is refreshed
- **THEN** that user message shows a request label for `hint`

#### Scenario: Deterministic answer
- **WHEN** a `guided` turn receives a deterministic no-evidence answer
- **THEN** the user message still shows the request label
- **AND** the assistant message does not claim the answer followed it

#### Scenario: Automatic or legacy conversation
- **WHEN** a conversation contains `auto` turns or predates this change
- **THEN** no approach label is shown for those user messages

### Requirement: Understanding check reuses the workspace exercise entry

The workspace exercise entry SHALL remain the way to check understanding from selected materials. Without selected resources it SHALL explain why and SHALL NOT generate a draft. With resources selected, generation, preview and confirmation SHALL keep their current behavior. Confirmed exercises SHALL remain unlinked to knowledge nodes and SHALL NOT create mastery evidence by themselves.

#### Scenario: No selected materials
- **WHEN** the learner views the workspace exercise entry without selected resources
- **THEN** the interface explains why the action is unavailable and how to enable it
- **AND** no draft is generated

#### Scenario: With selected materials
- **WHEN** the learner generates and confirms an exercise with selected resources
- **THEN** the existing two-question draft and assessment behavior applies

#### Scenario: No mastery inference
- **WHEN** an exercise is confirmed from the mentor
- **THEN** it creates an independent assessment without knowledge-node links
- **AND** no mastery claim is produced from the conversation or exercise alone
