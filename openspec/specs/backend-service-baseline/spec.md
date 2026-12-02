# backend-service-baseline Specification

## Purpose
Defines the runtime shell of the OpenTutor backend service: the application boundary, configuration,
request identity resolution, error contract, health reporting and the offline test harness. This is the
foundation that business data storage and any later Agent Runtime mount both rely on.

## Requirements

### Requirement: OpenTutor owns its own root application

The service SHALL expose a single root HTTP application that OpenTutor controls, and SHALL serve all
learning-domain business routes from it under a dedicated `/api` path prefix. Business routes SHALL be
registered on the root application directly rather than on a sub-application owned by another framework.

#### Scenario: Business routes are reachable under the API prefix
- **WHEN** a client requests a learning-domain resource under the `/api` path prefix
- **THEN** the root application handles the request and returns the business response

#### Scenario: The root application is OpenTutor's own
- **WHEN** the root application's registered route table is inspected
- **THEN** the learning-domain routes are registered on that application
- **AND** no route ownership is delegated to an Agent Runtime sub-application

### Requirement: The Agent Runtime is not mounted in this phase

The service SHALL NOT mount an Agent Runtime application, and SHALL NOT create or migrate any
Agent Runtime owned tables, during this phase. The root application SHALL remain the only place where
OpenTutor business routes live, so that business behaviour can be developed and verified before any
Agent Runtime is introduced.

#### Scenario: No Agent Runtime application is mounted
- **WHEN** the service starts
- **THEN** no Agent Runtime application is mounted under any path
- **AND** every registered route belongs to the OpenTutor root application

#### Scenario: Business behaviour is reachable without any Agent Runtime
- **WHEN** a client calls the learning-domain business API
- **THEN** the request succeeds without any Agent Runtime service being running

### Requirement: Configuration is externalised with usable defaults

The service SHALL read its runtime configuration from environment variables, and every configuration
item SHALL have a default that allows the service to start in a development environment without any
explicit setup. Configuration SHALL be resolved once at startup, and an invalid value SHALL cause the
service to fail to start rather than to fall back to a default silently.

#### Scenario: The service starts without explicit configuration
- **WHEN** the service starts with no environment variables set
- **THEN** it starts successfully using the default configuration

#### Scenario: An invalid configuration value is rejected
- **WHEN** the service starts with a configuration value that cannot be parsed
- **THEN** startup fails and reports which configuration item was invalid

### Requirement: Request identity is resolved in exactly one place

The service SHALL determine the acting user identity through a single resolution point, and by
default that identity SHALL come from a verified server-side session credential rather than from a
client-supplied header. A request that does not carry an acceptable identity SHALL be rejected
before any business processing runs. The resolution point SHALL be replaceable by another
mechanism without changing any business handling code.

#### Scenario: A request carrying a verified session is attributed to that user
- **WHEN** a request arrives with a valid session credential
- **THEN** the request is attributed to the account that session belongs to
- **AND** all business data it reads or writes is scoped to that user

#### Scenario: A request without an identity is rejected
- **WHEN** a request arrives without any acceptable identity
- **THEN** the service rejects the request with an authentication error
- **AND** no business data is read or written

#### Scenario: Identity resolution is replaceable at a single point
- **WHEN** the identity resolution implementation is replaced by another mechanism
- **THEN** no business handling module needs to change

### Requirement: Business errors use one response contract

Every business API failure SHALL be reported with a single response shape carrying a machine-readable
error code and a human-readable message, and SHALL use the conventional HTTP status for the failure
kind: authentication failures, missing resources, and invalid input SHALL be distinguishable from one
another.

#### Scenario: A missing resource is reported as not found
- **WHEN** a client requests a learning-domain resource that does not exist
- **THEN** the response status indicates not found
- **AND** the body carries the standard error shape with a not-found error code

#### Scenario: A missing identity is reported as an authentication failure
- **WHEN** a client calls a business endpoint without a user identity
- **THEN** the response status indicates an authentication failure
- **AND** the body carries the standard error shape

#### Scenario: Invalid input is reported distinctly
- **WHEN** a client submits a request body that violates the endpoint's constraints
- **THEN** the response status indicates invalid input
- **AND** the body carries the standard error shape with an invalid-input error code

### Requirement: Health reporting covers database reachability

The service SHALL expose a health endpoint that reports whether the service can reach its business
database, and SHALL distinguish a healthy service from one whose database is unreachable.

#### Scenario: A healthy service reports success
- **WHEN** the health endpoint is requested while the database is reachable
- **THEN** the response reports an overall healthy status
- **AND** the response reports the database component as healthy

#### Scenario: An unreachable database is reported as a failure
- **WHEN** the health endpoint is requested while the database cannot be reached
- **THEN** the response reports the database component as unhealthy
- **AND** the overall status is not healthy

### Requirement: The test harness runs offline against an isolated database

The backend SHALL provide a test harness that runs without network access and without any externally
running service. Tests SHALL execute against a separate, disposable database that is created and
destroyed by the harness, so that a test run never reads or writes the developer's own data. Starting
the application SHALL NOT implicitly create or alter database schema; schema changes SHALL only happen
through the migration mechanism.

#### Scenario: Tests use an isolated database
- **WHEN** the test suite is executed
- **THEN** the data it creates lives in a disposable database
- **AND** the database file used for development is neither read nor modified

#### Scenario: Tests require no external service
- **WHEN** the test suite is executed on a machine with no running Agent Runtime and no database server
- **THEN** the suite still runs to completion

#### Scenario: Startup does not alter schema
- **WHEN** the application starts against an existing database
- **THEN** no table is created, altered or dropped as part of startup

### Requirement: A resolved identity is validated before business processing

The service SHALL validate the shape of a resolved identity before any business processing runs.
An identity that exceeds the persisted column width or contains characters outside the accepted
set SHALL be rejected with an invalid-input error, and SHALL NOT reach the database layer. This
applies to every identity the resolution point produces, including one taken from the
development-only header.

#### Scenario: An over-long identity is rejected as invalid input
- **WHEN** a request resolves to an identity longer than the maximum accepted length
- **THEN** the response status indicates invalid input
- **AND** no business data is read or written

#### Scenario: An identity with disallowed characters is rejected as invalid input
- **WHEN** a request resolves to an identity containing characters outside the accepted set
- **THEN** the response status indicates invalid input
- **AND** no business data is read or written

#### Scenario: An invalid identity from the development header is rejected
- **WHEN** a request resolves to an identity taken from the development-only header and that value
  contains characters outside the accepted set
- **THEN** the response status indicates invalid input
- **AND** the request is not attributed to that header value

### Requirement: The identity requirement is described in the API description

The service's generated API description SHALL state how a caller authenticates, including the
development-only identity header when it is accepted. Consumers of the description SHALL therefore
be able to tell which credential the service expects without reading the source.

#### Scenario: The description names the accepted credential
- **WHEN** the API description is generated
- **THEN** it documents the session credential as the way a caller authenticates
- **AND** it documents the development-only identity header as an explicitly switchable option
