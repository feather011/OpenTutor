# workspace-navigation Specification

## Purpose
Defines OpenTutor's global navigation and route map: which destinations exist, how nested pages are
reached, and how the interface tells the user where they are. Every navigation entry must resolve to
a real page, and every page must be reachable by URL.

## Requirements

### Requirement: Grouped global navigation

The sidebar SHALL present destinations grouped into named sections — 工作台, 我的学习, 知识与资源,
AI 导师, 学习实验室, 设置 — and every entry SHALL resolve to a route that renders a page.

#### Scenario: Sections render with their destinations
- **WHEN** a user views the sidebar
- **THEN** the six sections are shown, each listing its destinations
- **AND** 我的学习 lists 学习项目、学习计划、学习任务, and 知识与资源 lists 资源库、知识结构

#### Scenario: No entry points to a missing screen
- **WHEN** every sidebar entry is activated in turn
- **THEN** each one loads a page rather than the not-found screen

### Requirement: Active location across nested routes

The navigation SHALL keep the entry for the current section in the active state while the user is on
any of that section's nested pages, and SHALL mark nothing as active on an unmatched route.

#### Scenario: Nested page keeps its section active
- **WHEN** the user opens a project detail page under `/projects/:projectId`
- **THEN** 学习项目 remains in the active state

#### Scenario: Unmatched route highlights nothing
- **WHEN** the user opens a path that matches no route
- **THEN** no sidebar entry is rendered in the active state

### Requirement: Breadcrumb on nested pages

Pages deeper than one level SHALL show a breadcrumb naming their ancestors, with each ancestor
navigable.

#### Scenario: Project detail shows its trail
- **WHEN** the user opens a project detail page
- **THEN** a breadcrumb shows 学习项目 as the parent
- **AND** activating the parent returns to the project list

#### Scenario: Resource and experiment details show their trails
- **WHEN** the user opens a resource or experiment detail page
- **THEN** the breadcrumb names its list page as the parent

### Requirement: Deep links resolve

Every page SHALL be reachable directly by its URL, including nested tabs and selected detail records.

#### Scenario: Nested tab is addressable
- **WHEN** the user navigates directly to a project's task tab URL
- **THEN** that project's task tab is the rendered view
- **AND** the correct project is identified in the page header
