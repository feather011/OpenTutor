# activity-feed Specification

## Purpose
Defines how successful learning operations produce persistent activity records, how those records
are queried per account and per project, and how they remain readable after the underlying business
object (including a learning project) is deleted.

## Requirements

### Requirement: Successful business operations produce activity records

The service SHALL record a learning activity when a learning project, resource, task, knowledge
chapter, knowledge node or assessment is successfully created, meaningfully changed or deleted, as
part of the same transaction as that change. The record SHALL identify what happened, which learning
project it belongs to, and when it happened.

#### Scenario: Creating a learning project
- **WHEN** an authenticated client creates a learning project
- **THEN** an activity is stored for that account naming the created project
- **AND** the activity belongs to that project

#### Scenario: Completing a task
- **WHEN** the owner marks a task as done
- **THEN** an activity is stored describing the completed task

#### Scenario: Submitting an assessment
- **WHEN** the owner submits answers to an assessment
- **THEN** an activity is stored describing the completed assessment
- **AND** it records the achieved score

#### Scenario: Deleting a resource
- **WHEN** the owner deletes a resource
- **THEN** an activity is stored describing the deleted resource

### Requirement: Failed or read-only requests produce no activity

A request that fails validation, targets a missing or foreign object, or only reads data SHALL NOT
produce an activity record.

#### Scenario: A rejected task update
- **WHEN** the owner submits an invalid task update that is rejected
- **THEN** no activity is recorded for that request

#### Scenario: A repeated submission of a completed assessment
- **WHEN** the owner submits answers to an assessment that is already completed
- **THEN** the request is rejected as a conflict
- **AND** no additional activity is recorded

#### Scenario: Reading data
- **WHEN** the owner lists or reads their learning data
- **THEN** no activity is recorded

### Requirement: Unchanged updates do not add noise

An update that provides no effective change to the object SHALL NOT produce an activity.

#### Scenario: Re-saving identical values
- **WHEN** the owner updates a task with exactly the values it already has
- **THEN** the request succeeds
- **AND** no activity is recorded for it

### Requirement: Activities are listed in reverse chronological order

The service SHALL return activities for the requesting account sorted by occurrence time descending,
and SHALL support filtering by learning project and limiting the number of results.

#### Scenario: Listing the account's activities
- **WHEN** an authenticated client lists activities
- **THEN** every returned activity belongs to that account
- **AND** activities are ordered from most recent to oldest

#### Scenario: Filtering by project
- **WHEN** the client lists activities for one of its projects
- **THEN** only activities belonging to that project are returned

#### Scenario: Limiting the result
- **WHEN** the client requests a limit
- **THEN** at most that many activities are returned
- **AND** a limit outside the accepted range is rejected as invalid input

### Requirement: Cross-account access is reported as not found

Activities SHALL be scoped to the authenticated account. Reading or deleting another account's
activity SHALL be reported as not found.

#### Scenario: Another account's activities
- **WHEN** an authenticated client lists activities
- **THEN** activities of other accounts are not included

#### Scenario: Deleting another account's activity
- **WHEN** the client deletes an activity owned by another account
- **THEN** the request is reported as not found
- **AND** the activity remains

### Requirement: Activity history survives deletion of the business object

Deleting a learning project SHALL NOT delete the activities that belong to it. Such activities SHALL
remain readable for the owning account and SHALL carry the project name captured when they occurred,
so the history stays understandable without the deleted project.

#### Scenario: Deleting a project keeps its history
- **WHEN** the owner deletes a learning project
- **THEN** the activities recorded for that project still exist for that account
- **AND** each still reports the project name captured when it was recorded
- **AND** deleting the project itself is recorded as an activity

#### Scenario: Deleting a covered object keeps earlier activities
- **WHEN** the owner deletes a resource, task, chapter, node or assessment
- **THEN** activities recorded earlier for it remain readable

### Requirement: An owner can remove their own activity record

The service SHALL let the owning account delete a single activity record, so that test data and
mistaken records can be removed without deleting business objects.

#### Scenario: Deleting an owned activity
- **WHEN** the owner deletes one of their activities
- **THEN** it no longer appears in listings
- **AND** a later delete of it reports not found

### Requirement: Activity data is persisted

Activities SHALL survive a service restart, because they are stored in the database rather than
held in memory.

#### Scenario: The activity survives a restart
- **WHEN** an activity is recorded and the service process restarts
- **THEN** listing activities still returns it
