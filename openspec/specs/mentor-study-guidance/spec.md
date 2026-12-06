# mentor-study-guidance Specification

## Purpose
定义导师如何把项目内已有任务、评估证据、复习记录和真实路径映射整理成只读、可解释的下一步建议，并明确建议不改变任何学习记录。

## Requirements

### Requirement: Suggestions use only the current project's recorded facts

系统 SHALL provide a read-only, project-scoped suggestion capability. It SHALL read tasks, due review items, completed assessment evidence and real task-to-knowledge mappings belonging to the authenticated project. It SHALL NOT use another project's records, model guesses, or records the learner cannot access.

#### Scenario: Suggest from a project with records
- **WHEN** the owner asks for the next step in a project with tasks, reviews or evidence
- **THEN** suggestions reference only that project's records
- **AND** each suggestion identifies the record it refers to

#### Scenario: Another account or project
- **WHEN** a caller attempts to use another account's project records
- **THEN** the capability reports not found or returns no records
- **AND** it does not reveal titles, dates or evidence

#### Scenario: Empty project
- **WHEN** the project has no actionable task, due review or assessment evidence
- **THEN** the capability returns no suggestions with an explicit reason
- **AND** it does not invent a task, date, score or mastery value

### Requirement: Task completion is never treated as mastery

系统 SHALL report task status and learning evidence separately. A completed task SHALL NOT be described as mastered, assessed or evidence-backed. A task may produce an evidence-gap suggestion only when a real path mapping links that task to a knowledge node and that node has no completed assessment.

#### Scenario: Completed task with no assessment
- **WHEN** a task is done but no linked knowledge node has completed assessment evidence
- **THEN** the suggestion describes the task as done and the evidence as missing
- **AND** it does not report a mastery percentage

#### Scenario: Generic task without a node mapping
- **WHEN** a completed task has no real task-to-knowledge mapping
- **THEN** the capability does not attribute the task to a knowledge node
- **AND** it does not infer that the node is assessed or unassessed from the task

#### Scenario: Node with assessment evidence
- **WHEN** a knowledge node has completed assessment evidence
- **THEN** suggestions use the node-level mastery value and evidence count
- **AND** they do not present a task completion as the source of that value

### Requirement: Suggestions are prioritized and explainable

系统 SHALL return suggestions in a deterministic order: overdue review, review due today, overdue task, task due today, completed path task without assessment, then low node mastery. A review SHALL be suggested only when the existing review-cycle rule says it is due; an attempt on or after its planned date completes that cycle.

#### Scenario: Overdue review and overdue task
- **WHEN** a review item and a task are both overdue
- **THEN** the review suggestion is ordered before the task suggestion
- **AND** each reason states its planned/due date

#### Scenario: Review due today
- **WHEN** a review item is planned for today and has no attempt on or after its planned date
- **THEN** it is suggested as due today
- **AND** the reason includes the planned date and latest known result when available

#### Scenario: Review completed this cycle
- **WHEN** an attempt was recorded on or after the review's planned date
- **THEN** that review is not suggested as overdue or due today
- **AND** the next day does not bring it back until a new planned date is set

#### Scenario: Rescheduled review
- **WHEN** a completed review is moved to a future date
- **THEN** it is not suggested before that date
- **AND** it becomes due on the new planned date

#### Scenario: Low assessment evidence
- **WHEN** a node's recorded mastery is below the learning threshold
- **THEN** the suggestion cites the node-level percentage and evidence count
- **AND** it does not describe a single assessment as the whole node's evidence when multiple assessments contribute

#### Scenario: Shared assessment contributes to the aggregate
- **WHEN** any completed assessment contributing to a node's mastery covers more than one knowledge node
- **THEN** the reason labels the value as an “关联评估汇总”
- **AND** it states that the aggregate includes the whole score of a shared assessment
- **AND** it does not present the aggregate as this node's independent score

#### Scenario: Suggestion limit reached
- **WHEN** more actionable candidates exist than the requested limit
- **THEN** the response returns the highest-priority candidates up to the limit
- **AND** it does not reorder by model preference

#### Scenario: Completed reviews before the limit
- **WHEN** the earliest review rows are already completed for their cycle
- **THEN** they are filtered out before choosing the limited suggestions
- **AND** later actionable reviews can still be returned
- **AND** truncated reflects the remaining actionable candidates, not the raw rows

### Requirement: Every suggestion states its recorded evidence

系统 SHALL include a stable code, target identifier/title, and a human-readable reason containing the date, status, score or evidence count that caused the suggestion. The reason SHALL distinguish task completion from assessment evidence and SHALL not present a model preference as the cause.

#### Scenario: Reason from a due date
- **WHEN** a suggestion is caused by a task or review date
- **THEN** the reason includes that date
- **AND** it states whether the record is overdue or due today

#### Scenario: Reason from assessment evidence
- **WHEN** a suggestion is caused by recorded mastery
- **THEN** the reason includes the node-level percentage and evidence count
- **AND** it states when the aggregate includes a shared assessment

### Requirement: Suggestion intent receives server-owned candidates

系统 SHALL recognize next-step study intent in general, project and selected scopes and obtain structured candidates on the server. The final response SHALL include a server-owned suggestions block rendered from those candidates, with stable order and reasons. The mentor model MAY explain the candidates, but it SHALL NOT be the only source of the list and SHALL NOT add, remove or reorder it. A focused paragraph request SHALL keep single-paragraph semantics.

#### Scenario: Any answer scope
- **WHEN** the learner asks “今天该学什么” in general, project or selected scope
- **THEN** the response uses the same project-level candidate rules
- **AND** the suggestions block is present regardless of whether the model mentions it

#### Scenario: Pure suggestion with no evidence
- **WHEN** the request is only a next-step question and retrieval has no evidence
- **THEN** the server still produces the candidates and a deterministic no-record explanation when empty
- **AND** an ordinary materials question with no evidence keeps the existing no-evidence response

#### Scenario: Composite question
- **WHEN** the request contains both a suggestion request and another substantive request
- **THEN** the normal answer path still handles the other request
- **AND** the server-owned suggestions block is attached without replacing that answer

#### Scenario: Composite question with no material evidence
- **WHEN** a composite question asks for an explanation and a next step but the project has no readable evidence
- **THEN** the normal no-evidence path explains that material evidence is insufficient
- **AND** the project-record suggestions block is still attached
- **AND** the response does not claim the explanation was based on project materials

#### Scenario: Empty selected scope
- **WHEN** the learner asks a next-step question with an empty selected-resource set
- **THEN** the server may use project learning records for the suggestions block
- **AND** an ordinary materials question with the same empty selection keeps the existing `mentor_scope_empty` error

#### Scenario: Reading focus
- **WHEN** the request contains a selected paragraph focus
- **THEN** no project-level suggestions block is added
- **AND** the answer keeps the single-paragraph focus semantics

#### Scenario: Proof-style wording
- **WHEN** the learner asks for the next step of a proof or derivation
- **THEN** it is not treated as a project study suggestion
- **AND** no suggestions block is added

#### Scenario: No candidates or source failure
- **WHEN** the suggestion source returns no candidates or fails
- **THEN** the suggestions block states that no actionable record is available or that suggestions failed
- **AND** no candidate is invented by the model or the renderer

### Requirement: Suggestion blocks are persisted and delivered exactly once per message

系统 SHALL persist a suggestion block on the assistant message that owns it and SHALL deliver the same block over SSE and later reads. The block SHALL be computed before the message starts streaming, saved with the assistant row, and emitted before completion; refreshing SHALL NOT recompute or change it. A message without suggestion intent SHALL have no block. Retry SHALL create a new assistant message and a newly computed block.

#### Scenario: Streaming and refresh
- **WHEN** a suggestion response streams and the page is later refreshed
- **THEN** SSE and the persisted message expose the same items and reasons
- **AND** refreshing does not call the suggestion source again

#### Scenario: Stop during streaming
- **WHEN** the learner stops generation after the suggestion block was created
- **THEN** the block remains available on the message
- **AND** partial model text does not alter or remove it

#### Scenario: Retry
- **WHEN** a failed suggestion response is retried
- **THEN** a new assistant message is created
- **AND** its block is recomputed for the retry time and is independent of the failed message

#### Scenario: Suggestion source fails
- **WHEN** candidate generation fails
- **THEN** the block records a stable failure state with no items
- **AND** the message still follows the pure/composite response rules

### Requirement: Date-sensitive suggestions use the learner's timezone

系统 SHALL accept an optional IANA timezone and SHALL derive the learner's local date on the server from the request time. Both missing timezone and an invalid timezone SHALL have explicit behavior: missing falls back to the server date with a server-date basis; invalid is rejected as invalid input. The local date SHALL NOT be used as an authorization signal.

#### Scenario: Valid timezone is supplied
- **WHEN** the request carries a valid IANA timezone
- **THEN** review completion and due/overdue suggestions use that timezone's current local date
- **AND** attempt timestamps are converted to that timezone before comparing with the planned date

#### Scenario: Timezone is absent
- **WHEN** the request has no timezone
- **THEN** the capability falls back to the server date
- **AND** the response exposes a server-date basis

#### Scenario: Invalid timezone
- **WHEN** the request carries an unknown or malformed timezone
- **THEN** the request is rejected as invalid input
- **AND** no mixed client/server date calculation is performed

#### Scenario: Midnight boundary
- **WHEN** the request arrives across local midnight
- **THEN** the server derives the local date from its receive time in the supplied timezone
- **AND** no client-supplied date can disagree with it

#### Scenario: Retry across midnight
- **WHEN** a failed turn is retried on a later local day
- **THEN** the retry uses the retry request's timezone and the server receive time
- **AND** a review that became due after the original turn is suggested accordingly

#### Scenario: Retry without a timezone
- **WHEN** an older client retries without a timezone
- **THEN** the retry uses the server date and marks the server basis
- **AND** it does not reuse a date from the original attempt

### Requirement: Suggestions are requested in the mentor conversation

The system SHALL expose next-step suggestions only when the learner asks for them in a mentor conversation. It SHALL NOT show proactive path-page recommendations, background pushes or automatic notifications. Without a user request, no suggestion SHALL be generated or displayed.

#### Scenario: Learner asks in conversation
- **WHEN** the learner asks for a next step in a mentor session
- **THEN** the mentor may return candidate suggestions from this capability
- **AND** the response identifies them as suggestions, not completed actions

#### Scenario: No request or no suggestion intent
- **WHEN** the learner is browsing a path page or asking an ordinary materials question
- **THEN** no proactive suggestion is generated
- **AND** the existing page and answer behavior is unchanged

### Requirement: Suggestions never mutate learning records

系统 SHALL NOT create, complete, reschedule, delete or update tasks, plan entries, assessments, review items or mastery state while producing suggestions. The mentor SHALL present results as candidates and SHALL NOT claim that a suggestion has been applied.

#### Scenario: Producing suggestions
- **WHEN** the mentor requests suggestions
- **THEN** all affected task, plan, assessment and review records remain unchanged
- **AND** no activity or mastery row is written

#### Scenario: Mentor response
- **WHEN** the mentor explains a suggestion
- **THEN** it uses the server-provided reasons and identifiers
- **AND** it asks the learner to act rather than saying the action was performed

#### Scenario: Model text conflicts with the block
- **WHEN** prompt-constrained model text adds, reorders or contradicts candidate details
- **THEN** the persisted/rendered suggestion block remains authoritative
- **AND** the model text does not modify the block
- **AND** regression coverage records this as a prompt-constraint limitation, not a guarantee that model prose can never conflict

### Requirement: Missing or unavailable records degrade safely

系统 SHALL handle deleted or unavailable tasks, review items, nodes and assessments without failing the whole response. An unavailable record SHALL be omitted or marked unavailable; the capability SHALL not substitute a zero, a fabricated date or another record.

#### Scenario: Review item without a knowledge node
- **WHEN** a valid review item has no knowledge-node link
- **THEN** it remains eligible for review suggestions
- **AND** it is not treated as deleted or unassessed

#### Scenario: Deleted review item
- **WHEN** a review row points to a question that no longer exists
- **THEN** that item is omitted
- **AND** remaining suggestions are still returned

#### Scenario: Deleted knowledge node
- **WHEN** a path mapping points to a node that no longer exists
- **THEN** the evidence-gap or mastery suggestion is not produced for it
- **AND** no mastery is inferred

#### Scenario: Assessment evidence unavailable
- **WHEN** no completed assessment covers a node
- **THEN** the node is reported as unassessed only if a real mapping or node record exists
- **AND** it is not reported as 0%
