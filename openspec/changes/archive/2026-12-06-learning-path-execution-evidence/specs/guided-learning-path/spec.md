# Spec Delta

## ADDED Requirements

### Requirement: An applied path exposes a step execution view

系统 SHALL provide a read-only execution view for an applied path draft. It SHALL list the applied steps in their confirmed order, with the goal, applied version/time, each step's current knowledge node, task and optional plan entry, and its resource entries. The view SHALL be derived from the applied record mapping and current project records, not from re-running generation.

#### Scenario: Open an applied path
- **WHEN** the project owner opens the execution view of an applied draft
- **THEN** the steps appear in the confirmed order with their task status, current plan date when present, and resource entries
- **AND** the response identifies the applied draft version and time
- **AND** drafts that are not applied do not expose this view

#### Scenario: The plan date was rescheduled
- **WHEN** the plan entry created by the path was moved to another date
- **THEN** the step reports the original applied date and the current plan date separately
- **AND** any due or overdue statement uses only the current plan date

#### Scenario: The plan entry was removed
- **WHEN** the plan entry created by the path no longer exists
- **THEN** the step reports the plan entry as removed and keeps the original applied date as historical information
- **AND** no due or overdue statement is produced from the original date

#### Scenario: Another account requests the execution view
- **WHEN** a caller requests the execution view of another account's draft
- **THEN** the system reports not found and returns no step, task, resource or evidence content

#### Scenario: The project or applied mapping no longer exists
- **WHEN** the project was deleted or the applied draft cannot be resolved
- **THEN** the execution view reports not found
- **AND** no records from another project are returned

### Requirement: Task completion is not learning evidence

系统 SHALL report task status and learning evidence as separate facts. A completed task SHALL NOT imply mastery, assessment evidence or a numeric progress percentage. When a step's knowledge node has no completed assessment, the evidence state SHALL be “未评估” and SHALL NOT show a numeric mastery value.

#### Scenario: Task completed without assessment
- **WHEN** a step's task is done but no completed assessment covers its node
- **THEN** the view shows the task as done
- **AND** the evidence state shows “未评估” with no percentage or mastery level

#### Scenario: Task reopened
- **WHEN** the task is changed from done back to another status
- **THEN** the view shows the current status
- **AND** any existing assessment evidence remains visible and unchanged

#### Scenario: Task deleted
- **WHEN** the task created by the path no longer exists
- **THEN** the step shows that its task is unavailable
- **AND** the view does not infer completion or evidence from the missing task

#### Scenario: Knowledge node deleted
- **WHEN** the step's knowledge node no longer exists
- **THEN** the evidence state reports “知识点已删除，证据不可用”
- **AND** it is not reported as “未评估”
- **AND** no “completed but not assessed” suggestion is produced for that step

### Requirement: Evidence is attributed to knowledge nodes and states its basis

系统 SHALL derive assessment evidence from completed assessments that cover the step's knowledge node. A numeric mastery value SHALL describe the node, not the step. When one assessment covers several path steps, the view SHALL mark it as shared rather than presenting its whole score as one step's result. Practice attempts from the question bank SHALL be shown as practice records and SHALL NOT be counted as mastery evidence.

#### Scenario: A completed assessment covers the step's node
- **WHEN** at least one completed assessment covers the step's node
- **THEN** the view shows the node-level mastery value and the contributing assessments with their scores and completion times
- **AND** it states that the value is derived from recorded assessment answers

#### Scenario: One assessment covers several knowledge nodes
- **WHEN** a completed assessment covers the step's node and at least one other knowledge node, whether or not that other node belongs to the same path
- **THEN** the assessment is marked as shared
- **AND** any aggregate including it is labelled “关联评估汇总”, not “本知识点掌握”
- **AND** the view states that the aggregate includes the whole score of the shared assessment
- **AND** its overall score is not presented as an independent score for this step

#### Scenario: A shared assessment covers a node outside the path
- **WHEN** a completed assessment covers the step's node and a knowledge node outside this path
- **THEN** it is still marked as shared
- **AND** the aggregate is not presented as a step-specific mastery value

#### Scenario: Practice attempts exist without assessment evidence
- **WHEN** question-bank items linked to the step's node have recorded attempts but no completed assessment covers the node
- **THEN** the view lists the practice record count, each linked question, and each latest result
- **AND** the mastery state remains “未评估”
- **AND** the view explicitly states that practice attempts do not count as mastery evidence

### Requirement: Changed or unavailable records are shown without leaking content

系统 SHALL represent each mapped record's current state: available in the project, deleted, or no longer associated with the project. A resource that left the project SHALL NOT provide its text, paragraphs or citations through the execution view. A knowledge node moved within the same project SHALL remain usable and SHALL identify its current chapter.

#### Scenario: A resource left the project
- **WHEN** a resource created or linked by the path is no longer associated with the project
- **THEN** the step lists the resource as unavailable
- **AND** the view returns no original text or paragraph content for it
- **AND** other steps and their evidence remain readable

#### Scenario: A knowledge node was deleted
- **WHEN** the step's knowledge node no longer exists
- **THEN** the step reports the node as unavailable
- **AND** no mastery value is inferred from the missing node

#### Scenario: A knowledge node moved to another chapter
- **WHEN** the step's node still belongs to the same project but its chapter changed
- **THEN** the step remains usable and identifies the current chapter

### Requirement: Step actions preserve the knowledge-node association

系统 SHALL provide step actions that create or link practice while preserving the step's knowledge node. Creating an assessment from a step SHALL preselect that node and the completed assessment SHALL cover it. Practice records SHALL appear only when their question-bank item is linked to the step's node. When an assessment or practice item lacks the link, the view SHALL keep the evidence state unchanged and tell the learner that the record is not associated with this step.

#### Scenario: Create an assessment from a step
- **WHEN** the learner starts an assessment from a step
- **THEN** the assessment form preselects the step's knowledge node
- **AND** after submission the completed assessment covers that node and appears as evidence

#### Scenario: Assessment saved without the node
- **WHEN** a completed assessment in the project does not cover the step's node
- **THEN** it is not counted as evidence for the step
- **AND** the step shows only the generic guidance “只有关联本知识点的评估和练习会显示在这里”
- **AND** the system does not claim that a specific assessment was “for this step”

#### Scenario: Practice item is not linked
- **WHEN** a question-bank item has attempts but is not linked to the step's node
- **THEN** its attempts are not shown as this step's practice record
- **AND** the step shows the same generic guidance and a way to manage node links

### Requirement: Execution reads are consistent under concurrent changes

系统 SHALL read the execution view within one explicit serializable transaction and SHALL issue only reads in it. A concurrent project deletion, resource unlink, task deletion or node deletion SHALL NOT produce a mixture of pre-change and post-change fields in one response.

#### Scenario: Project deleted before the read
- **WHEN** the project or draft no longer exists when the read starts
- **THEN** the view returns not found
- **AND** no partial step data is returned

#### Scenario: Resource unlinked during the read
- **WHEN** a resource is unlinked from the project concurrently with the execution read
- **THEN** the response shows that resource consistently as either available or out of project
- **AND** it never combines an available resource with missing project links or original text

#### Scenario: Task deleted during the read
- **WHEN** a task is deleted concurrently with the execution read
- **THEN** the response shows the task either present or deleted
- **AND** it does not infer completion or evidence from a partially read task

#### Scenario: Two reads in one execution request
- **WHEN** a writer commits a change after the execution read has taken its snapshot
- **THEN** both reads in that request observe the same pre-change state
- **AND** a later execution request observes the committed change



### Requirement: Next-step suggestions are explainable and never mutate learning records

系统 SHALL offer next-step suggestions only as deterministic candidates derived from current task status, plan dates, assessment evidence and source availability. Every suggestion SHALL include the step it refers to and a human-readable reason based on recorded facts. Rendering or refreshing suggestions SHALL NOT create, complete, reschedule or delete tasks, plan entries, assessments or mastery state.

#### Scenario: A planned step is due
- **WHEN** a step's task is not done and its current plan entry date is today or earlier
- **THEN** a suggestion identifies that step with the current plan date as its reason
- **AND** a removed plan entry or the original applied date alone does not produce a due suggestion

#### Scenario: Work is done but not assessed
- **WHEN** a step's task is done and its node exists with no completed assessment
- **THEN** a suggestion identifies the evidence gap and cites the completed task as its reason
- **AND** it does not claim the step is mastered
- **AND** no such suggestion is produced when the knowledge node is deleted

#### Scenario: Evidence suggests review
- **WHEN** a step's node has recorded assessment evidence below the mastery threshold
- **THEN** a suggestion cites the aggregate basis, including any shared assessment, rather than a single assessment's score alone

#### Scenario: Suggestions do not change the plan
- **WHEN** the owner opens or refreshes the execution view
- **THEN** task statuses, plan entries, assessments and mastery values remain unchanged
