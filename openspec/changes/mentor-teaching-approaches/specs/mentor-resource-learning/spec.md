# Spec Delta

## ADDED Requirements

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
