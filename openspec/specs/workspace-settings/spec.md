# workspace-settings Specification

## Purpose
Defines the settings area: the learner's basic profile details and the appearance options that apply
to the whole workspace. Settings are local to the browser until a backend exists.

## Requirements

### Requirement: Basic personal settings

The settings page SHALL let the learner view and edit a display name, a time zone and a daily study
goal, SHALL validate the values, and SHALL reflect saved changes in the workbench greeting.

#### Scenario: Saving valid settings
- **WHEN** the user saves a valid display name and daily goal
- **THEN** the values are retained for the session
- **AND** the workbench greeting uses the new display name

#### Scenario: Invalid goal is rejected
- **WHEN** the user enters a daily goal that is not a positive number
- **THEN** the form reports the error and does not save

### Requirement: Appearance settings

The settings page SHALL offer light, dark and follow-system themes, SHALL apply the choice to the
whole application immediately, and SHALL retain it after a reload.

#### Scenario: Theme applies immediately
- **WHEN** the user selects the dark theme
- **THEN** the interface switches to the dark palette without a reload

#### Scenario: Theme survives a reload
- **WHEN** the user reloads the application after choosing a theme
- **THEN** the chosen theme is applied before the first paint

#### Scenario: Follow-system responds to the system theme
- **WHEN** the user selects "follow system" and the operating system switches theme
- **THEN** the application follows it
