# task-management Specification

## Purpose
Defines how a learner creates, organises and progresses learning tasks inside OpenTutor: how a task
is bound to one learning project, how its status moves between not-started, in-progress and done,
how it is edited and removed, and how ownership isolation and project deletion are enforced.

## Requirements

### Requirement: A task belongs to one learning project owned by the caller

The service SHALL require every task to reference exactly one learning project, and SHALL accept that
reference only when the project belongs to the authenticated account. A task SHALL NOT be creatable
without a project, and SHALL NOT be attachable to another account's project.

#### Scenario: A task is created inside an owned project
- **WHEN** an authenticated client creates a task naming a project it owns
- **THEN** the task is created, attributed to that account, and bound to that project

#### Scenario: A task without a project is rejected
- **WHEN** an authenticated client creates a task without naming a project
- **THEN** the request is rejected as invalid input

#### Scenario: Naming another account's project is rejected
- **WHEN** an authenticated client creates a task naming a project owned by another account
- **THEN** the request is rejected as not found
- **AND** no task is created

### Requirement: Tasks are listed and read within the owning account

The service SHALL return only tasks owned by the requesting account, and SHALL support filtering the
list by learning project and by status.

#### Scenario: Listing returns only the caller's tasks
- **WHEN** an authenticated client lists tasks
- **THEN** every returned task belongs to that account

#### Scenario: Filtering by project
- **WHEN** the client lists tasks for one of its projects
- **THEN** only tasks bound to that project are returned

#### Scenario: Filtering by status
- **WHEN** the client supplies a status filter
- **THEN** only tasks in that status are returned

### Requirement: A task can be edited and deleted by its owner

The service SHALL let the owning account update the editable fields of a task and delete it. Deleting
a task SHALL remove it permanently, and a later read SHALL report it as not found.

#### Scenario: Editing a task
- **WHEN** the owner changes a task's title, priority, due date or estimated effort
- **THEN** the response reports the new values and a later read returns the same values

#### Scenario: Deleting a task
- **WHEN** the owner deletes a task
- **THEN** the task no longer appears in listings and a direct read reports it as not found

### Requirement: A task's status moves between not-started, in-progress and done

The service SHALL let the owner move a task between the statuses `todo`, `in-progress` and `done`,
including moving a completed task back to an open status. Marking a task done SHALL record the
completion time; reopening it SHALL clear that completion time.

#### Scenario: Completing a task records the completion time
- **WHEN** the owner marks an open task as done
- **THEN** the task reports the done status
- **AND** it carries a completion time

#### Scenario: Reopening a completed task clears the completion time
- **WHEN** the owner moves a done task back to an open status
- **THEN** the task reports the open status
- **AND** it carries no completion time

### Requirement: Cross-account access is reported as not found

Reading, updating, changing the status of, or deleting another account's task SHALL be reported as
not found, and the response SHALL NOT reveal the task's title.

#### Scenario: Reading another account's task
- **WHEN** an authenticated client requests a task owned by another account
- **THEN** the response status indicates not found
- **AND** the title of that task does not appear in the response

#### Scenario: Updating another account's task
- **WHEN** an authenticated client updates a task owned by another account
- **THEN** the response status indicates not found
- **AND** the stored task is unchanged

### Requirement: Deleting a project removes the tasks bound to it

When a learning project is deleted, the tasks bound to that project SHALL be removed together with
it, so that no task is left pointing at a project that no longer exists.

#### Scenario: The project's tasks disappear with the project
- **WHEN** the owner deletes a project that has tasks
- **THEN** those tasks no longer appear in any task listing
- **AND** a direct read of one of them reports it as not found

#### Scenario: Other projects' tasks are untouched
- **WHEN** a project is deleted
- **THEN** tasks bound to other projects keep their state

### Requirement: Task data is persisted

A task SHALL survive a service restart, because it is stored in the database rather than held in
memory.

#### Scenario: The task survives a restart
- **WHEN** a task is created and the service process restarts
- **THEN** reading that task still returns it
