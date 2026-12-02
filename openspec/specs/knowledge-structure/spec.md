# knowledge-structure Specification

## Purpose
Defines how a learner builds and maintains the knowledge structure of a learning project: chapters
and knowledge nodes, their ordering, the learning resources attached to each node, the prerequisite
links between nodes, how ownership and project membership are enforced, what happens when a chapter,
node, project or resource is deleted, and how the project's `knowledgeNodeIds` relation is reported.

## Requirements

### Requirement: A chapter belongs to one learning project owned by the caller

The service SHALL require every chapter to reference exactly one learning project and SHALL accept
that reference only when the project belongs to the authenticated account. A chapter SHALL NOT be
creatable without a project, and SHALL NOT be attachable to another account's project.

#### Scenario: Creating a chapter inside an owned project
- **WHEN** an authenticated client creates a chapter naming a project it owns
- **THEN** the chapter is created, attributed to that account, and bound to that project

#### Scenario: Creating a chapter without a project is rejected
- **WHEN** an authenticated client creates a chapter without naming a project
- **THEN** the request is rejected as invalid input

#### Scenario: Naming another account's project is rejected
- **WHEN** an authenticated client creates a chapter naming a project owned by another account
- **THEN** the request is reported as not found
- **AND** no chapter is created

### Requirement: Chapters can be edited, reordered and deleted by their owner

The service SHALL let the owning account rename a chapter, change its description and its ordering
position, and delete it. Deleting a chapter SHALL remove the nodes it contains.

#### Scenario: Editing a chapter
- **WHEN** the owner changes a chapter's title, description or position
- **THEN** the response reports the new values and a later read returns the same values

#### Scenario: Deleting a chapter removes its nodes
- **WHEN** the owner deletes a chapter that contains nodes
- **THEN** the chapter no longer appears in listings
- **AND** none of its nodes appear in any node listing
- **AND** a direct read of one of those nodes reports it as not found

### Requirement: A node belongs to a chapter and is listed within the owning account

The service SHALL require every node to reference exactly one chapter, SHALL accept the reference
only when the chapter belongs to the authenticated account, and SHALL return only nodes the caller
owns. A node's project is the project of its chapter.

#### Scenario: Creating a node inside an owned chapter
- **WHEN** an authenticated client creates a node naming a chapter it owns
- **THEN** the node is created and bound to that chapter

#### Scenario: Creating a node inside another account's chapter is rejected
- **WHEN** an authenticated client creates a node naming a chapter owned by another account
- **THEN** the request is reported as not found
- **AND** no node is created

#### Scenario: Listing nodes by project
- **WHEN** the client lists nodes for one of its projects
- **THEN** only nodes whose chapter belongs to that project are returned

### Requirement: Nodes with the same title remain distinct nodes

The service SHALL identify nodes by their identifier only. Two nodes with the same title in the same
chapter or project SHALL be separate records with separate resources and prerequisites.

#### Scenario: Two nodes share a title
- **WHEN** the owner creates two nodes with the same title
- **THEN** both exist as separate nodes with different identifiers
- **AND** editing or deleting one does not change the other

### Requirement: A node can be linked to learning resources

The service SHALL let the owner replace the set of resources attached to a node, SHALL expose that
set when reading the node, and SHALL let the caller list the nodes attached to a resource. The set
reported from either side SHALL be the same relation.

#### Scenario: Linking a resource to a node
- **WHEN** the owner attaches one of their project's resources to a node
- **THEN** reading the node reports that resource
- **AND** listing the nodes of that resource reports that node

#### Scenario: Replacing a node's resources
- **WHEN** the owner updates a node with a different set of resource identifiers
- **THEN** the node reports exactly the new set
- **AND** resources that were removed no longer report that node

#### Scenario: Unlinking a resource does not delete it
- **WHEN** the owner removes a resource from a node's set
- **THEN** the resource still exists and keeps its other project and node relations

### Requirement: Resource links are validated for ownership and project membership

The service SHALL accept a resource link only when the resource belongs to the authenticated account
and is attached to the node's learning project. A resource owned by another account SHALL be reported
as not found; a resource of the caller that is not attached to the node's project SHALL be rejected
as invalid input.

#### Scenario: Linking another account's resource is rejected
- **WHEN** the client attaches a resource owned by another account
- **THEN** the request is reported as not found
- **AND** the node's resources are unchanged

#### Scenario: Linking a resource from another project is rejected
- **WHEN** the client attaches a resource of its own that is not attached to the node's project
- **THEN** the request is rejected as invalid input
- **AND** the node's resources are unchanged

### Requirement: Prerequisites stay inside one project

The service SHALL let the owner list a node's prerequisite nodes, and SHALL accept only nodes of the
same learning project that are not the node itself. Removing a node SHALL drop every prerequisite
reference that points at it.

#### Scenario: Setting prerequisites within the same project
- **WHEN** the owner sets a node's prerequisites to other nodes of the same project
- **THEN** reading the node reports those prerequisites

#### Scenario: A node cannot be its own prerequisite
- **WHEN** the owner sets a node's prerequisites to include the node itself
- **THEN** the request is rejected as invalid input

#### Scenario: Deleting a node clears references to it
- **WHEN** the owner deletes a node that another node names as a prerequisite
- **THEN** the remaining node no longer reports the deleted node as a prerequisite

### Requirement: Deleting a project removes its knowledge structure

When a learning project is deleted, its chapters, its nodes and the relations attached to those
nodes SHALL be removed together with it. Learning resources SHALL NOT be deleted.

#### Scenario: The project's knowledge structure disappears with the project
- **WHEN** the owner deletes a project that has chapters and nodes
- **THEN** those chapters and nodes no longer appear in any listing
- **AND** a direct read of one of those nodes reports it as not found
- **AND** the resources that were attached to those nodes still exist

### Requirement: The project reports a queryable knowledge node relation

The project response SHALL report `relationsAvailability.knowledgeNodeIds` as `available`, and its
`knowledgeNodeIds` SHALL list exactly the nodes whose chapter belongs to that project, ordered by
identifier.

#### Scenario: A project with knowledge nodes
- **WHEN** the owner reads a project that has knowledge nodes
- **THEN** `relationsAvailability.knowledgeNodeIds` is `available`
- **AND** `knowledgeNodeIds` contains those node identifiers

#### Scenario: A project without knowledge nodes
- **WHEN** the owner reads a project that has no knowledge nodes
- **THEN** `relationsAvailability.knowledgeNodeIds` is `available`
- **AND** `knowledgeNodeIds` is empty

### Requirement: Cross-account access is reported as not found

Reading, editing, deleting, or changing the relations of another account's chapter or node SHALL be
reported as not found, and the response SHALL NOT reveal the title of that chapter or node.

#### Scenario: Reading another account's node
- **WHEN** an authenticated client requests a node owned by another account
- **THEN** the response status indicates not found
- **AND** the title of that node does not appear in the response

### Requirement: Mastery is not reported as a measured value

The service SHALL NOT report a mastery level, mastery percentage or evidence count for a knowledge
node in this phase, because no assessment records exist yet. The interface SHALL show such nodes as
not yet evaluated and SHALL explain that evaluation is not available, rather than as a measured
result.

#### Scenario: A node read from the service
- **WHEN** the client reads a node
- **THEN** the response carries no mastery value
- **AND** the interface reports the node as not yet evaluated

### Requirement: Knowledge structure data is persisted

Chapters, nodes and their relations SHALL survive a service restart, because they are stored in the
database rather than held in memory.

#### Scenario: The structure survives a restart
- **WHEN** a chapter and a node are created and the service process restarts
- **THEN** reading that chapter and node still returns them
