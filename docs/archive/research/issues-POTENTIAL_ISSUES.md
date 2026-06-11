---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-12
updated: 2026-02-12
archived_from: docs/issues/POTENTIAL_ISSUES.md
---

# Potential Issues Log

This document tracks potential issues, code smells, or areas for improvement identified during the codebase exploration.

## Format

- **ID**: unique identifier (e.g., ISSUE-001)
- **Component/Module**: The affected part of the codebase
- **Description**: Detailed description of the issue
- **Severity**: Low/Medium/High
- **Status**: Open/Closed

## Issues

### ISSUE-001: Sidebar Prop Drilling

- **Component**: Sidebar -> ProjectsList -> ProjectItem -> SessionsList
- **Description**: The `Sidebar` component passes a large number of props down multiple levels (4+). This "prop drilling" makes the components harder to maintain and refactor.
- **Severity**: Medium
- **Status**: Open
- **Proposed Solution**: Consider using a Context (e.g., `SidebarContext` or `ProjectContext`) to provide data directly to leaf components like `SessionItem`, or use composition more effectively.

### ISSUE-002: Session Data Loading Responsibility

- **Component**: Sidebar / useProjects
- **Description**: Session data is loaded as part of the `projects` object. For projects with thousands of sessions, this could lead to performance issues and large initial payloads.
- **Severity**: Low (currently), High (future scaling)
- **Status**: Open
- **Proposed Solution**: Implement true lazy loading or pagination for sessions at the API level, fetching sessions only when a project is expanded or selected. (Currently `loadMoreSessions` exists but initial load might still be heavy).

### ISSUE-003: TabNavigation Responsibilities

- **Component**: TabNavigation
- **Description**: The `TabNavigation` component contains buttons that are not strictly tabs, such as the "Shell" toggle (floating terminal) and "Split" view toggle. Mixing navigation tabs with global UI toggles confuses the component's purpose.
- **Severity**: Low
- **Status**: Open
- **Proposed Solution**: Move non-tab actions (Shell, Split) to a separate component, potentially a floating action button (FAB) or a dedicated toolbar, keeping `TabNavigation` strictly for view switching.

### ISSUE-004: Misleading Naming "SplitView"

- **Component**: SplitSessionView
- **Description**: The component is named `SplitSessionView` and uses props like `isSplitEnabled`, but it actually implements a full dynamic grid layout system (rows & columns), not just a simple split. The naming underrepresents the functionality and might be confusing.
- **Severity**: Low
- **Status**: Open
- **Proposed Solution**: Rename to `GridSessionView` or `MultiPanelSessionView`, and update related props (e.g., `isGridEnabled` instead of `isSplitEnabled`).

### ISSUE-005: Monolithic ChatInterface

- **Component**: ChatInterface.tsx
- **Description**: `ChatInterface` is a monolithic component (likely 500+ lines) that handles too many responsibilities: state management, message rendering, input handling, permission flows, and session lifecycle. Although hooks are used, the render method itself is cluttered with conditional logic and multiple sub-components.
- **Severity**: High
- **Status**: Open
- **Proposed Solution**: Refactor into smaller, focused sub-components (e.g., `ChatMessagesArea`, `ChatInputArea`, `ChatStatusBar`). Move complex render logic (like the Empty State or Loading State) into dedicated functional components.
