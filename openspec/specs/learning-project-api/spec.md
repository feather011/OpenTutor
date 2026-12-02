# learning-project-api Specification

## Purpose
Defines the business contract of the LearningProject entity over HTTP: what a project looks like when it
is created, listed, fetched and updated, how progress and evidence are reported, and how the project's
resource membership is derived rather than stored.

## Requirements

### Requirement: A learning project can be created

The service SHALL allow an identified user to create a learning project by supplying its name, and SHALL
require no other field: goal, description, subject and status SHALL fall back to their defaults. The
service SHALL assign the project an identifier and timestamps. A newly created project SHALL report zero
progress, an estimated basis and a zero evidence count, and its progress summary SHALL describe the
absence of learning evidence rather than depend on when the project was created.

#### Scenario: A project is created and returned
- **WHEN** an identified user submits a valid project creation request
- **THEN** the service stores the project under that user
- **AND** returns the created project with an identifier, its supplied fields, and its timestamps

#### Scenario: A new project reports no evidence
- **WHEN** a project has just been created
- **THEN** its reported progress is zero
- **AND** its reported evidence count is zero
- **AND** its reported progress basis is estimated rather than recorded

#### Scenario: A new project has no resource membership yet
- **WHEN** a project has just been created
- **THEN** its reported resource membership is empty

#### Scenario: Invalid input is rejected
- **WHEN** a project creation request omits the required name or supplies an unsupported status
- **THEN** the service rejects the request and reports invalid input

#### Scenario: Omitted optional fields fall back to their defaults
- **WHEN** a project creation request supplies only the name
- **THEN** the service creates the project
- **AND** the goal, description and subject are empty
- **AND** the status is active

### Requirement: Learning projects can be listed and fetched

The service SHALL let an identified user list their learning projects and fetch a single project by its
identifier, and SHALL restrict both to the projects that belong to that user. The listing SHALL support
narrowing the result to a given project status. A project that does not exist, or that belongs to another
user, SHALL be reported as not found.

#### Scenario: The listing contains only the caller's projects
- **WHEN** a user lists learning projects
- **THEN** every returned project belongs to that user

#### Scenario: The listing can be narrowed by status
- **WHEN** a user lists learning projects narrowed to one status
- **THEN** every returned project has that status

#### Scenario: A project is fetched by identifier
- **WHEN** a user fetches a project that belongs to them
- **THEN** the service returns that project

#### Scenario: An unknown project is reported as not found
- **WHEN** a user fetches a project identifier that does not exist
- **THEN** the service reports that the project does not exist

#### Scenario: Another user's project is reported as not found
- **WHEN** a user fetches a project that belongs to a different user
- **THEN** the service reports that the project does not exist

### Requirement: A learning project can be updated

The service SHALL allow an identified user to update the editable fields of a learning project they own,
and SHALL leave fields that the request does not supply unchanged. An update SHALL refresh the project's
update timestamp to a value strictly later than the project's previous update timestamp. The service
SHALL NOT accept changes to the project's owning user.

#### Scenario: Supplied fields are changed
- **WHEN** a user updates a project they own
- **THEN** the supplied fields take the new values
- **AND** the returned project reflects those values

#### Scenario: Omitted fields are unchanged
- **WHEN** a user updates a project without supplying every field
- **THEN** the fields that were not supplied keep their previous values

#### Scenario: The update timestamp advances
- **WHEN** a user updates a project
- **THEN** the project's update timestamp is later than its creation timestamp
- **AND** later than the project's previous update timestamp

#### Scenario: Another user's project cannot be updated
- **WHEN** a user attempts to update a project that belongs to a different user
- **THEN** the service reports that the project does not exist
- **AND** the project is unchanged

### Requirement: Resource membership is derived, not stored

The resource membership reported for a learning project SHALL be produced by querying the project's
resource relationships, and SHALL NOT be a list maintained as a field on the project itself. Because an
empty membership can mean either "the project truly has no resources" or "resource relationships are not
persisted yet", the reported membership SHALL state which of the two it is, for each kind of relationship
separately.

#### Scenario: A project with no resource relationships reports an empty membership
- **WHEN** a project holds no resource relationships
- **THEN** its reported resource membership is empty

#### Scenario: The membership is not a stored project field
- **WHEN** the stored representation of a learning project is inspected
- **THEN** it carries no list of resource identifiers
- **AND** the reported membership is obtained from a relationship query

#### Scenario: An empty membership states whether relationships are queryable
- **WHEN** resource relationships are not persisted yet
- **THEN** the reported resource membership is empty
- **AND** the report states that resource relationships are not available
- **AND** the report does not state that the project truly has no resources

#### Scenario: Relationship availability is reported per relationship kind
- **WHEN** a learning project is reported
- **THEN** the report states relationship availability separately for resources, knowledge nodes,
  tasks, assessments and mentor sessions
- **AND** each stated availability is one of available or unavailable

### Requirement: Reported progress states its basis

The progress reported for a learning project SHALL state the basis of that progress, and the basis SHALL
match the evidence actually held for the project. A project that holds no learning evidence SHALL be
reported as estimated progress with a zero evidence count, and the business API SHALL never report the
mock basis.

#### Scenario: A project with no learning evidence reports an estimate
- **WHEN** a project holds no learning evidence
- **THEN** its reported progress basis is estimated
- **AND** its reported evidence count is zero
- **AND** its reported progress percentage is zero

#### Scenario: The business API never reports mock progress
- **WHEN** progress is reported by the business API
- **THEN** the reported basis is never the mock basis
