# learning-data-persistence Specification

## Purpose
Defines how OpenTutor business data is stored and kept correct: the tables owned by the learning
domain, the per-user isolation rule that every business table obeys, the migration mechanism, the
transaction boundary, and the boundary between the development and production database.

## Requirements

### Requirement: Every business table is owned by the learning domain

Business tables SHALL be declared by OpenTutor itself, with their own schema definition and their own
migration history, and SHALL NOT be defined in, or coupled to, any Agent Runtime owned schema. A
business table SHALL NOT be added to, removed from or altered through the Agent Runtime's own migration
chain, and the Agent Runtime's own tables SHALL NOT appear in the business migration history.

#### Scenario: Business tables have their own migration history
- **WHEN** the business migration history is inspected
- **THEN** it contains revisions for business tables only
- **AND** no revision refers to an Agent Runtime owned table

#### Scenario: Business tables are independent of the Agent Runtime schema
- **WHEN** a business table is declared
- **THEN** its declaration does not reference any Agent Runtime table or metadata object

### Requirement: Business tables carry the owning user

Every business table SHALL carry a column that records the user who owns the row, SHALL require that
value on insert, and SHALL never take the owning user from the client. The owning user SHALL be filled
by the server from the identity resolved for the request.

#### Scenario: A newly written row records its owner
- **WHEN** a business row is written for an identified request
- **THEN** the row records that user as its owner

#### Scenario: The client cannot choose the owner
- **WHEN** a client submits a write request that includes an owning-user value
- **THEN** the server ignores the submitted value and records the resolved request identity instead

#### Scenario: Ownership is mandatory
- **WHEN** a business row would be written without an owning user
- **THEN** the write is rejected

### Requirement: Reads and writes are isolated per user

Every query and every write of business data SHALL be constrained to the user resolved for the request,
so that one user can never observe or alter another user's data. An operation addressing a row that
belongs to a different user SHALL be reported as though the row does not exist, rather than as a
permission failure.

#### Scenario: A listing contains only the requesting user's data
- **WHEN** a user lists business data of a given kind
- **THEN** every returned row belongs to that user

#### Scenario: Another user's row is not visible
- **WHEN** a user requests a business row by its identifier and the row belongs to a different user
- **THEN** the service reports that the row does not exist

#### Scenario: Another user's row cannot be altered
- **WHEN** a user attempts to update or delete a business row that belongs to a different user
- **THEN** the row is left unchanged
- **AND** the service reports that the row does not exist

### Requirement: Schema changes happen only through migrations

Business schema SHALL be changed only by an explicit migration step, and the service SHALL record which
migration revision the database is at. A migration SHALL be reversible, and applying the migrations to a
database that is already at the latest revision SHALL be a no-op.

#### Scenario: Applying migrations brings a database to the latest revision
- **WHEN** migrations are applied to a database at an older revision
- **THEN** the database reaches the latest revision
- **AND** the applied revision is recorded in the business version table

#### Scenario: Migrations are reversible
- **WHEN** migrations are rolled back from the latest revision
- **THEN** the database returns to its previous revision
- **AND** the recorded revision reflects the rollback

#### Scenario: Applying migrations to a current database changes nothing
- **WHEN** migrations are applied to a database already at the latest revision
- **THEN** no business table is created, altered or dropped

#### Scenario: The business version table is separate
- **WHEN** the business version table is inspected
- **THEN** it is a distinct table from the Agent Runtime's own version table

### Requirement: A business write is one transaction

A business operation that writes more than one row SHALL apply all of its writes atomically, so that
either every intended change becomes visible or none of them does. A failure part-way through SHALL
leave the database as it was before the operation started.

#### Scenario: A multi-row write is applied completely
- **WHEN** a business operation writes several rows and succeeds
- **THEN** all of those rows are visible afterwards

#### Scenario: A failed multi-row write leaves no partial state
- **WHEN** a business operation fails part-way through writing several rows
- **THEN** none of those writes are visible afterwards

### Requirement: Development and production databases differ, but share one model

The service SHALL run against SQLite in development and against PostgreSQL in production, and both SHALL
use the same table definitions, the same migration revisions and the same data access code. The
difference between the two databases SHALL be expressed only as configuration, and the service SHALL NOT
introduce a separate abstraction layer whose only purpose is to accommodate both database engines.

#### Scenario: The database engine is chosen by configuration
- **WHEN** the service is configured with a SQLite URL
- **THEN** it runs against that SQLite database
- **AND** when it is configured with a PostgreSQL URL it runs against that PostgreSQL database
- **AND** no application code branches on which engine is in use

#### Scenario: The same migrations apply to both engines
- **WHEN** the migration revisions are applied to a development database and to a production database
- **THEN** both databases reach the same revision
- **AND** both expose the same business tables and columns
