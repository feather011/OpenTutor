# calendar-dates Specification

## Purpose
Defines how learner-facing dates (today, planned review dates, plan dates) are represented as the learner's local calendar days rather than UTC instants, so late-night actions never land on the previous or next day.

## Requirements

### Requirement: Learner-facing dates are local calendar days

The interface SHALL derive the current date key as `YYYY-MM-DD` from the learner's local clock, and SHALL NOT derive it by slicing a UTC timestamp such as `toISOString()`.

#### Scenario: Late-night local date
- **WHEN** the learner's local clock reads 2026-12-01 00:30 in Asia/Shanghai while UTC is still 2026-11-30
- **THEN** every screen and request uses `2026-12-01` as today

#### Scenario: Date input default
- **WHEN** a date input is opened for a new review item without a stored date
- **THEN** it is prefilled with the learner's current local date key

### Requirement: Calendar date strings are stored without timezone conversion

Review and plan APIs SHALL accept and return date-only values, and the server SHALL persist a supplied date exactly as that calendar date. The server SHALL NOT recompute a supplied date through a UTC timestamp.

#### Scenario: Add review on a local date
- **WHEN** the client adds a review item with `plannedDate` `2026-12-01`
- **THEN** the stored and returned review date is `2026-12-01`

#### Scenario: Reschedule across a month boundary
- **WHEN** the client moves a review item from `2026-11-30` to `2026-12-01`
- **THEN** the returned and subsequently listed date is `2026-12-01`

### Requirement: Due comparisons use calendar date keys

Due and completion comparisons SHALL compare `YYYY-MM-DD` calendar keys. An attempt timestamp SHALL be converted to the learner's local date before it is compared with a planned date.

#### Scenario: Due today
- **WHEN** a review item is planned for the learner's local today and has no attempt on that local date
- **THEN** it is reported as currently due

#### Scenario: Future item
- **WHEN** a review item is planned after the learner's local today
- **THEN** it is not reported as currently due

#### Scenario: Attempt after local midnight
- **WHEN** an attempt is recorded at 2026-12-01 00:10 local time even though its timestamp is 2026-11-30 in UTC
- **THEN** the attempt counts as completed on `2026-12-01`
