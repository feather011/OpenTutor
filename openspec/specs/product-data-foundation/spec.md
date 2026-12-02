# product-data-foundation Specification

## Purpose
Defines the product's data seam: a typed learning-domain model, local demonstration data, and a single
replaceable data source that selects mock, api, or hybrid mode without touching page code. A single read
never mixes sources.

## Requirements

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

#### Scenario: Learning-domain endpoints are declared behind the switch
- **WHEN** the frontend source is searched for request URLs
- **THEN** every learning-domain endpoint is declared in the data source module
- **AND** no other module issues a learning-domain request

### Requirement: The data source mode is explicit and single-valued

The data source in use SHALL be chosen explicitly from a fixed set of modes — mock, api, or hybrid —
resolved once at the top of the domain API module. The resolved mode SHALL be available to the
presentation layer so that data from the mock source can be labelled as demonstration data. A single
read SHALL never combine data from more than one source.

#### Scenario: The data source is chosen explicitly
- **WHEN** the data source mode is configured
- **THEN** the domain API module resolves that mode once, at module level
- **AND** the resolved mode is available to the presentation layer

#### Scenario: A single read never mixes sources
- **WHEN** a domain function reads data
- **THEN** the data comes from exactly one source, determined by the resolved mode
- **AND** the repository does not fall back from one source to another inside a single read

#### Scenario: Hybrid mode names the domains that use the API
- **WHEN** the resolved mode is hybrid
- **THEN** the domains that read from the API are named explicitly
- **AND** a domain that is not named reads from the mock source

#### Scenario: Demonstration data issues no request
- **WHEN** the resolved mode is mock, or a domain is not named in hybrid mode
- **THEN** that domain's data is served from the mock source
- **AND** no request is issued for it
