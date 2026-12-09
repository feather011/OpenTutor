# Spec Delta

## MODIFIED Requirements

### Requirement: Composer controls are grouped and discoverable

The composer SHALL show the active answer scope, the teaching approach, selected-resource control
when applicable, current model and message actions in one coherent area. The teaching approach
SHALL offer `auto`, `direct`, `hint` and `guided`, default to `auto`, affect only subsequently
sent messages and keep the learner's choice on the current page until changed. Model choices and
model-settings navigation SHALL appear only after the current-model control is activated. Existing
send, stop, retry and practice actions SHALL retain their behavior.

#### Scenario: Inspect model choices
- **WHEN** the learner opens a mentor conversation
- **THEN** the active model name is visible beside the composer
- **AND** other model choices are not expanded by default

#### Scenario: Open model choices
- **WHEN** the learner activates the model control
- **THEN** available models and a model-settings link are shown

#### Scenario: Choose a teaching approach
- **WHEN** the learner selects `hint` in the composer and sends a message
- **THEN** that message carries `hint`
- **AND** the control keeps `hint` for later messages until the learner changes it
- **AND** reopening the workspace starts at `auto`

#### Scenario: Narrow composer
- **WHEN** the learner uses the workspace at a 390 px viewport
- **THEN** controls wrap or stack without horizontal page overflow
- **AND** the prompt remains usable
