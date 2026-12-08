# Spec Delta

## ADDED Requirements

### Requirement: The reading mentor offers the teaching approach

The reading mentor panel SHALL offer the same `auto`, `direct`, `hint` and `guided` approaches as the workspace composer, defaulting to `auto` and affecting only subsequently sent messages. The control SHALL keep the learner's choice while the panel stays open. The two composers SHALL share the control contract, not a merged input area. The control SHALL be keyboard operable and SHALL NOT cause horizontal overflow at 390 px.

#### Scenario: Focused question with a hint
- **WHEN** the learner selects text, chooses `hint` and sends from the reading panel
- **THEN** the request carries `hint`
- **AND** it still uses the selected paragraph and selected scope

#### Scenario: Selection captured at click
- **WHEN** the learner clicks send with `hint` and changes the control while the open resource is being preselected
- **THEN** the request still carries `hint`

#### Scenario: Changing the approach keeps focus
- **WHEN** the learner has a focused paragraph and changes the teaching approach
- **THEN** the focused paragraph, the open resource preselection and selected scope stay unchanged

#### Scenario: Open-resource question with guidance
- **WHEN** the learner asks about the open resource without selecting text and chooses `guided`
- **THEN** the open resource is preselected as before and the request carries `guided`

#### Scenario: Reopen the reading page
- **WHEN** the learner returns to the reading page after choosing `hint`
- **THEN** the control shows `auto`

#### Scenario: Narrow reading panel
- **WHEN** the panel is used at a 390 px viewport
- **THEN** the control remains operable without horizontal overflow
