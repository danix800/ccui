# JSX to TSX Migration Scripts

## Overview

This directory contains Python scripts to automate the migration of React JSX components to TypeScript TSX with proper type definitions.

## Scripts

### 1. `migrate-jsx-to-tsx.py`
The core migration script that handles the transformation of individual JSX files to TSX.

**Features:**
- Automatic prop type inference based on naming patterns
- Interface generation for component props
- React.FC typing for components
- Support for callback signatures
- Type imports for project-specific types (Session, Project, Message, etc.)
- Backup creation before migration
- Comprehensive logging

**Usage:**
```bash
# Migrate a single file
python3 migrate-jsx-to-tsx.py --file src/components/MyComponent.jsx

# Migrate entire directory
python3 migrate-jsx-to-tsx.py src/features

# Dry run (no changes)
python3 migrate-jsx-to-tsx.py --dry-run src/features

# Skip backup creation
python3 migrate-jsx-to-tsx.py --no-backup src/features
```

### 2. `run-jsx-migration.py`
Orchestration script that runs the migration in organized phases.

**Migration Phases:**
1. **Phase 1**: Settings Components (43 files)
2. **Phase 2**: Git Components (8 files)
3. **Phase 3**: TaskMaster Components (19 files)
4. **Phase 4**: Chat Components - Part 1 (20 files)
5. **Phase 5**: Chat Components - Part 2 (12 files)
6. **Phase 6**: Shared Components (0 files)
7. **Phase 7**: Main Components (15 files)
8. **Phase 8**: Remaining Main Components (0 files)

**Total Files**: 117 JSX files

**Usage:**
```bash
# Show migration phase information
python3 run-jsx-migration.py --info

# Run all phases (dry run)
python3 run-jsx-migration.py --dry-run

# Run specific phase
python3 run-jsx-migration.py --phase 1

# Continue from specific phase
python3 run-jsx-migration.py --continue-from 3

# Run actual migration (creates backups)
python3 run-jsx-migration.py
```

### 3. `test-jsx-migration.py`
Test script to verify the migration works correctly with sample components.

**Usage:**
```bash
python3 test-jsx-migration.py
```

## Type Inference Rules

The migration script uses intelligent type inference based on:

### Naming Patterns
- `is*`, `has*`, `show*` → `boolean`
- `on*`, `handle*` → callback functions
- `*Count`, `*Index`, `*Size` → `number`
- `*Id`, `*Name`, `*Title` → `string`
- `*List`, `*Items` → `any[]`
- `session*`, `project*` → project-specific types

### Callback Signatures
- `onClick` → `(event: React.MouseEvent) => void`
- `onChange` → `(value: any) => void`
- `onSubmit` → `(event: React.FormEvent) => void`
- `setProvider` → `(provider: string) => void`

### Usage Analysis
The script analyzes how props are used in the component to infer types:
- Conditional usage (`if (prop)`) → `boolean`
- Array methods (`.map`, `.filter`) → `any[]`
- String methods (`.toLowerCase`) → `string`
- Math operations → `number`

## Example Transformation

**Before (JSX):**
```jsx
import React from 'react';

function MyComponent({
  title,
  count,
  isActive,
  onSave,
  session,
  children
}) {
  return (
    <div>
      <h1>{title}</h1>
      <p>Count: {count}</p>
      {isActive && <span>Active</span>}
      <button onClick={onSave}>Save</button>
      {children}
    </div>
  );
}

export default MyComponent;
```

**After (TSX):**
```tsx
import React from 'react';
import type { Session } from '../../../../types';

interface MyComponentProps {
  title: string;
  count: number;
  isActive: boolean;
  onSave: () => void;
  session: Session;
  children: React.ReactNode;
}

const MyComponent: React.FC<MyComponentProps> = ({
  title,
  count,
  isActive,
  onSave,
  session,
  children
}) => {
  return (
    <div>
      <h1>{title}</h1>
      <p>Count: {count}</p>
      {isActive && <span>Active</span>}
      <button onClick={onSave}>Save</button>
      {children}
    </div>
  );
};

export default MyComponent;
```

## Migration Workflow

### Recommended Approach

1. **Backup your work**
   ```bash
   git add -A
   git commit -m "Backup before JSX to TSX migration"
   ```

2. **Run dry run to preview changes**
   ```bash
   python3 run-jsx-migration.py --dry-run
   ```

3. **Migrate phase by phase**
   ```bash
   # Start with Phase 1 (Settings Components)
   python3 run-jsx-migration.py --phase 1

   # Test the application
   npm run dev

   # If successful, continue with next phase
   python3 run-jsx-migration.py --phase 2
   ```

4. **Or migrate all at once**
   ```bash
   python3 run-jsx-migration.py
   ```

5. **Review and fix TypeScript errors**
   ```bash
   npm run type-check
   ```

6. **Commit the changes**
   ```bash
   git add -A
   git commit -m "feat: migrate JSX components to TSX with TypeScript typing"
   ```

## Progress Tracking

The migration runner saves progress to `.migration-progress.json`:
```json
{
  "phase_1": {
    "status": "completed",
    "timestamp": "2026-02-08T10:30:00"
  }
}
```

## Backup Files

By default, the migration script creates `.jsx.backup` files before transformation. These can be removed after verifying the migration:

```bash
# Remove all backup files
find src -name "*.jsx.backup" -delete
```

## Troubleshooting

### Common Issues

1. **Type inference incorrect**
   - Manually edit the generated interface in the TSX file
   - The script uses `any` as fallback for uncertain types

2. **Missing type imports**
   - Add necessary imports to the TSX file
   - Update the type patterns in the migration script

3. **Component not recognized**
   - Ensure the component follows standard React patterns
   - Check the function/const declaration format

### Log Files

Migration logs are saved with timestamps:
- `jsx-migration-YYYYMMDD_HHMMSS.log`
- `jsx-to-tsx-migration.log` (main migration log)

## Notes

- The migration script preserves all component logic and JSX
- Only adds TypeScript types and interfaces
- Maintains backward compatibility
- Creates backups by default
- Supports both function and arrow function components
- Handles forward refs and React.memo

## Requirements

- Python 3.8+
- No external Python dependencies
- Node.js project with TypeScript configuration

## License

Internal project tool - part of Claude Code UI