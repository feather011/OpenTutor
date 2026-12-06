# learning-home Specification

## Purpose
Defines the 今天 page as an action surface: continue the last reading, start a due review, or import the first resource, instead of a statistics dashboard.

## Requirements

### Requirement: The home page offers continue reading

When the account has a recent reading pointer, the home page SHALL show one primary “继续阅读” action naming the resource and its project. Opening a readable resource SHALL create or update the pointer even if the learner has not scrolled. Following the action SHALL open that resource's reading page at the recorded position after re-checking access.

#### Scenario: Recent reading exists
- **WHEN** the learner last read resource R in project P at paragraph p12
- **THEN** the home page names R and P, and opens `/read/R?projectId=P` at the stored position

#### Scenario: Long note resumes scroll position
- **WHEN** the learner left a long resource at a non-zero scroll position
- **THEN** 继续阅读 restores that stored position instead of centering a paragraph as a citation target

#### Scenario: Short note without scrolling
- **WHEN** the learner opens a short readable note and returns home without scrolling
- **THEN** the home page offers that note under 继续阅读

#### Scenario: Access changed
- **WHEN** the recorded resource was deleted, detached from its project, or is unreadable
- **THEN** the pointer is cleared or the learner is sent to the library with an explanation, and no foreign content is shown

#### Scenario: Account switch
- **WHEN** another account signs in on the same browser
- **THEN** only that account's reading pointer is read

### Requirement: The home page offers today's reviews

The home page SHALL list review items planned on or before the learner's local today that have no attempt on or after their planned date, and SHALL offer a direct “开始复练” action for each.

#### Scenario: Due review
- **WHEN** an item is planned for today and has no attempt on or after today
- **THEN** it appears in 今天复习 with a working practice link

#### Scenario: Completed on the planned day
- **WHEN** the learner submitted an attempt on the planned day
- **THEN** it no longer appears as currently due on the home page

#### Scenario: Completed later
- **WHEN** an item was planned for yesterday and the learner submitted an attempt today
- **THEN** it no longer appears as currently due on the home page

#### Scenario: Attempt before the planned date
- **WHEN** the only attempt happened before the item's planned date
- **THEN** the item is still due once that date arrives

#### Scenario: Future review hidden
- **WHEN** an item is planned for tomorrow
- **THEN** the home page does not list it as due today

### Requirement: The home page distinguishes empty, loading and failure states

The home page SHALL show a first-use action (“导入资料”) when no resource exists, an “打开资料库” action when resources exist but no reading pointer does, and explicit loading or retry states when a query fails. A failed query SHALL NOT be rendered as a measured zero.

#### Scenario: First use
- **WHEN** the account has no resources
- **THEN** the primary action is 导入资料

#### Scenario: Resources without reading history
- **WHEN** the account has resources but no reading pointer
- **THEN** the primary action is 打开资料库

#### Scenario: Review query fails
- **WHEN** the review data cannot be loaded
- **THEN** the review section shows a failure with retry and does not claim there are zero reviews
