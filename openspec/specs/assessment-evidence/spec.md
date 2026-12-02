# assessment-evidence Specification

## Purpose
Defines how a learner creates assessments inside a learning project, answers objective questions,
submits them for deterministic scoring, reviews results, and how the resulting answers become
traceable learning evidence that derives a knowledge node's mastery state.

## Requirements

### Requirement: An assessment belongs to one learning project owned by the caller

The service SHALL require every assessment to reference exactly one learning project and SHALL
accept that reference only when the project belongs to the authenticated account. An assessment
SHALL NOT be creatable without a project, and SHALL NOT be attachable to another account's project.

#### Scenario: Creating a draft assessment inside an owned project
- **WHEN** an authenticated client creates an assessment naming a project it owns
- **THEN** the assessment is created with draft status, attributed to that account

#### Scenario: Creating without a project is rejected
- **WHEN** an authenticated client creates an assessment without naming a project
- **THEN** the request is rejected as invalid input

#### Scenario: Naming another account's project is rejected
- **WHEN** an authenticated client creates an assessment naming a project owned by another account
- **THEN** the request is reported as not found

### Requirement: An assessment covers knowledge nodes of its own project

The service SHALL let the owner attach knowledge nodes to an assessment, and SHALL accept only
nodes whose chapter belongs to the assessment's project.

#### Scenario: Attaching nodes of the same project
- **WHEN** the owner creates an assessment covering nodes of its project
- **THEN** reading the assessment reports exactly those nodes

#### Scenario: Attaching a node of another project is rejected
- **WHEN** the owner attaches a node that belongs to a different project
- **THEN** the request is rejected as invalid input
- **AND** the stored assessment is unchanged

#### Scenario: Attaching another account's node is rejected
- **WHEN** the client attaches a node owned by another account
- **THEN** the request is reported as not found

### Requirement: Assessments contain objective questions only

Every question SHALL be either a single-choice question with two to eight options, or a
true/false question. Each question SHALL declare exactly one correct option and a positive point
value. A question type that cannot be judged objectively SHALL NOT be accepted.

#### Scenario: Creating a single-choice question
- **WHEN** the owner adds a single-choice question with options and a correct index
- **THEN** the question is stored with its options, correct index and points

#### Scenario: A question with an out-of-range correct option is rejected
- **WHEN** the owner supplies a correct index outside the option list
- **THEN** the request is rejected as invalid input

#### Scenario: An unjudgeable question type is rejected
- **WHEN** the owner supplies a question type the service cannot score objectively
- **THEN** the request is rejected and no question is stored

### Requirement: Answering a draft assessment records answers and scores deterministically

The service SHALL let the owner submit answers to a draft assessment, SHALL require exactly one
answer per question with an in-range selection, SHALL record each answer, and SHALL compute the
score as the sum of points of correctly answered questions. The score SHALL be stored and SHALL NOT
be recomputed by later reads.

#### Scenario: Submitting correct and incorrect answers
- **WHEN** the owner submits answers where some are correct and some are not
- **THEN** the assessment becomes completed
- **AND** its score equals the sum of points of the correctly answered questions
- **AND** its maximum score equals the sum of all question points
- **AND** each answer records whether it was correct

#### Scenario: A submission missing a question is rejected
- **WHEN** the owner submits answers that do not cover every question exactly once
- **THEN** the request is rejected as invalid input
- **AND** the assessment remains a draft with no answers recorded

#### Scenario: Submitting a completed assessment is rejected
- **WHEN** the owner submits answers to an assessment that is already completed
- **THEN** the request is rejected as a conflict

### Requirement: The answering view does not reveal correct answers

Reading a draft assessment SHALL return its questions, options and points, and SHALL NOT return
which option is correct. Correct answers SHALL be returned only through the result of a completed
assessment.

#### Scenario: Reading a draft assessment
- **WHEN** the owner reads an assessment that is still a draft
- **THEN** the response contains the questions and options
- **AND** it contains no correct-option information

#### Scenario: Reading the result of a completed assessment
- **WHEN** the owner reads the result of a completed assessment
- **THEN** the response reports each question's correct option, the owner's selected option and
  whether it was correct

#### Scenario: Reading the result of a draft assessment is rejected
- **WHEN** the owner requests the result of an assessment that is not completed
- **THEN** the request is rejected as a conflict

### Requirement: Results form traceable learning evidence

A completed assessment covering a knowledge node SHALL produce a learning evidence entry for that
node, carrying the assessment it came from, the score, the time it was completed and a recorded
basis. Evidence SHALL NOT be attributed to the model or to a generated summary.

#### Scenario: Evidence for a covered node
- **WHEN** an assessment covering a node is completed
- **THEN** reading that node reports an evidence entry naming the assessment and its score
- **AND** the entry's basis is recorded
- **AND** the entry carries the completion time

#### Scenario: No fabricated evidence before completion
- **WHEN** an assessment covering a node is still a draft
- **THEN** reading that node reports no evidence from it

### Requirement: Mastery is derived from completed assessment evidence

The service SHALL report a knowledge node's mastery only when at least one completed assessment
covers it. Mastery percentage SHALL be the rounded ratio of total awarded points to total possible
points across those assessments. Mastery level SHALL be `learning` below 60 percent, `familiar`
from 60 to below 85 percent, and `mastered` at 85 percent or above. A node without such evidence
SHALL report no mastery.

#### Scenario: A node without evidence
- **WHEN** the owner reads a node that no completed assessment covers
- **THEN** the response reports no mastery for that node

#### Scenario: A node covered by one completed assessment
- **WHEN** the owner reads a node covered by one completed assessment
- **THEN** the reported percentage equals awarded points divided by possible points
- **AND** the reported level follows the documented thresholds
- **AND** the reported evidence lists that assessment

#### Scenario: A node covered by several completed assessments
- **WHEN** the owner reads a node covered by several completed assessments
- **THEN** the percentage aggregates all of them, not only the latest one
- **AND** every assessment appears in the evidence list

#### Scenario: Mastery is never generated without evidence
- **WHEN** no completed assessment covers a node
- **THEN** no percentage or level is reported for it, even if the node has other relations

### Requirement: Draft assessments can be edited or deleted by their owner

The service SHALL let the owner edit a draft assessment's title, description, kind, covered nodes
and questions, and SHALL let the owner delete any assessment. Deleting an assessment SHALL remove
its questions, answers and node links, and its evidence SHALL disappear from the nodes it covered.

#### Scenario: Editing a draft assessment
- **WHEN** the owner changes a draft assessment's title or questions
- **THEN** a later read returns the new values

#### Scenario: Editing a completed assessment is rejected
- **WHEN** the owner attempts to edit an assessment that is completed
- **THEN** the request is rejected as a conflict

#### Scenario: Deleting an assessment
- **WHEN** the owner deletes an assessment
- **THEN** it no longer appears in listings
- **AND** a direct read reports it as not found
- **AND** the nodes it covered no longer report its evidence

### Requirement: Deleting a node or a project removes the related assessment links

Deleting a knowledge node SHALL remove its links to assessments without deleting the assessments.
Deleting a learning project SHALL remove its assessments together with their questions, answers and
node links.

#### Scenario: Deleting a node keeps the assessment
- **WHEN** the owner deletes a node that an assessment covered
- **THEN** the assessment still exists
- **AND** it no longer reports that node

#### Scenario: Deleting a project removes its assessments
- **WHEN** the owner deletes a project that has assessments
- **THEN** those assessments no longer exist
- **AND** their questions and answers no longer exist

### Requirement: The project reports a queryable assessment relation and evidence count

The project response SHALL report `relationsAvailability.assessmentIds` as `available` and SHALL
list exactly the assessments belonging to that project, ordered by identifier. The project's
progress evidence count SHALL equal the number of completed assessments in that project.

#### Scenario: A project with assessments
- **WHEN** the owner reads a project with a completed assessment
- **THEN** `relationsAvailability.assessmentIds` is `available`
- **AND** `assessmentIds` contains that assessment
- **AND** the progress evidence count includes it

#### Scenario: A project without assessments
- **WHEN** the owner reads a project without assessments
- **THEN** `relationsAvailability.assessmentIds` is `available`
- **AND** `assessmentIds` is empty
- **AND** the progress evidence count is zero

### Requirement: Cross-account access is reported as not found

Reading, editing, deleting, submitting or reading the result of another account's assessment SHALL
be reported as not found, and the response SHALL NOT reveal its title.

#### Scenario: Reading another account's assessment
- **WHEN** an authenticated client requests an assessment owned by another account
- **THEN** the response status indicates not found
- **AND** the title of that assessment does not appear in the response

### Requirement: Assessment data is persisted

Assessments, their questions and answers SHALL survive a service restart, because they are stored
in the database rather than held in memory.

#### Scenario: The assessment survives a restart
- **WHEN** an assessment is created, answered and submitted, and the service process restarts
- **THEN** reading the assessment result still returns the submitted answers and score
