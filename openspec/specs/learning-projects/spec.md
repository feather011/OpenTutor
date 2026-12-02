# learning-projects Specification

## Purpose
Defines LearningProject as the organising centre of OpenTutor: how projects are listed and created,
how a project's detail page is laid out, and how the learner moves between a project's resources,
knowledge structure, tasks and assessments without leaving the project.

## Requirements

### Requirement: Project list with filtering and search

The project list SHALL show every learning project as a card carrying its name, goal, progress and
last activity, and SHALL support filtering by status and searching by name.

#### Scenario: Cards carry the facts needed to choose
- **WHEN** the project list is shown
- **THEN** each card shows the project name, objective, progress and last activity

#### Scenario: Filter and search narrow the list
- **WHEN** the user selects the active status and types part of a project name
- **THEN** only matching active projects remain and the empty state appears when nothing matches

### Requirement: Creation entry

The project list SHALL offer a creation entry that opens a form requiring at least a project name,
and a created project SHALL appear in both the list and the workbench overview.

#### Scenario: Creating a project
- **WHEN** the user submits the creation form with a valid name
- **THEN** the dialog closes and the new project appears in the list

#### Scenario: Name is required
- **WHEN** the user submits the form with an empty name
- **THEN** the form reports the missing name and no project is created

### Requirement: Project detail with internal navigation

A project detail page SHALL carry the project identity in its header and SHALL provide internal
navigation for 概览、资源、知识结构、任务、评估, with the selected section reflected in the URL.

#### Scenario: Overview is the default section
- **WHEN** the user opens a project without naming a section
- **THEN** the overview section is shown

#### Scenario: Section switch is addressable
- **WHEN** the user switches to the assessment section
- **THEN** the URL names that section and reloading the page restores it

#### Scenario: Every section renders project-scoped content
- **WHEN** any section is opened
- **THEN** all of its records belong to the current project

### Requirement: Project overview states progress and next steps

The project overview SHALL show the project's learning objective, progress supported by recorded
evidence, recent activity, and the next recommended actions.

#### Scenario: Progress is evidence-backed
- **WHEN** the overview displays progress
- **THEN** the figure is accompanied by the recorded evidence it derives from rather than an
  unqualified claim

#### Scenario: Next actions are actionable
- **WHEN** the overview lists next actions
- **THEN** each action leads to the project area where it is performed
