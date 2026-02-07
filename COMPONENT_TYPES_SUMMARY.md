# Component Type Definitions Summary

## Overview
Created comprehensive TypeScript type definitions for all React components in the Claude Code UI application.

**File Location:** `/src/types/components.d.ts`
**Total Lines:** 463
**Total Type Definitions:** 33 (24 interfaces + 9 type aliases)

---

## Component Categories

### 1. Modal Components (5 Interfaces)
Modal dialogs used throughout the application for user confirmations and actions.

| Interface | Purpose | Key Props |
|-----------|---------|-----------|
| **ConfirmationModalProps** | Generic confirmation dialog for git operations | `confirmAction`, `onConfirm`, `onCancel` |
| **LoginModalProps** | CLI authentication modal (Claude/Cursor/Codex) | `isOpen`, `provider`, `project`, `onComplete` |
| **OverwriteConfirmModalProps** | File overwrite confirmation | `show`, `fileName`, `onConfirm`, `onCancel` |
| **VersionUpgradeModalProps** | Version upgrade with changelog | `showVersionModal`, `currentVersion`, `latestVersion` |
| **DeleteConfirmationModalProps** | Project deletion confirmation | `deleteConfirmation`, `onConfirm`, `onCancel` |

### 2. UI Components (5 Interfaces)
Reusable Shadcn-style UI components with variant and size options.

| Interface | Purpose | Key Props |
|-----------|---------|-----------|
| **ButtonProps** | Base button component | `variant`, `size`, `className`, `disabled` |
| **InputProps** | Input field component | `type`, `className`, HTML input attributes |
| **BadgeProps** | Badge/tag for labels | `variant`, `className` |
| **TooltipProps** | Tooltip with positioning | `content`, `position`, `delay` |
| **ProgressBarProps** | Step progress indicator | `currentStep`, `steps` array |

### 3. Layout Components (3 Interfaces)
Main layout and page-level components.

| Interface | Purpose | Key Props |
|-----------|---------|-----------|
| **ProtectedRouteProps** | Authentication wrapper | `children` |
| **ErrorBoundaryProps** | Error catching & recovery | `children`, `showDetails`, `onRetry` |
| **TabNavigationProps** | Tab switching UI | `activeTab`, `setActiveTab`, session/project data |

### 4. Sidebar Components (2 Interfaces)
Project and session management components in the sidebar.

| Interface | Purpose | Key Props |
|-----------|---------|-----------|
| **ProjectItemProps** | Project list item (42 props!) | Comprehensive project/session management |
| **SessionItemProps** | Session list item (28 props!) | Session display & editing controls |

### 5. Session & Project Components (2 Interfaces)
Selector dropdowns for session and project selection.

| Interface | Purpose | Key Props |
|-----------|---------|-----------|
| **SessionSelectorProps** | Session dropdown for split view | `selectedProject`, `onSessionSelect` |
| **ProjectSelectorProps** | Project dropdown | `projects`, `selectedProject`, `onProjectSelect` |

### 6. Task Components (3 Interfaces)
Task management UI components.

| Interface | Purpose | Key Props |
|-----------|---------|-----------|
| **TaskHeaderProps** | Task header with status & edit | `task`, `editMode`, `onSave`, `onClose` |
| **SubtaskListProps** | Subtask display | `subtasks` array |
| **TodoListProps** | Todo items display | `todos` array, `isResult` boolean |

### 7. Media Components (1 Interface)
Media viewing and navigation.

| Interface | Purpose | Key Props |
|-----------|---------|-----------|
| **ImageViewerProps** | Image modal with navigation | `file`, `onNavigate`, `currentIndex` |

---

## Data Type Models

### Project
```typescript
interface Project {
  name: string;
  displayName?: string;
  path: string;
  isFavorite?: boolean;
  sessions?: Session[];
  cursorSessions?: Session[];
  codexSessions?: Session[];
  tasksEnabled?: boolean;
}
```

### Session
```typescript
interface Session {
  id: string;
  name?: string;
  summary?: string;
  __provider: 'claude' | 'cursor' | 'codex';
  createdAt: string;
  messageCount?: number;
  status?: 'running' | 'waiting_input' | 'idle';
  [key: string]: any;
}
```

### Task
```typescript
interface Task {
  id: number;
  title: string;
  description?: string;
  status: 'todo' | 'in-progress' | 'review' | 'done' | 'deferred' | 'cancelled';
  priority: 'high' | 'medium' | 'low';
  parentId?: number;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}
```

---

## Type Aliases (9 Total)

| Type Alias | Values | Purpose |
|-----------|--------|---------|
| **SessionStatus** | running, waiting_input, idle, completed, error | Session execution states |
| **TaskStatus** | todo, in-progress, review, done, deferred, cancelled | Task workflow states |
| **TaskPriority** | high, medium, low | Task importance levels |
| **TabName** | chat, cli, files, git, tasks | Main tab identifiers |
| **Position** | top, bottom, left, right | Tooltip/popover positioning |
| **ButtonVariant** | default, destructive, outline, secondary, ghost, link | Button styling variants |
| **ButtonSize** | default, sm, lg, icon | Button size options |

---

## Key Patterns Observed

### 1. Complex Component Props
Components like **ProjectItemProps** and **SessionItemProps** have extensive prop lists (40+ props), indicating:
- High responsibility for managing multiple state aspects
- Consideration for breaking into smaller components
- Need for state management refactoring

### 2. Callback-Heavy Design
Most components follow the callback pattern:
```typescript
onEventName: (param1: Type1, param2: Type2) => void
```

### 3. Discriminated Union Types
Status and action types use string literals for type safety:
```typescript
type: 'discard' | 'delete' | 'commit' | 'pull' | 'publish' | 'push';
```

### 4. Provider Pattern
Sessions support multiple AI providers:
```typescript
__provider: 'claude' | 'cursor' | 'codex';
```

### 5. Conditional Rendering Props
Optional props indicate conditional rendering:
```typescript
editMode?: boolean;
showDetails?: boolean;
tasksEnabled?: boolean;
```

---

## Usage Recommendations

### 1. For New Components
When creating new components, define their props interface in this file:
```typescript
export interface MyNewComponentProps {
  requiredProp: string;
  optionalProp?: number;
  callback: (value: string) => void;
}
```

### 2. For Component Imports
Import types in component files:
```typescript
import type { ProjectItemProps } from '@/types/components';

function ProjectItem(props: ProjectItemProps) {
  // Implementation
}
```

### 3. For Complex Props
Use intersection types for component composition:
```typescript
export interface AdvancedComponentProps extends ButtonProps {
  // Additional props specific to this component
}
```

### 4. For State Types
Use the provided data types (Project, Session, Task) throughout the codebase:
```typescript
const [project, setProject] = useState<Project | null>(null);
const [sessions, setSessions] = useState<Session[]>([]);
```

---

## Benefits

1. **Type Safety:** IDE autocomplete and compile-time error checking
2. **Documentation:** Props are self-documenting with JSDoc comments
3. **Consistency:** Unified interface for all component props
4. **Refactoring:** Type changes propagate to all usages
5. **Maintainability:** Single source of truth for component interfaces
6. **Developer Experience:** Better IDE support and debugging

---

## Next Steps

1. Update component files to use these type definitions
2. Enable strict TypeScript checking in tsconfig.json
3. Add prop validation with TypeScript for all components
4. Consider breaking down complex components with many props
5. Update documentation to reference this type file
6. Add runtime validation for critical props using libraries like Zod or io-ts

