# resource-management Specification

## Purpose
Defines how a learner creates, maintains and organises learning resources in OpenTutor: the
persisted metadata of a resource, the many-to-many link between resources and learning projects,
ownership isolation between users, and the rule that source information is never invented.

## Requirements

### Requirement: A resource is created by its owner

The service SHALL create a resource for the account resolved from the session, and SHALL attribute
it to that account regardless of any ownership field a client submits. Only the title is required;
every other field SHALL fall back to an empty or neutral value rather than a fabricated one.

#### Scenario: A minimal resource is created
- **WHEN** an authenticated client submits a resource with only a title
- **THEN** the resource is created and attributed to that account
- **AND** the response reports the resource with its generated identifier and timestamps

#### Scenario: A client-supplied owner is ignored
- **WHEN** a client submits a resource payload that names a different owner
- **THEN** the created resource is still attributed to the account resolved from the session

### Requirement: Resources are listed and read within the owning account

The service SHALL return only resources owned by the requesting account, and SHALL support filtering
the list by learning project, by category, by type, and by a text query that matches the title or the
source name.

#### Scenario: Listing returns only the caller's resources
- **WHEN** an authenticated client lists resources
- **THEN** every returned resource belongs to that account

#### Scenario: Filtering by project
- **WHEN** the client lists resources for a learning project
- **THEN** only resources linked to that project are returned

#### Scenario: Filtering by category or text
- **WHEN** the client supplies a category or a text query
- **THEN** only resources matching that category, or whose title or source name contains the text,
  are returned

### Requirement: A resource can be edited and deleted by its owner

The service SHALL let the owning account update the editable fields of a resource and delete it. A
delete SHALL remove the resource and its project links permanently.

#### Scenario: Editing a field
- **WHEN** the owner updates the title of a resource
- **THEN** the response reports the new title and a later read returns the same value

#### Scenario: Deleting a resource
- **WHEN** the owner deletes a resource
- **THEN** the resource is gone from subsequent reads and listings
- **AND** its project links are gone as well

### Requirement: A resource may be linked to zero or more learning projects

A resource SHALL be creatable without any project, and SHALL be linkable to multiple projects. When
an update supplies a set of project identifiers, that set SHALL replace the existing links; when it
is omitted, the existing links SHALL stay unchanged.

#### Scenario: A resource without a project
- **WHEN** the owner creates a resource without project identifiers
- **THEN** the resource is created and is linked to no project

#### Scenario: Linking and unlinking projects
- **WHEN** the owner updates a resource with a set of project identifiers, then updates it again with
  a smaller set
- **THEN** the stored links match the most recently supplied set

#### Scenario: Omitting the project set leaves links unchanged
- **WHEN** the owner updates a field other than the project set
- **THEN** the existing project links stay as they were

### Requirement: Project links must reference the owner's own projects

The service SHALL reject a project link that does not resolve to a project owned by the requesting
account, and SHALL treat it as a not-found input rather than creating a link across accounts.

#### Scenario: Linking someone else's project is rejected
- **WHEN** the owner submits a project identifier that belongs to another account
- **THEN** the request is rejected as not found
- **AND** no link is created

### Requirement: Cross-account access is reported as not found

Reading, updating or deleting a resource owned by another account SHALL be reported as not found, and
the response SHALL NOT reveal the resource's title.

#### Scenario: Reading another account's resource
- **WHEN** an authenticated client requests a resource owned by another account
- **THEN** the response status indicates not found
- **AND** the title of that resource does not appear in the response

#### Scenario: Updating another account's resource
- **WHEN** an authenticated client updates a resource owned by another account
- **THEN** the response status indicates not found
- **AND** the stored resource is unchanged

### Requirement: Source information is never fabricated

The service SHALL store source chapter and page only when they were supplied, SHALL leave them absent
otherwise, and SHALL NOT generate them. A resource whose source provides no location SHALL report
that no location is available.

#### Scenario: A resource without source location
- **WHEN** a resource is created without a chapter or a page
- **THEN** its stored and reported source location is absent
- **AND** no chapter or page value is invented for it

### Requirement: A resource without a generated summary says so

A resource that has no model-generated summary SHALL report a summary basis of `none` rather than
presenting an empty summary as if it were generated. The basis SHALL remain one of the documented
values, and any demonstration data SHALL remain marked as such.

#### Scenario: A newly created resource reports no summary
- **WHEN** the owner creates a resource without supplying a model summary
- **THEN** the resource reports an empty summary
- **AND** its summary basis is `none`, not `recorded` or `estimated`

### Requirement: The project relation view reflects stored resource links

The project resource identifiers exposed by the learning-project response SHALL be derived from the
stored links, and the availability of that relation SHALL be reported as available once the links are
persisted. The other relation kinds SHALL keep their existing availability.

#### Scenario: A linked resource appears on the project
- **WHEN** a resource is linked to a project owned by the same account
- **THEN** the project response lists that resource identifier
- **AND** the resource relation is reported as available

#### Scenario: Other relation kinds are unaffected
- **WHEN** the project response reports the resource relation as available
- **THEN** the knowledge, task, assessment and mentor-session relations keep their previous
  availability

### Requirement: Resource data is persisted

A created resource SHALL survive a service restart, because it is stored in the database rather than
held in memory.

#### Scenario: The resource survives a restart
- **WHEN** a resource is created and the service process restarts
- **THEN** reading that resource still returns it
