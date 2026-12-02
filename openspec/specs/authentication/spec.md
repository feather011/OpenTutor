# authentication Specification

## Purpose
Defines how OpenTutor authenticates a user and keeps that user signed in: how accounts are
provisioned, how credentials are verified and stored, how a session is issued, validated, revoked
and carried by the client, how credential failures are reported, and how the frontend keeps a
single current identity whose cached learning data never leaks across accounts.

## Requirements

### Requirement: Accounts are provisioned by an operator, not self-service

The service SHALL NOT expose any self-service account registration endpoint. Accounts SHALL be
created only through an explicit operator-side provisioning command, and that command SHALL be
idempotent so that running it again for the same account name does not create a second account.

#### Scenario: No self-service registration endpoint exists
- **WHEN** the service's route table is inspected
- **THEN** no route accepts a new-account creation request from an unauthenticated client

#### Scenario: Provisioning the same account twice is idempotent
- **WHEN** the provisioning command is run twice with the same account name
- **THEN** exactly one account with that name exists afterwards
- **AND** the command reports that the account already existed

### Requirement: Account passwords are stored only as salted one-way hashes

The service SHALL store passwords only as salted one-way hashes produced by a documented algorithm
with a configurable work factor. The service SHALL never store or log a plain-text password, and
SHALL generate a fresh random salt per account so that the same password yields a different stored
value for different accounts.

#### Scenario: The stored credential is not the plain-text password
- **WHEN** an account is provisioned with a known password
- **THEN** the stored credential value differs from that password
- **AND** the plain-text password does not appear in the stored credential

#### Scenario: The same password hashed twice yields different stored values
- **WHEN** two accounts are provisioned with the same password
- **THEN** their stored credential values differ

#### Scenario: The plain-text password is never logged
- **WHEN** a provisioning or login operation runs
- **THEN** no log record contains the plain-text password

#### Scenario: The plain-text password is not accepted from a command-line argument
- **WHEN** the provisioning command is invoked
- **THEN** the plain-text password is not read from the process argument list
- **AND** the plain-text password does not appear in any log record

### Requirement: A successful login establishes a server-side session

On valid credentials the service SHALL create a session record bound to the account, and SHALL
deliver the session token to the client only through an httpOnly cookie with an explicit same-site
policy. The token SHALL NOT appear in any response body. The cookie SHALL carry an expiry matching
the configured session lifetime, so that the client keeps presenting the credential after the
browser is closed until the server-side session expires.

#### Scenario: Valid credentials issue a session cookie
- **WHEN** a client submits correct credentials for an existing account
- **THEN** the response carries a session cookie that is marked httpOnly and has a same-site policy
- **AND** a session record bound to that account exists

#### Scenario: The session token is not returned in the body
- **WHEN** a client submits correct credentials
- **THEN** the response body contains no session token value

#### Scenario: The cookie expiry matches the configured session lifetime
- **WHEN** a client submits correct credentials
- **THEN** the session cookie carries an expiry equal to the configured session lifetime

#### Scenario: A wrong password issues no session
- **WHEN** a client submits an incorrect password for an existing account
- **THEN** no session record is created for that account

### Requirement: Session tokens are persisted only as one-way hashes

The service SHALL persist only a one-way hash of a session token. The plain token SHALL never be
written to storage, so that reading the session store does not yield usable credentials.

#### Scenario: The stored session record does not contain the usable token
- **WHEN** a session is created
- **THEN** the stored session record contains a hash rather than the issued token value
- **AND** hashing the issued token value reproduces the stored hash

### Requirement: Every business request is validated against the stored session

The service SHALL validate the session credential of every request that acts on behalf of a user
against the stored session records, and SHALL reject such a request whose session is unknown,
expired or revoked before any business processing runs. Endpoints that by definition carry no
identity — in particular the sign-in endpoint and the health endpoint — SHALL remain reachable
without a session credential.

#### Scenario: A valid session is accepted
- **WHEN** a business request arrives with a credential matching a live session record
- **THEN** the request is attributed to the account that session belongs to

#### Scenario: An unknown session credential is rejected
- **WHEN** a business request arrives with a session credential that matches no session record
- **THEN** the request is rejected with an authentication error
- **AND** no business data is read or written

#### Scenario: An expired session is rejected
- **WHEN** a business request arrives with a credential matching a session whose expiry has passed
- **THEN** the request is rejected with an authentication error

#### Scenario: The sign-in endpoint is reached without a session
- **WHEN** a client submits credentials to the sign-in endpoint without any session credential
- **THEN** the service evaluates the submitted credentials
- **AND** the request is not rejected for lack of a session

#### Scenario: The health endpoint does not require a session
- **WHEN** a request arrives at the health endpoint without any session credential
- **THEN** the endpoint returns its health report
- **AND** the response is not an authentication error

### Requirement: A session stays valid across a service restart

The service SHALL keep an issued session valid after the service process restarts, because the
session record is persisted rather than held in process memory.

#### Scenario: The original credential still works after a restart
- **WHEN** a client authenticates, then the service process restarts, then the client repeats a
  request with the same credential
- **THEN** the request is accepted and attributed to the same account

### Requirement: Logging out revokes the session on the server

The service SHALL revoke the session record when a client logs out, so that the credential used
for the logout is no longer accepted afterwards. Clearing client-side state alone SHALL NOT be
sufficient to end a session.

#### Scenario: The revoked credential is rejected afterwards
- **WHEN** a client logs out and then repeats a request with the same credential
- **THEN** the request is rejected with an authentication error

#### Scenario: Other sessions of the same account are unaffected
- **WHEN** an account holds two sessions and one of them is logged out
- **THEN** the other session remains valid

### Requirement: Credential failures are reported distinctly from a missing identity

The service SHALL report invalid credentials with its own machine-readable error code, and the
reported message SHALL NOT reveal whether the account exists. The service SHALL NOT reveal account
existence through observable response behaviour, including response timing: it SHALL perform an
equivalent password verification when the account does not exist.

#### Scenario: Wrong credentials use the credential error code
- **WHEN** a client submits a password that does not match the account
- **THEN** the response status indicates an authentication failure
- **AND** the body carries the credential-specific error code
- **AND** the message is identical to the message returned for an unknown account name

#### Scenario: An unknown account and a wrong password are indistinguishable
- **WHEN** a client submits an unknown account name, and separately a wrong password for an
  existing account
- **THEN** both responses carry the same status, error code and message
- **AND** the service performs the same password-verification work in both cases

### Requirement: The current identity can be queried

The service SHALL expose an endpoint that reports the account bound to the session credential of
the current request, so that a client can learn who it is acting as without relying on a
client-supplied value.

#### Scenario: The current account is reported
- **WHEN** a client requests the current identity with a valid session credential
- **THEN** the response reports the account identifier of that session

#### Scenario: The endpoint requires a session
- **WHEN** a client requests the current identity without a valid session credential
- **THEN** the request is rejected with an authentication error

### Requirement: The development identity header is disabled by default

The service SHALL accept a development-only identity request header only when explicitly enabled
by configuration. By default the header SHALL NOT be accepted, so that a plain HTTP client cannot
choose its own acting identity.

#### Scenario: The header is refused in the default configuration
- **WHEN** the service runs with the default configuration and a request carries the development
  identity header but no valid session
- **THEN** the request is rejected with an authentication error

#### Scenario: The header is accepted when explicitly enabled
- **WHEN** the service runs with the development identity header explicitly enabled and a request
  carries a non-blank header value that satisfies the accepted identity shape
- **THEN** the request is attributed to that header value

### Requirement: The development identity header never overrides a verified session

When the service runs in its default identity mode and a request carries both a valid session and
the development identity header, the service SHALL attribute the request to the session's account
and SHALL ignore the header value. In the explicitly enabled development identity mode the header
SHALL be the only identity source: the service SHALL attribute the request to the header value and
SHALL NOT accept a session credential as an alternative identity source in that mode.

#### Scenario: A session wins over the development header
- **WHEN** the service runs in the default configuration and a request carries both a valid session
  and a development identity header naming a different user
- **THEN** the request is attributed to the session's account
- **AND** the header value has no effect on the data the request reads or writes

#### Scenario: The development header is the identity source in the development identity mode
- **WHEN** the service runs with the development identity header explicitly enabled and a request
  carries a non-blank header value
- **THEN** the request is attributed to that header value
- **AND** any session credential carried by the same request is not used as the identity

### Requirement: The frontend keeps one source of truth for the current identity

The frontend SHALL read the current identity from a single module rather than from several places.
The frontend SHALL derive an identity mode from its own configuration, which SHALL mirror the
service's configured identity mode: in the session identity mode the frontend SHALL NOT send the
development identity header and SHALL rely on the browser's session cookie; in the development
identity mode it SHALL send the development identity header and SHALL NOT rely on a session cookie.

#### Scenario: The API client sends no development identity header in the session identity mode
- **WHEN** the frontend issues a backend request in the session identity mode
- **THEN** the request carries no development identity header
- **AND** the request carries the browser's session cookie

#### Scenario: The development identity mode still sends the development header
- **WHEN** the frontend runs in the development identity mode
- **THEN** the request carries the development identity header
- **AND** the request carries no session cookie

#### Scenario: Identity is read from one module only
- **WHEN** the frontend's API layer and UI read the current identity
- **THEN** both obtain the value from the same module

### Requirement: The frontend identity is confirmed by the service

In the session identity mode, the frontend SHALL take the current identity from the credential the
service validates, and SHALL refresh it from the service's current-identity endpoint after a
successful sign-in and when the application starts. A client-writable value alone SHALL NOT be used
as the account dimension that separates cached learning data.

#### Scenario: The identity is confirmed with the service after sign-in
- **WHEN** a client signs in successfully
- **THEN** the frontend asks the service who the current identity is
- **AND** stores that service-confirmed identity as the current identity

#### Scenario: Cached data is separated by the service-confirmed identity
- **WHEN** the service's session belongs to a different account than the frontend's local identity
  value
- **THEN** the frontend replaces the local identity with the service-confirmed one before issuing
  learning queries

### Requirement: The identity used for cache scoping is the account identity issued by the service

In the session identity mode, the frontend SHALL use the account identity issued by the service as
the current identity for cache scoping, and SHALL NOT scope caches by a locally chosen free-text
value.

#### Scenario: Two issued account identities produce different cache keys
- **WHEN** the frontend holds two different account identities issued by the service
- **THEN** the cache keys it derives for the same backend-backed resource differ

### Requirement: The development identity mode scopes caches by the local development identity

In the development identity mode, the frontend SHALL use the local development identity it sends in
the development header as the current identity for cache scoping, SHALL NOT ask the service to
confirm an identity at start-up, and SHALL NOT treat an authentication failure of the
current-identity endpoint as a lost session.

#### Scenario: The local development identity is the cache dimension
- **WHEN** the frontend runs in the development identity mode
- **THEN** the cache keys it derives for a backend-backed resource are scoped by the local
  development identity
- **AND** no request to the current-identity endpoint is made at start-up

#### Scenario: A rejected current-identity request does not sign the frontend out
- **WHEN** the frontend runs in the development identity mode and a request to the current-identity
  endpoint fails with an authentication error
- **THEN** the frontend keeps its local development identity
- **AND** the cached learning data is left untouched

### Requirement: Cached learning data is scoped to the identity that fetched it

The frontend SHALL include the current identity in the cache key of every backend-backed learning
query, so that data fetched for one account is never served from another account's cache entry.

#### Scenario: Two identities do not share a cache entry
- **WHEN** the frontend fetches the same backend-backed learning resource as two different
  identities
- **THEN** the two fetches use different cache keys
- **AND** the second fetch is not served from the first identity's cached entry

### Requirement: Changing the current identity discards previously cached learning data

When the current identity changes, the frontend SHALL discard the learning data cached for the
previous identity before issuing further backend-backed learning queries.

#### Scenario: Switching identity does not show the previous identity's data
- **WHEN** the frontend switches from one identity to another and then loads the learning
  projects list
- **THEN** the list reflects the new identity's data
- **AND** the previous identity's cached list is not reused

### Requirement: The frontend distinguishes an expired session from rejected credentials

The frontend SHALL treat an HTTP 401 whose error code is `authentication_required` as a lost
session — clearing the current identity and discarding cached learning data — and SHALL treat an
HTTP 401 whose error code is `invalid_credentials` as a rejected credential attempt, which SHALL
NOT clear the current identity nor discard cached learning data. In the development identity mode,
a failed current-identity request is not a lost session.

#### Scenario: A lost session clears the identity and the cache
- **WHEN** a backend request fails with HTTP 401 and the error code is `authentication_required`
- **THEN** the frontend clears the current identity
- **AND** the frontend discards the cached learning data
- **AND** the interface presents a way to sign in again

#### Scenario: A wrong password keeps the identity
- **WHEN** a sign-in request fails with HTTP 401 and the error code is `invalid_credentials`
- **THEN** the frontend leaves the current identity unchanged
- **AND** the cached learning data is left untouched
- **AND** the sign-in surface shows the credential error message

### Requirement: Orphaned development rows are claimed once, by the first provisioned account

When the provisioning command creates the first account in an installation, it SHALL reassign the
rows whose owner cannot be resolved to any account to that account, and SHALL NOT perform that
reassignment for accounts provisioned later.

#### Scenario: The first account claims the orphaned rows
- **WHEN** the first account is provisioned in an installation that contains rows with unresolvable
  owners
- **THEN** those rows are attributed to that account

#### Scenario: A later account does not claim the orphaned rows
- **WHEN** an account other than the first is provisioned
- **THEN** rows with unresolvable owners are left unchanged

#### Scenario: Provisioning is idempotent with respect to project ownership
- **WHEN** the provisioning command runs again for the same account
- **THEN** no learning project's owner changes
