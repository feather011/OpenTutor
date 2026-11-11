# Spec Delta

## MODIFIED Requirements

### Requirement: Replaceable data source

The domain API module SHALL expose asynchronous functions that return domain types, and SHALL be the only
place that knows where the data comes from, so that adopting a real backend changes that module alone.
The data source in use SHALL be chosen explicitly from a fixed set of modes — mock, api, or hybrid —
resolved once at the top of that module, and the resolved mode SHALL be available to the presentation
layer so that data from the mock source can be labelled as demonstration data. A single read SHALL never
combine data from more than one source.

#### Scenario: The seam is asynchronous and typed
- **WHEN** the domain API module is inspected
- **THEN** its functions return promises of domain types
- **AND** they contain no hard-coded AgentScope path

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

#### Scenario: Learning-domain endpoints are declared behind the switch
- **WHEN** the frontend source is searched for request URLs
- **THEN** every learning-domain endpoint is declared in the data source module
- **AND** no other module issues a learning-domain request

#### Scenario: Demonstration data issues no request
- **WHEN** the resolved mode is mock, or a domain is not named in hybrid mode
- **THEN** that domain's data is served from the mock source
- **AND** no request is issued for it
