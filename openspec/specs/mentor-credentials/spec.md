# mentor-credentials Specification

## Purpose
让一个账号可以保存多条 Provider 凭据并明确「当前使用中」的那一条，导师运行只使用 active
凭据；凭据仍然按账号隔离、只返回元数据、密钥加密落库。

## Requirements

### Requirement: An account may store multiple credentials

The system SHALL allow an authenticated account to store up to five named provider credentials.
Each credential SHALL record a user-facing name (defaulting to the provider type), provider,
model, parameters, and encrypted secret. Listing SHALL return only the caller's credentials and
SHALL never include the secret.

#### Scenario: Creating a second credential
- **WHEN** the owner already has one credential and creates another with a valid provider and model
- **THEN** both credentials are listed for that account

#### Scenario: Listing another account's credentials
- **WHEN** an account lists credentials
- **THEN** only its own credentials are returned
- **AND** another account's credentials are neither listed nor readable

#### Scenario: Exceeding the limit
- **WHEN** the account already has five credentials and creates another
- **THEN** the request is rejected with a validation error
- **AND** no new credential is stored

### Requirement: Exactly one active credential per account

At most one credential SHALL be active for an account at any time. The first created credential
SHALL become active. Activating a credential SHALL deactivate the previously active one in the
same transaction.

#### Scenario: Activating a stored credential
- **WHEN** the owner activates a non-active credential
- **THEN** that credential becomes active
- **AND** every other credential of the account becomes inactive

#### Scenario: Deleting the active credential
- **WHEN** the owner deletes the active credential and other credentials remain
- **THEN** the most recently updated remaining credential becomes active

#### Scenario: Ownership on mutation
- **WHEN** an account updates, activates, or deletes a credential owned by someone else
- **THEN** the request is reported as not found
- **AND** the credential is unchanged

### Requirement: Runs use only the active credential

Starting or retrying a mentor turn SHALL load the account's active credential. With no active
credential the request SHALL fail with `mentor_credential_required` before any message is written.

#### Scenario: Running with an active credential
- **WHEN** the account has an active credential and sends a message
- **THEN** the run uses that credential

#### Scenario: No active credential
- **WHEN** the account has no credentials and sends a message
- **THEN** the request is rejected with `mentor_credential_required`
- **AND** no user or assistant message is persisted

### Requirement: Migration preserves existing credentials

The migration SHALL preserve every existing credential as an active, named row and SHALL allow a
downgrade that keeps at most one row per account.

#### Scenario: Upgrading an existing single credential
- **WHEN** the database is upgraded with one credential per account
- **THEN** each existing row keeps its ciphertext and becomes active with `name = provider`

#### Scenario: Downgrading with multiple credentials
- **WHEN** the database is downgraded while an account has multiple credentials
- **THEN** the active (or most recently updated) row is kept
- **AND** the unique-per-account constraint is restored
