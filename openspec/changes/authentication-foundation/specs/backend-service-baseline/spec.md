# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
