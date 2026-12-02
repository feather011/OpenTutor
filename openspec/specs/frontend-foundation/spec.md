# frontend-foundation Specification

## Purpose

Defines the OpenTutor frontend engineering baseline: an independent frontend project with a
reproducible toolchain, a verifiable quality gate, and module boundaries that keep the
Learning Domain decoupled from the Agent Runtime so the runtime stays replaceable.

## Requirements

### Requirement: Independent frontend project

The system SHALL host the OpenTutor frontend in its own top-level `frontend/` directory, separate
from the AgentScope source checkout, with no source file inside `agentscope/` modified by frontend
work.

#### Scenario: Frontend project is self-contained
- **WHEN** the frontend project is inspected
- **THEN** it has its own package manifest, build configuration, lockfile and source tree
- **AND** no file under the AgentScope checkout is modified as a result of frontend work

#### Scenario: Frontend sources contain no AgentScope coupling
- **WHEN** the frontend source tree is searched for AgentScope identifiers
- **THEN** the only matches are prose in the boundary documentation under `src/api/`
- **AND** no source file imports or references an AgentScope package or API path

### Requirement: Reproducible dependency versions

The system SHALL declare every frontend dependency at an exact version and SHALL commit a lockfile
that resolves to those versions, so that two installs of the project produce the same dependency
tree.

#### Scenario: Versions are pinned exactly
- **WHEN** the package manifest is read
- **THEN** every dependency and development dependency declares an exact version with no range
  operator

#### Scenario: No unused dependencies
- **WHEN** the declared dependencies are checked against the source and build configuration
- **THEN** each one has at least one real reference point
- **AND** no dependency exists that nothing imports or requires

### Requirement: Verifiable quality gate

The system SHALL provide scripts that type-check, lint and produce a production build, and all
three SHALL pass. Type errors SHALL be fixed in source; the type checker SHALL NOT be disabled,
relaxed or excluded to make the gate pass.

#### Scenario: Quality scripts exist and succeed
- **WHEN** the type check, the lint run and the production build are executed
- **THEN** all three complete successfully
- **AND** the build emits the application bundle and stylesheet to the output directory

#### Scenario: Type errors are not suppressed
- **WHEN** a source file contains a type error
- **THEN** the type check fails and reports it
- **AND** the type checker configuration contains no rule that disables the check for that path

### Requirement: Domain decoupled from Agent Runtime

The system SHALL keep the learning domain model and the learning-domain API client free of any
AgentScope dependency, and SHALL confine every AgentScope-specific concern to the runtime
adapter directory.

#### Scenario: Domain layer stays runtime-independent
- **WHEN** the domain model and the domain API client are searched
- **THEN** neither references AgentScope packages, types, or path constants
- **AND** neither performs HTTP calls

#### Scenario: Runtime adapter is the single coupling point
- **WHEN** an AgentScope-specific dependency such as its SDK package is introduced
- **THEN** it is imported only from the runtime adapter directory

#### Scenario: Business components do not hardcode runtime API paths
- **WHEN** a business component is inspected
- **THEN** it contains no AgentScope API path literal
- **AND** it reaches runtime services only through the API layer

### Requirement: Global error containment

The system SHALL render a recoverable error screen when a render-time failure occurs anywhere
below the application root, and SHALL render a distinct error screen when a route fails to load.

#### Scenario: Render failure is contained
- **WHEN** a component throws during rendering
- **THEN** the application shows an error screen naming the failure instead of a blank page
- **AND** the screen offers a way to retry or reload

#### Scenario: Route failure is contained
- **WHEN** navigation targets a route that cannot be loaded
- **THEN** a route error screen is shown with a way to return to the application root

### Requirement: Migrated assets are reused by product pages

Assets migrated from the AgentScope example frontend SHALL remain generic, reusable building blocks
that OpenTutor product pages compose, and SHALL NOT carry that application's business code.

#### Scenario: Generic component set is reused
- **WHEN** the migrated component set is compared with the upstream source
- **THEN** every generic UI component is present
- **AND** no example-application business screen, upload workflow, session client or
  runtime-specific module is included

#### Scenario: Product pages are built on the migrated set
- **WHEN** an OpenTutor product page is inspected
- **THEN** it composes the migrated generic components instead of re-implementing primitives
- **AND** it imports no AgentScope runtime module
