# Component Types Usage Guide

A practical guide on how to use the type definitions from `/src/types/components.d.ts`

---

## Quick Start

### Step 1: Import Types in Your Component

```typescript
import type { 
  ButtonProps, 
  ConfirmationModalProps,
  ProjectItemProps 
} from '@/types/components';
```

### Step 2: Use Types for Function Parameters

```typescript
function MyButton(props: ButtonProps) {
  return <button {...props} />;
}

function ConfirmDelete(props: ConfirmationModalProps) {
  return (
    <div>
      <p>{props.confirmAction?.message}</p>
      <button onClick={props.onConfirm}>Confirm</button>
      <button onClick={props.onCancel}>Cancel</button>
    </div>
  );
}
```

---

## Component-Specific Examples

### Modal Components

#### ConfirmationModal
```typescript
import type { ConfirmationModalProps } from '@/types/components';

function GitOperationConfirm(props: ConfirmationModalProps) {
  if (!props.confirmAction) return null;
  
  return (
    <div className="modal">
      <h3>{props.confirmAction.type}</h3>
      <p>{props.confirmAction.message}</p>
      <button onClick={props.onConfirm}>Confirm</button>
      <button onClick={props.onCancel}>Cancel</button>
    </div>
  );
}

// Usage
<ConfirmationModal
  confirmAction={{
    type: 'commit',
    message: 'Commit these changes?'
  }}
  onConfirm={handleCommit}
  onCancel={handleCancel}
/>
```

#### LoginModal
```typescript
import type { LoginModalProps } from '@/types/components';

function AuthFlow(props: LoginModalProps) {
  return (
    <LoginModal
      isOpen={true}
      provider="claude"
      project={{
        name: 'my-project',
        path: '/path/to/project'
      }}
      onComplete={(exitCode) => {
        if (exitCode === 0) {
          console.log('Auth successful');
        }
      }}
      onClose={() => setShowLogin(false)}
    />
  );
}
```

### UI Components

#### Button with Types
```typescript
import type { ButtonProps } from '@/types/components';

function ActionButtons() {
  const buttonConfig: ButtonProps = {
    variant: 'destructive',
    size: 'lg',
    disabled: isLoading,
    onClick: handleDelete,
    children: 'Delete'
  };

  return <button {...buttonConfig} />;
}
```

#### Tooltip
```typescript
import type { TooltipProps } from '@/types/components';

const tooltipProps: TooltipProps = {
  children: <button>Hover me</button>,
  content: 'This is helpful text',
  position: 'bottom',
  delay: 200
};

return <Tooltip {...tooltipProps} />;
```

### Complex Components

#### ProjectItem
```typescript
import type { ProjectItemProps } from '@/types/components';

function ProjectList(props: { project: Project }) {
  const projectItemProps: ProjectItemProps = {
    project: props.project,
    isExpanded: expandedProjects.includes(props.project.name),
    isSelected: selectedProject?.name === props.project.name,
    isStarred: starredProjects.includes(props.project.name),
    isDeleting: deletingProject === props.project.name,
    editingProject: editingProject?.name === props.project.name ? props.project.name : null,
    editingName: editingProjectName,
    // ... rest of props
    onToggleProject: (name) => toggleProject(name),
    onProjectSelect: (project) => selectProject(project),
    onSessionClick: (session, projectName) => selectSession(session, projectName),
    // ... rest of callbacks
  };

  return <ProjectItem {...projectItemProps} />;
}
```

### Task Components

#### Task Display with Types
```typescript
import type { TaskHeaderProps, SubtaskListProps } from '@/types/components';

function TaskDetail() {
  const [task, setTask] = useState<Task>({
    id: 1,
    title: 'Implement feature',
    status: 'in-progress',
    priority: 'high'
  });

  const taskHeaderProps: TaskHeaderProps = {
    task,
    editMode: isEditing,
    editedTask: editedTask,
    isSaving: false,
    onEdit: (updatedTask) => setEditedTask(updatedTask),
    onSave: handleSaveTask,
    onCancelEdit: () => setIsEditing(false),
    onClose: () => setShowDetail(false)
  };

  return (
    <>
      <TaskHeader {...taskHeaderProps} />
      {task.subtasks && <SubtaskList subtasks={task.subtasks} />}
    </>
  );
}
```

---

## Data Types Usage

### Using Project Type
```typescript
import type { Project } from '@/types/components';

const project: Project = {
  name: 'my-project',
  displayName: 'My Project',
  path: '/home/user/projects/my-project',
  isFavorite: true,
  sessions: [],
  tasksEnabled: true
};

// In state
const [projects, setProjects] = useState<Project[]>([]);
const [selectedProject, setSelectedProject] = useState<Project | null>(null);
```

### Using Session Type
```typescript
import type { Session } from '@/types/components';

const session: Session = {
  id: 'sess-123',
  name: 'Feature development',
  summary: 'Implementing user auth',
  __provider: 'claude',
  createdAt: new Date().toISOString(),
  messageCount: 42,
  status: 'running'
};

// In state
const [sessions, setSessions] = useState<Session[]>([]);
const [activeSession, setActiveSession] = useState<Session | null>(null);
```

### Using Task Type
```typescript
import type { Task } from '@/types/components';

const task: Task = {
  id: 1,
  title: 'Fix bug in authentication',
  description: 'Users cannot login with special characters',
  status: 'in-progress',
  priority: 'high',
  parentId: undefined,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
};

// In state
const [tasks, setTasks] = useState<Task[]>([]);
const [selectedTask, setSelectedTask] = useState<Task | null>(null);
```

---

## Using Type Aliases

### Status Types
```typescript
import type { SessionStatus, TaskStatus, TaskPriority } from '@/types/components';

function SessionIndicator(props: { status: SessionStatus }) {
  switch (props.status) {
    case 'running':
      return <span className="text-blue">Running...</span>;
    case 'waiting_input':
      return <span className="text-yellow">Waiting for input</span>;
    case 'idle':
      return <span className="text-gray">Idle</span>;
    case 'completed':
      return <span className="text-green">Complete</span>;
    case 'error':
      return <span className="text-red">Error</span>;
  }
}

function TaskPriorityBadge(props: { priority: TaskPriority }) {
  const colors = {
    high: 'bg-red-100',
    medium: 'bg-yellow-100',
    low: 'bg-gray-100'
  };
  return <span className={colors[props.priority]}>{props.priority}</span>;
}
```

### Tab Type
```typescript
import type { TabName } from '@/types/components';

function TabNavigation(props: { activeTab: TabName; setActiveTab: (tab: TabName) => void }) {
  const tabs: TabName[] = ['chat', 'cli', 'files', 'git', 'tasks'];
  
  return (
    <div>
      {tabs.map(tab => (
        <button
          key={tab}
          onClick={() => props.setActiveTab(tab)}
          className={props.activeTab === tab ? 'active' : ''}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}
```

---

## Advanced Patterns

### Extending Component Props

```typescript
import type { ButtonProps } from '@/types/components';

export interface CustomButtonProps extends ButtonProps {
  icon?: React.ReactNode;
  badge?: number;
  loading?: boolean;
}

function CustomButton(props: CustomButtonProps) {
  const { icon, badge, loading, ...buttonProps } = props;
  
  return (
    <button {...buttonProps}>
      {loading && <Spinner />}
      {icon}
      {props.children}
      {badge && <span className="badge">{badge}</span>}
    </button>
  );
}
```

### Generic Component with Types

```typescript
import type { Project, Session, Task } from '@/types/components';

interface ItemSelectorProps<T extends Project | Session | Task> {
  items: T[];
  selectedItem: T | null;
  onSelect: (item: T) => void;
  renderLabel: (item: T) => string;
}

function ItemSelector<T extends Project | Session | Task>(props: ItemSelectorProps<T>) {
  return (
    <select onChange={(e) => {
      const selected = props.items.find(item => 
        ('name' in item ? item.name : item.id.toString()) === e.target.value
      );
      if (selected) props.onSelect(selected);
    }}>
      {props.items.map(item => (
        <option key={'name' in item ? item.name : item.id}>
          {props.renderLabel(item)}
        </option>
      ))}
    </select>
  );
}
```

### Union Types for Multiple Providers

```typescript
import type { Session } from '@/types/components';

interface ProviderSpecificSession extends Session {
  __provider: 'claude' | 'cursor' | 'codex';
}

function renderSessionUI(session: ProviderSpecificSession) {
  if (session.__provider === 'cursor') {
    return <CursorSessionUI session={session} />;
  } else if (session.__provider === 'codex') {
    return <CodexSessionUI session={session} />;
  } else {
    return <ClaudeSessionUI session={session} />;
  }
}
```

---

## Common Mistakes to Avoid

### Don't use `any`
```typescript
// BAD
function Component(props: any) {
  // No type checking
}

// GOOD
import type { ComponentProps } from '@/types/components';
function Component(props: ComponentProps) {
  // Full type checking
}
```

### Don't forget optional markers
```typescript
// BAD
interface MyProps {
  optionalProp: string;
}

// GOOD
interface MyProps {
  optionalProp?: string;
}
```

### Don't import types as values
```typescript
// BAD
import { ButtonProps } from '@/types/components';

// GOOD
import type { ButtonProps } from '@/types/components';
```

---

## Testing with Types

```typescript
import type { ProjectItemProps } from '@/types/components';

describe('ProjectItem', () => {
  it('should render project', () => {
    const props: ProjectItemProps = {
      project: { name: 'test', path: '/test' },
      isExpanded: true,
      isSelected: false,
      isStarred: false,
      isDeleting: false,
      // ... all required props
    };

    render(<ProjectItem {...props} />);
    // assertions...
  });
});
```

---

## TypeScript Configuration

Make sure your `tsconfig.json` includes:

```json
{
  "compilerOptions": {
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "types": ["react", "react-dom"],
    "baseUrl": ".",
    "paths": {
      "@/types/*": ["src/types/*"],
      "@/components/*": ["src/components/*"]
    }
  }
}
```

