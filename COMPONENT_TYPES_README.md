# Component Types - Complete Documentation

This directory contains comprehensive TypeScript type definitions for all React components in the Claude Code UI application.

## Quick Links

- **Main Type File:** `/src/types/components.d.ts` - All type definitions
- **Summary:** `COMPONENT_TYPES_SUMMARY.md` - Overview of all types
- **Usage Guide:** `COMPONENT_TYPES_USAGE_GUIDE.md` - Practical examples
- **Index:** `COMPONENT_TYPES_INDEX.md` - Navigation and integration info

## What's Included

### Type Definitions (33 Total)

**24 Component Props Interfaces:**
- 5 Modal components
- 5 UI components
- 3 Layout components
- 2 Sidebar components
- 2 Session/Project selectors
- 3 Task components
- 1 Media component
- 2 Form components
- 3 Data models (Project, Session, Task)

**9 Type Aliases:**
- SessionStatus, TaskStatus, TaskPriority
- TabName, Position
- ButtonVariant, ButtonSize

### Documentation (1,449 Lines)

1. **Type Definition File** (463 lines)
   - Fully documented interfaces
   - JSDoc comments for each type
   - Organized by category

2. **Summary** (234 lines)
   - Overview of all types
   - Benefits and usage
   - Pattern analysis

3. **Usage Guide** (469 lines)
   - Practical code examples
   - Component-specific patterns
   - Advanced usage scenarios

4. **Index** (283 lines)
   - Navigation guide
   - Integration checklist
   - Implementation strategy

## Getting Started (5 Minutes)

### 1. Review Main Types
```bash
cat src/types/components.d.ts | head -100
```

### 2. Read Summary
```bash
# Overview of all types organized by category
cat COMPONENT_TYPES_SUMMARY.md
```

### 3. Study Examples
```bash
# Practical examples for each component type
cat COMPONENT_TYPES_USAGE_GUIDE.md
```

### 4. Check Integration
```bash
# Integration steps and checklists
cat COMPONENT_TYPES_INDEX.md
```

## Common Patterns

### Simple Component Type
```typescript
import type { ButtonProps } from '@/types/components';

function MyButton(props: ButtonProps) {
  return <button {...props} />;
}
```

### Modal Component Type
```typescript
import type { ConfirmationModalProps } from '@/types/components';

function ConfirmDialog(props: ConfirmationModalProps) {
  if (!props.confirmAction) return null;
  return (
    <div>
      <p>{props.confirmAction.message}</p>
      <button onClick={props.onConfirm}>OK</button>
      <button onClick={props.onCancel}>Cancel</button>
    </div>
  );
}
```

### Data Model Type
```typescript
import type { Project, Session } from '@/types/components';

const [projects, setProjects] = useState<Project[]>([]);
const [activeSession, setActiveSession] = useState<Session | null>(null);
```

## Key Components Covered

### Modals (5)
- Confirmation for git operations
- CLI authentication
- File overwrite confirmation
- Version upgrade notification
- Project deletion confirmation

### UI Elements (5)
- Button with variants
- Input field
- Badge/tag
- Tooltip with positioning
- Progress indicator

### Layout (3)
- Protected route wrapper
- Error boundary
- Tab navigation

### Complex Components
- **ProjectItem** - 42 props for comprehensive project management
- **SessionItem** - 28 props for session handling
- **TabNavigation** - Tab switching with split view support

### Task Management (3)
- Task header with editing
- Subtask list display
- Todo item rendering

## File Statistics

| File | Lines | Size | Content |
|------|-------|------|---------|
| components.d.ts | 463 | 11 KB | Type definitions |
| SUMMARY.md | 234 | 7.5 KB | Overview |
| USAGE_GUIDE.md | 469 | 10 KB | Examples |
| INDEX.md | 283 | 7.1 KB | Navigation |

**Total:** 1,449 lines of documentation

## Data Models

### Project
- name, displayName, path, isFavorite
- sessions, cursorSessions, codexSessions
- tasksEnabled

### Session
- id, name, summary
- __provider (claude/cursor/codex)
- createdAt, messageCount, status

### Task
- id, title, description
- status (6 states), priority (3 levels)
- parentId for subtasks

## Type Aliases

```typescript
type SessionStatus = 'running' | 'waiting_input' | 'idle' | 'completed' | 'error'
type TaskStatus = 'todo' | 'in-progress' | 'review' | 'done' | 'deferred' | 'cancelled'
type TaskPriority = 'high' | 'medium' | 'low'
type TabName = 'chat' | 'cli' | 'files' | 'git' | 'tasks'
type Position = 'top' | 'bottom' | 'left' | 'right'
type ButtonVariant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link'
type ButtonSize = 'default' | 'sm' | 'lg' | 'icon'
```

## Integration Steps

1. **Setup** - Update `tsconfig.json` with path alias
2. **Import** - Use `import type { Component } from '@/types/components'`
3. **Implement** - Apply types to component props
4. **Validate** - Run TypeScript compiler for type checking
5. **Extend** - Add new types as components grow

## Benefits

✓ **Type Safety** - Compile-time error checking
✓ **IDE Support** - Better autocomplete and IntelliSense
✓ **Documentation** - Self-documenting code
✓ **Refactoring** - Type changes propagate everywhere
✓ **Maintainability** - Single source of truth
✓ **Developer Experience** - Faster development with type hints

## Advanced Features

### Discriminated Unions
```typescript
type: 'discard' | 'delete' | 'commit' | 'pull' | 'publish' | 'push'
```

### Multi-Provider Support
```typescript
__provider: 'claude' | 'cursor' | 'codex'
```

### Callback Functions
```typescript
onSessionClick: (session: Session, projectName: string) => void
```

### Optional Props with Defaults
```typescript
position?: 'top' | 'bottom' | 'left' | 'right'
delay?: number
```

## Next Steps

1. Review `/src/types/components.d.ts`
2. Study `COMPONENT_TYPES_USAGE_GUIDE.md` for examples
3. Update components to use these types
4. Configure TypeScript in your IDE
5. Establish team standards
6. Consider runtime validation (Zod, io-ts)

## Team Recommendations

### For New Features
Use type definitions from this file immediately

### For Existing Components
Gradually migrate to use types, starting with:
1. Components in development
2. Public/exported components
3. High-touch components (used in many places)

### For Type Extensions
Add new component types to `components.d.ts` as you create components

## Questions?

- Check the relevant documentation file
- Review COMPONENT_TYPES_USAGE_GUIDE.md for examples
- See COMPONENT_TYPES_INDEX.md for troubleshooting
- Look at existing component implementations

---

**Created:** February 8, 2026
**Total Type Definitions:** 33
**Total Documentation:** 1,449 lines
**Files:** 4 (1 types file + 3 documentation files)

