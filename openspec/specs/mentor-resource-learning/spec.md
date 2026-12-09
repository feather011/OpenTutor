# mentor-resource-learning Specification

## Purpose
Lets a learner turn an imported resource into a traceable mentor conversation and a small quiz,
without inventing sources, bypassing ownership, or creating assessments before explicit confirmation.

## Requirements

### Requirement: Resource detail can start a project-bound mentor session

The resource detail page SHALL offer an "ask the mentor" action when the resource belongs to an owned
project. The action SHALL carry the resource and project into the existing mentor session for that
project and SHALL display the selected resource.

#### Scenario: Open from a linked resource
- **WHEN** the learner opens a resource linked to a project and chooses "ask the mentor"
- **THEN** the mentor session is bound to that project and shows the resource as selected

#### Scenario: Resource without a project
- **WHEN** the resource has no project association
- **THEN** the action is unavailable or explains that a project is required

#### Scenario: Foreign resource
- **WHEN** a user supplies another account's resource id
- **THEN** the API behaves as not found and does not reveal the resource

### Requirement: Mentor reads only bounded, authorized resource text

The mentor SHALL receive read-only tools that list/read selected TXT or Markdown resources. The
service SHALL verify ownership and project association, extract deterministic paragraphs, and return
bounded excerpts with stable citation identifiers.

#### Scenario: Read a selected resource
- **WHEN** the mentor requests a selected readable resource
- **THEN** it receives ordered paragraphs with resource id, paragraph id, quote and source name
- **AND** excerpts are bounded

#### Scenario: Cross-project or foreign read
- **WHEN** the tool receives a resource outside the session project or owner
- **THEN** it returns a non-disclosing not-found result and no text

#### Scenario: Unsupported or unreadable content
- **WHEN** the resource is PDF-only, binary or not UTF-8 text
- **THEN** the tool reports a stable unreadable reason and does not fabricate text
- **AND** the original file remains downloadable

### Requirement: Answer citations are verified and expandable

Mentor answers SHALL expose only citations that resolve to a paragraph actually returned by the
resource tools. The UI SHALL expand the exact source paragraph and SHALL distinguish model text from
quoted source text.

#### Scenario: Expand a citation
- **WHEN** the learner opens a citation on an answer
- **THEN** the UI shows the verified resource paragraph and resource identity

#### Scenario: Invented citation
- **WHEN** the model mentions a source that was not returned by a tool
- **THEN** it is not rendered as a verified citation

#### Scenario: Unreadable source
- **WHEN** the selected resource cannot be read
- **THEN** the answer states the reason and offers the original download

### Requirement: Exercise drafts are structured, bounded and validated

The system SHALL generate a draft containing exactly two single-choice questions. Each question SHALL
contain a prompt, 2–8 options, one correct option, an explanation and at least one verified source
reference.

#### Scenario: Valid draft
- **WHEN** generation returns two valid questions with verified citations
- **THEN** the system stores a pending draft and shows a preview

#### Scenario: Invalid draft
- **WHEN** the generated draft has wrong question count, invalid options, no correct answer or
  unverified sources
- **THEN** it is rejected with an actionable reason and no assessment is created

#### Scenario: Generation failure
- **WHEN** the model fails or exceeds bounds
- **THEN** the user sees a retryable failure and the previous data is unchanged

### Requirement: Exercise confirmation is explicit and idempotent

An exercise SHALL become an assessment only when the user confirms the pending draft. Confirmation
SHALL be idempotent per draft and SHALL use the existing assessment creation rules.

#### Scenario: Confirm once
- **WHEN** the user confirms a valid pending draft
- **THEN** one assessment is created in the same project with both questions and source metadata

#### Scenario: Repeat confirmation
- **WHEN** the same draft is confirmed again, including after a retry
- **THEN** the same assessment is returned and no duplicate is created

#### Scenario: Concurrent confirmation
- **WHEN** two confirmations of the same draft arrive concurrently
- **THEN** both return the same assessment and exactly one is created
- **AND** a failed creation leaves the draft pending for retry

#### Scenario: Confirm a foreign or stale draft
- **WHEN** the draft is foreign, already rejected or otherwise unavailable
- **THEN** the request fails without creating or exposing an assessment

### Requirement: Existing assessment flow and result traceability are reused

Confirmed exercises SHALL use the existing assessment answer, grading and result views. Correct
answers SHALL remain hidden until submission, and the result SHALL retain project and source
association.

#### Scenario: Answer and submit
- **WHEN** the learner opens the created assessment, answers and submits
- **THEN** existing server grading runs and the result shows correctness and explanations

#### Scenario: Reload result
- **WHEN** the learner refreshes the result page
- **THEN** answers, result and source references remain available

#### Scenario: Source association
- **WHEN** a question originates from a resource paragraph
- **THEN** its source metadata identifies the resource and paragraph without fabricating a page

### Requirement: Resource learning respects ownership and existing mentor behavior

All resource reads, draft operations and assessment creation SHALL be scoped to the authenticated
user and project. Existing mentor sessions, tools, grading and assessment data SHALL continue to
work unchanged.

#### Scenario: Cross-account access
- **WHEN** any resource, draft or assessment is requested by another account
- **THEN** the response is not found without disclosing existence

#### Scenario: Existing mentor regression
- **WHEN** the new resource tools are added
- **THEN** existing mentor tools, sessions, SSE, retry and credential behavior remain unchanged

### Requirement: The workspace exercise entry explains missing materials

The existing mentor workspace exercise entry SHALL remain the way to check understanding from selected materials. Without selected resources it SHALL stay visible and explain that at least one resource must be selected; no draft or assessment SHALL be created. With resources selected, generation, preview, confirmation and assessment reuse SHALL keep their current behavior.

#### Scenario: No selected resources
- **WHEN** the learner views the workspace exercise entry with no selected resources
- **THEN** the interface explains that materials must be selected first and where to select them
- **AND** no draft is generated

#### Scenario: Resources selected
- **WHEN** the learner generates an exercise after selecting resources
- **THEN** the existing draft, confirmation and assessment flow applies

#### Scenario: Generation failure unchanged
- **WHEN** generation fails with resources selected
- **THEN** the existing retryable failure behavior applies and no assessment is created
