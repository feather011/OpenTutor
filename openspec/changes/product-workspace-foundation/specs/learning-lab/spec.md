# Spec Delta

## Purpose

Defines the learning lab: a place where interactive study activities live. The lab lists experiments
and opens a detail page whose body is a bounded interactive container, so that new activity types can
be added without reshaping the surrounding page.

## ADDED Requirements

### Requirement: Experiment list

The lab page SHALL list experiments with their title, type, related project and status, and SHALL
allow filtering by type.

#### Scenario: Experiments are listed with context
- **WHEN** the user opens the lab
- **THEN** each experiment shows its title, type, related project and status

#### Scenario: Filtering by type
- **WHEN** the user selects an experiment type
- **THEN** only experiments of that type are listed

### Requirement: Experiment detail with interactive container

An experiment detail page SHALL show the experiment's description above a bounded interactive
container that hosts the activity, and SHALL provide a way back to the list.

#### Scenario: Interactive area renders
- **WHEN** the user opens a supported experiment
- **THEN** the description is shown above the interactive container
- **AND** the container is bounded so its activity does not displace the surrounding layout

#### Scenario: Unsupported activity type explains itself
- **WHEN** an experiment's activity type has no implementation yet
- **THEN** the container shows an explanation instead of an empty frame

#### Scenario: Returning to the list
- **WHEN** the user activates the back entry
- **THEN** the experiment list is shown
