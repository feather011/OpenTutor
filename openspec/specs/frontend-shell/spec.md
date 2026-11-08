# frontend-shell Specification

## Purpose

Defines the OpenTutor frontend application shell and design system: the layout, navigation and
page frame that every screen sits in, the reusable component set those screens are built from, and
the neutral design tokens that keep the visual language consistent until a brand theme is decided.

## Requirements

### Requirement: Application shell layout

The system SHALL render every routed screen inside a shell consisting of a collapsible sidebar and
a content area that hosts the routed page, and the shell SHALL adapt to narrow viewports.

#### Scenario: Screen renders inside the shell
- **WHEN** a user navigates to a routed screen
- **THEN** the sidebar is shown beside the content area
- **AND** the screen content appears in the content area

#### Scenario: Sidebar collapses and restores
- **WHEN** the sidebar is toggled
- **THEN** it switches between its expanded and collapsed states
- **AND** the content area expands to occupy the freed space

#### Scenario: Narrow viewport uses an overlay sidebar
- **WHEN** the viewport width drops below the mobile breakpoint
- **THEN** the sidebar is presented as an overlay rather than a fixed column

### Requirement: Navigation reflects existing routes only

The system SHALL list in the sidebar only destinations that resolve to a real route, and SHALL
mark the entry matching the current location as active.

#### Scenario: No entry points to a missing screen
- **WHEN** the sidebar navigation entries are inspected
- **THEN** every entry resolves to an existing route
- **AND** no entry is present for a planned but unbuilt screen

#### Scenario: Current location is marked
- **WHEN** the user is on a listed destination
- **THEN** that entry is rendered in the active state

### Requirement: Standard page frame

The system SHALL provide a single page container component that all product pages render inside,
carrying an optional title, description and action area above the page body, with consistent
horizontal padding and spacing.

#### Scenario: Page header renders
- **WHEN** a page is rendered with a title and a description
- **THEN** both appear in the header region above the page body
- **AND** the page body is separated from the header by a divider

#### Scenario: Actions are aligned separately from the title
- **WHEN** a page is rendered with an action area
- **THEN** the actions are aligned to the leading edge of the header row, opposite the title block

### Requirement: Reusable UI component set

The system SHALL provide the generic user-interface component set required to build learning
workspace screens, and each component SHALL retain the behaviour of its source implementation,
including its variants, sizes and accessibility attributes.

#### Scenario: Component coverage is complete
- **WHEN** the component inventory is compared with the audited upstream set
- **THEN** every generic component in that set is available

#### Scenario: Variants and accessibility are preserved
- **WHEN** a component is rendered with a variant or size
- **THEN** it applies the corresponding styling
- **AND** interactive components expose their roles and keyboard behaviour as in the source

### Requirement: Markdown rendering

The system SHALL render Markdown content through a single component that supports code, CJK text,
mathematical notation and diagram rendering.

#### Scenario: Markdown content renders
- **WHEN** Markdown source is passed to the Markdown component
- **THEN** it is rendered as formatted rich text
- **AND** code blocks, CJK text, math expressions and diagrams are handled by their respective plugins

### Requirement: Neutral design tokens

The system SHALL define all visual design decisions as design tokens in a single stylesheet, and
SHALL present a neutral visual style until a brand theme is adopted. Brand colour SHALL be
introducible by changing tokens alone, without editing components.

#### Scenario: Tokens drive the visual style
- **WHEN** the rendered page is inspected
- **THEN** background, foreground, border, surface and accent colours come from the design tokens
- **AND** components reference those tokens rather than literal colour values

#### Scenario: No residual brand hue
- **WHEN** the token values are inspected
- **THEN** no saturated brand accent colour is present in either the light or the dark palette

#### Scenario: Dark mode is supported
- **WHEN** the operating system requests a dark colour scheme
- **THEN** the dark palette is applied before the first paint, without a visible flash of the light
  palette

### Requirement: Not-found destination

The system SHALL render a dedicated not-found screen for unmatched routes, offering a way back to
the application root.

#### Scenario: Unknown route shows the not-found screen
- **WHEN** a user navigates to a path that matches no route
- **THEN** the not-found screen is rendered
- **AND** it provides a link back to the application root
