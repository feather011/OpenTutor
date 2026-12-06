# review-queue Specification

## Purpose
Defines the review queue the learner uses after practice: what is due now versus scheduled later, when a review counts as completed for the day, and how a scheduled date is added, displayed and rescheduled.

## Requirements

### Requirement: Review is the default question-bank view

The 复习 destination SHALL open a review view by default and SHALL offer a separate 管理题库 entry for CSV import, knowledge-node linking and filtering. Existing management links SHALL continue to work.

#### Scenario: Default view
- **WHEN** the learner opens `/question-bank`
- **THEN** the review view is shown

#### Scenario: Management entry
- **WHEN** the learner chooses 管理题库
- **THEN** the existing import, node-linking and filter controls are available

### Requirement: Now and later are separated

The review view SHALL separate items planned on or before the learner's local today (“现在可做”) from items planned after today (“之后安排”). Both sections SHALL show the planned date and a practice entry.

#### Scenario: Due and future items
- **WHEN** one item is planned today and another tomorrow
- **THEN** the first appears under 现在可做 and the second under 之后安排

#### Scenario: Empty sections
- **WHEN** no item is due or none is scheduled later
- **THEN** that section shows an explicit empty message rather than a fabricated count

### Requirement: One attempt on or after the planned date completes that cycle

An attempt dated on or after an item's planned date SHALL complete that review cycle: the item leaves 现在可做 on the home page and review view for that date, while its attempt history remains and further practice stays available. An attempt before the planned date SHALL NOT complete the cycle. Rescheduling to a future date SHALL start a new cycle that becomes due on that date.

#### Scenario: Submit the due review
- **WHEN** the learner submits an attempt for an item planned today
- **THEN** the item is marked completed for that cycle and is no longer listed as currently due

#### Scenario: Complete after the planned date
- **WHEN** an item was planned for yesterday and the learner submits an attempt today
- **THEN** the cycle is complete and the item is no longer currently due

#### Scenario: Attempt before the planned date
- **WHEN** the only attempt happened before the planned date
- **THEN** the item becomes due when the planned date arrives

#### Scenario: Reschedule to the future
- **WHEN** the learner moves a completed item to a future date
- **THEN** it appears under 之后安排 and becomes due on that date

#### Scenario: Practice again
- **WHEN** the learner reopens a completed item's practice page
- **THEN** the item remains answerable and the new attempt is recorded

### Requirement: Scheduling uses the returned calendar date

Adding or rescheduling a review SHALL send an explicit local date, and the interface SHALL display the date returned by the server. Re-adding the same item SHALL return the existing review without moving its date.

#### Scenario: Add with default date
- **WHEN** the learner joins review on 2026-12-01 without changing the date
- **THEN** the request sends `2026-12-01` and the returned date is displayed as `2026-12-01`

#### Scenario: Repeat add
- **WHEN** the learner adds an already-scheduled item again after rescheduling it
- **THEN** the existing date is returned and displayed unchanged

### Requirement: Home and review share one schedule state

The home page and review view SHALL derive due and completed state from the same review schedule and attempt records, including after a page refresh or reopening the browser.

#### Scenario: Refresh after scheduling
- **WHEN** the learner schedules a review from a result page and reloads the home page
- **THEN** the item appears according to its scheduled date without re-adding it

#### Scenario: Cross-account isolation
- **WHEN** another account opens the review view
- **THEN** no review item, prompt or date belonging to the first account is shown
