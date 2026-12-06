# personal-practice Specification

## Purpose
Defines a short personal practice loop started from the current reading resource: two questions generated from that resource only, a one-step start, idempotent retries, answers hidden until submission, and re-practice or review actions after a wrong answer.

## Requirements

### Requirement: Quick practice is scoped to the current resource

A quick-practice request SHALL identify one resource and its project. The server SHALL verify that the authenticated learner owns the project, that the resource is linked to it and readable, and SHALL generate questions from that resource only. It SHALL NOT read other resources selected in a mentor session.

#### Scenario: Current resource only
- **WHEN** the mentor session also has resources B and C selected but the learner starts practice from A
- **THEN** every generated question cites A only

#### Scenario: Foreign or unlinked resource
- **WHEN** the caller supplies another account's resource, or a resource not linked to the project
- **THEN** the request is not found and no question content is returned

#### Scenario: Unsupported format
- **WHEN** the learner starts quick practice from a scanned PDF or unsupported file
- **THEN** the request is rejected with a clear unreadable or unsupported reason and no assessment is created

### Requirement: One action yields an answerable practice

A successful quick-practice request SHALL create exactly two single-choice questions and SHALL return an identifier and ready status for the answer page. The learner SHALL NOT have to confirm a draft, review answers, or start a second request.

#### Scenario: Successful start
- **WHEN** the learner activates 练两题 on a supported resource
- **THEN** one request returns a ready assessment identifier and the answer page opens

#### Scenario: Generating state
- **WHEN** generation is still running
- **THEN** the interface shows a generating state and suppresses duplicate starts

### Requirement: Answers stay hidden before submission

Before the learner submits, both the interface and default quick-practice/assessment responses SHALL expose prompts and options only. Correct option indexes and explanations SHALL be withheld until submission.

#### Scenario: Pre-submit payload
- **WHEN** the answer page loads an unsubmitted quick practice
- **THEN** the response and rendering contain no correct index or explanation

#### Scenario: After submission
- **WHEN** the learner submits the two answers
- **THEN** each result shows correctness, explanation and source

### Requirement: Quick practice creation is idempotent per resource and project

Quick practice SHALL carry a client request identifier. Repeated or concurrent requests with the same identifier, resource and project SHALL produce one draft and one assessment. Reusing the identifier with a different resource or project SHALL be rejected as a conflict without creating or returning an assessment.

#### Scenario: Double activation
- **WHEN** the learner activates 练两题 twice before the first response returns
- **THEN** exactly one assessment exists and both responses identify it

#### Scenario: Request id bound to its source
- **WHEN** a request reuses the identifier from A's practice but names resource B or another project
- **THEN** the request is rejected with a conflict and no B assessment is returned

#### Scenario: Retry after failure
- **WHEN** generation fails and the learner retries with the same request identifier for the same resource and project
- **THEN** a later success creates only one assessment

#### Scenario: Different request
- **WHEN** the learner starts a new practice after a previous one completed
- **THEN** a new request identifier creates a new assessment

### Requirement: Quick practice replay re-checks the source and result

Before returning an existing quick-practice result, the service SHALL re-check that the resource is still linked to the project and that the assessment still exists. A valid replay SHALL return the same assessment.

#### Scenario: Valid replay
- **WHEN** the resource is still linked and the assessment still exists
- **THEN** the replay returns the same assessment identifier

#### Scenario: Source moved after creation
- **WHEN** the resource is detached from the project and the original request is replayed
- **THEN** the replay is not found and does not return the old assessment

#### Scenario: Assessment deleted after creation
- **WHEN** the assessment created by the request has been deleted and the request is replayed
- **THEN** the replay returns a conflict identifying the missing assessment

### Requirement: Quick-practice drafts stay internal

A quick-practice draft SHALL NOT be exposed by the mentor draft preview or confirmation endpoints. Only the quick-practice start may create or confirm it, and its response SHALL contain the assessment identifier and ready status, never questions, correct indexes or explanations.

#### Scenario: Draft preview is not available
- **WHEN** a caller requests a quick-practice draft through the mentor draft detail endpoint
- **THEN** the response is not found and reveals no question content

#### Scenario: Mentor confirmation is not available
- **WHEN** a caller tries to confirm a quick-practice draft through the mentor confirmation endpoint
- **THEN** the request is rejected without creating an assessment

#### Scenario: Start response shape
- **WHEN** quick practice starts successfully
- **THEN** the response contains only the assessment identifier and ready status

### Requirement: Wrong answers offer re-practice and review

After an incorrect answer, the result page SHALL offer 再练一次 and 加入复习. Re-practice SHALL use the existing question-bank item and attempt history. Joining review SHALL collect the wrong question idempotently, schedule it with an explicit local date, and show the resulting date and an entry to the review queue.

#### Scenario: Re-practice
- **WHEN** the learner chooses 再练一次 on a wrong answer
- **THEN** the existing bank item's practice page opens and prior attempts remain recorded

#### Scenario: Join review
- **WHEN** the learner chooses 加入复习 with the default local date
- **THEN** the wrong question is collected once, one review item is scheduled for that date, and the date and review entry are displayed

#### Scenario: Schedule fails after collection
- **WHEN** collection succeeds but scheduling the review fails
- **THEN** the collected state is preserved, the failure is explained, and scheduling can be retried without collecting again

#### Scenario: Correct answer
- **WHEN** the question was answered correctly
- **THEN** no wrong-answer re-practice or review action is offered
