# Spec Delta

## Purpose

Defines how the product gets its data before a backend exists: a typed learning-domain model, local
demonstration data, and a single replacement seam so that adopting a real API later does not touch
page code. No HTTP endpoint is invented in this change.

## ADDED Requirements

### Requirement: Typed learning domain model

The frontend SHALL define the learning entities it renders — learning projects, resources, knowledge
nodes, tasks, assessments, mentor sessions, messages, experiments, activities and the learner profile
— as TypeScript types in the domain layer, free of any Agent Runtime dependency and free of HTTP.

#### Scenario: Domain types are runtime-independent
- **WHEN** the domain layer is searched
- **THEN** it references no AgentScope package, type or path
- **AND** it performs no HTTP request

#### Scenario: Every rendered entity has a type
- **WHEN** a page renders a learning entity
- **THEN** that entity's shape comes from a domain type rather than an inline object

### Requirement: Demonstration data is separated from the API seam

Local demonstration data SHALL live outside the pages and components, and SHALL be reachable only
through the domain API module.

#### Scenario: Pages do not import fixtures
- **WHEN** the source tree is searched for imports of the demonstration-data module
- **THEN** the only importers are the domain API module and its own tests or the showcase
- **AND** no page or product component imports it directly

#### Scenario: Screens read through hooks
- **WHEN** a product page needs data
- **THEN** it consumes a hook, and the hook calls the domain API module

### Requirement: Replaceable data source

The domain API module SHALL expose asynchronous functions that return domain types, and SHALL be the
only place that knows where the data comes from, so that adopting a real backend changes that module
alone.

#### Scenario: The seam is asynchronous and typed
- **WHEN** the domain API module is inspected
- **THEN** its functions return promises of domain types
- **AND** they contain no hard-coded AgentScope path

#### Scenario: No invented backend endpoints
- **WHEN** the frontend source is searched for request URLs
- **THEN** no learning-domain endpoint is defined, and no request is issued for demonstration data
