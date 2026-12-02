# learning-overview Specification

## Purpose
Defines the daily entry point of OpenTutor — the workbench — plus the two cross-project views that
support it: the study plan and the task list. These pages answer "what should I do now, and how am
I progressing" rather than presenting a wall of cards.

## Requirements

### Requirement: Workbench composes actionable regions

The workbench SHALL present five regions — welcome area, learning-project overview, recent activity,
pending tasks and learning progress — and each region SHALL offer an entry into the corresponding
detail page.

#### Scenario: All regions render with content
- **WHEN** the user opens the workbench
- **THEN** the welcome area, project overview, recent activity, pending tasks and progress regions are all present
- **AND** each region's data comes from the shared learning data source

#### Scenario: Region leads to its detail page
- **WHEN** the user activates a region's "view all" entry
- **THEN** the corresponding list page opens

### Requirement: Workbench figures agree with their detail pages

Figures shown on the workbench SHALL be derived from the same records as the pages they summarise,
so a count shown on the workbench matches the list it links to.

#### Scenario: Pending-task count matches the task list
- **WHEN** the workbench shows the number of pending tasks
- **THEN** the task page, filtered to pending, shows the same number of records

#### Scenario: Active-project count matches the project list
- **WHEN** the workbench shows the number of active projects
- **THEN** the project list filtered to active shows the same records

### Requirement: Study plan presents a weekly schedule

The study plan page SHALL present a one-week view in which each day lists its planned items, today is
visually distinguished, and selecting a day reveals that day's items.

#### Scenario: Week is rendered
- **WHEN** the user opens the study plan
- **THEN** seven days are shown with today marked as the current day

#### Scenario: Selecting a day shows its items
- **WHEN** the user selects a different day
- **THEN** the items planned for that day are listed, including their project and expected effort

### Requirement: Task page aggregates tasks across projects

The task page SHALL list learning tasks from all projects, support filtering by status and by
project, and SHALL let the user finish a task.

#### Scenario: Filtering by status and project
- **WHEN** the user selects the pending status and a specific project
- **THEN** only that project's pending tasks are listed

#### Scenario: Completing a task updates the views
- **WHEN** the user marks a task as done
- **THEN** the task leaves the pending filter
- **AND** the pending count on the workbench decreases by one
