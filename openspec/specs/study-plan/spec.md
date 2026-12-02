# study-plan Specification

## Purpose
Defines how a learner places existing learning tasks onto calendar dates: one implicit plan per
account, one placement per task, moving and removing placements, range queries with an execution
summary, and the consistency rules that keep the plan aligned with task and project deletions.

## Requirements

### Requirement: A task can be scheduled onto exactly one date

The service SHALL let the owner place one of their tasks onto a calendar date, SHALL reject tasks
owned by another account as not found, SHALL reject completed tasks, and SHALL reject scheduling a
task that is already scheduled.

#### Scenario: Scheduling an open task
- **WHEN** the owner schedules one of their open tasks onto a date
- **THEN** the plan reports exactly one entry for that task with that date

#### Scenario: Scheduling another account's task
- **WHEN** the client schedules a task owned by another account
- **THEN** the request is reported as not found
- **AND** no entry is created

#### Scenario: Scheduling an already scheduled task
- **WHEN** the owner schedules a task that already has a plan entry
- **THEN** the request is rejected as a conflict
- **AND** the existing entry is unchanged

#### Scenario: Scheduling a completed task
- **WHEN** the owner schedules a task whose status is done
- **THEN** the request is rejected as invalid input

### Requirement: Placements can be moved and removed

The service SHALL let the owner change the date of a placement without changing the task, and SHALL
let the owner remove a placement. Removing a placement SHALL NOT delete the task.

#### Scenario: Moving a placement
- **WHEN** the owner moves a placement to another date
- **THEN** the entry reports the new date
- **AND** the task is unchanged

#### Scenario: Removing a placement
- **WHEN** the owner removes a placement
- **THEN** the entry no longer appears in the plan
- **AND** the task still exists with its status unchanged

### Requirement: The plan is queried by date range with a bounded window

The service SHALL return the owner's placements within a requested date range together with an
execution summary and the owner's unscheduled open tasks. The range SHALL be rejected when it is
inverted or wider than the documented maximum.

#### Scenario: Querying a range
- **WHEN** the owner requests a range
- **THEN** only placements whose date falls inside the range are returned
- **AND** returned placements carry the task's current title, status, priority, due date and
  estimated minutes

#### Scenario: An invalid range is rejected
- **WHEN** the client requests an inverted range or one wider than the maximum
- **THEN** the request is rejected as invalid input

#### Scenario: Unscheduled candidates
- **WHEN** the owner requests a range
- **THEN** the response lists their open tasks that have no placement

### Requirement: The execution summary uses the current-date rule

The summary SHALL count as due only placements dated on or before the requested "as of" date
(today, capped at the range end). The completion rate SHALL be the rounded ratio of completed due
placements to due placements, and SHALL be absent when there are no due placements. Future
placements SHALL be counted separately and SHALL NOT reduce the completion rate.

#### Scenario: No due placements
- **WHEN** the range contains only future placements
- **THEN** the completion rate is absent
- **AND** the future count includes them

#### Scenario: Due placements with some completed
- **WHEN** some due placements belong to completed tasks
- **THEN** the completed count reflects exactly those
- **AND** the completion rate is their rounded percentage of the due count

#### Scenario: Overdue placements
- **WHEN** a placement is dated before the as-of date and its task is not done
- **THEN** it is counted as overdue

#### Scenario: Duration is an estimate
- **WHEN** the summary reports minutes
- **THEN** those minutes are the sum of the tasks' estimated minutes, not measured time

### Requirement: Plan state follows the task

Completion, reopening and edits of a task SHALL be reflected in the plan without changing the
placement itself. The task's due date SHALL NOT be synchronized with the planned date.

#### Scenario: Completing a scheduled task
- **WHEN** the owner completes a scheduled task
- **THEN** the placement reports the task as done
- **AND** the placement remains

#### Scenario: Reopening a scheduled task
- **WHEN** the owner reopens a completed scheduled task
- **THEN** the placement reports the task as open
- **AND** summary counts follow

#### Scenario: Editing task details
- **WHEN** the owner changes a scheduled task's title, priority or estimated minutes
- **THEN** the plan reports the new values

#### Scenario: Due date is independent
- **WHEN** the owner changes a task's due date
- **THEN** the planned date is unchanged

### Requirement: Deleting tasks or projects removes their placements

Deleting a task SHALL remove its placement in the same transaction. Deleting a learning project
SHALL remove its tasks together with their placements.

#### Scenario: Deleting a scheduled task
- **WHEN** the owner deletes a scheduled task
- **THEN** its placement no longer appears in the plan

#### Scenario: Deleting a project with scheduled tasks
- **WHEN** the owner deletes a project whose tasks are scheduled
- **THEN** those tasks and their placements no longer appear

### Requirement: Cross-account access is reported as not found

Placements, moves, removals and candidate tasks SHALL be scoped to the authenticated account.
Another account's placement SHALL be reported as not found.

#### Scenario: Another account's plan
- **WHEN** an authenticated client lists the plan
- **THEN** placements of other accounts are not included

#### Scenario: Moving another account's placement
- **WHEN** the client moves a placement owned by another account
- **THEN** the request is reported as not found

### Requirement: Plan data is persisted

Placements SHALL survive a service restart, because they are stored in the database.

#### Scenario: The placement survives a restart
- **WHEN** a placement is created and the service process restarts
- **THEN** listing the plan still returns it
