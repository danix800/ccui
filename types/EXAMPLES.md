# Type Usage Examples

Practical examples of using the domain types across the Claude Code UI codebase.

## Table of Contents

1. [Session Management](#session-management)
2. [Message Handling](#message-handling)
3. [Task Orchestration](#task-orchestration)
4. [Master Messages](#master-messages)
5. [Search & Indexing](#search--indexing)
6. [API Responses](#api-responses)
7. [React Components](#react-components)
8. [State Management](#state-management)

---

## Session Management

### Creating a Session

```typescript
import type { Session, SessionMetadata, PermissionPolicy } from '@/types';

function createSessionMetadata(
  sessionId: string,
  projectPath: string,
  model: string
): SessionMetadata {
  const policy: PermissionPolicy = {
    mode: 'normal',
    allowFileOperations: true,
    allowToolExecution: true
  };

  return {
    session_id: sessionId,
    project_path: projectPath,
    permission_policy: policy,
    model: model,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}
```

### Retrieving Session from Repository

```typescript
import SessionRepository from '@server/repositories/session-repository.js';
import type { Session } from '@/types';

async function getActiveSession(sessionId: string): Promise<Session | null> {
  const metadata = await SessionRepository.findById(sessionId);
  
  if (!metadata) {
    return null;
  }

  return {
    ...metadata,
    status: 'active',
    messageCount: 0
  };
}
```

### Updating Session Permission Policy

```typescript
import SessionRepository from '@server/repositories/session-repository.js';
import type { PermissionPolicy } from '@/types';

async function updateSessionPermissions(
  sessionId: string,
  policy: PermissionPolicy
): Promise<boolean> {
  return SessionRepository.update(sessionId, {
    permission_policy: policy
  });
}
```

---

## Message Handling

### Indexing a Message

```typescript
import MessageRepository from '@server/repositories/message-repository.js';
import type { Message } from '@/types';

async function indexChatMessage(
  sessionId: string,
  projectPath: string,
  message: Message
): Promise<void> {
  const result = await MessageRepository.create({
    sessionId,
    projectPath,
    message
  });

  console.log(`Indexed message ${result.messageId}`);
}
```

### Structured Message with Tool Calls

```typescript
import type { Message, ContentBlock, ToolCall } from '@/types';

const toolUse: ToolCall = {
  id: 'tool_call_123',
  type: 'tool_use',
  name: 'bash',
  input: {
    command: 'ls -la /src'
  },
  result: 'total 42\ndrwxr-xr-x ...',
  isError: false
};

const message: Message = {
  id: 'msg_456',
  session_id: 'sess_123',
  project_path: '/path/to/project',
  role: 'assistant',
  content: [
    {
      type: 'text',
      text: 'I found the source files. Here is the directory listing:'
    },
    {
      type: 'tool_use',
      id: 'tool_call_123',
      name: 'bash',
      input: { command: 'ls -la /src' }
    }
  ],
  tool_calls: [toolUse],
  created_at: new Date().toISOString()
};
```

### Searching Messages

```typescript
import MessageRepository from '@server/repositories/message-repository.js';
import type { SearchOptions, SearchResult } from '@/types';

async function searchProjectMessages(
  projectPath: string,
  query: string
): Promise<SearchResult> {
  const options: SearchOptions = {
    projectPath,
    limit: 50,
    offset: 0
  };

  return MessageRepository.search(query, options);
}
```

### Message Statistics

```typescript
import MessageRepository from '@server/repositories/message-repository.js';
import type { IndexStatistics } from '@/types';

async function getIndexingStats(): Promise<IndexStatistics> {
  return MessageRepository.getStats();
}
```

---

## Task Orchestration

### Creating a Task

```typescript
import OrchestrationRepository from '@server/repositories/orchestration-repository.js';
import type { OrchestrationTask, TaskRequest, Priority } from '@/types';
import { v4 as uuidv4 } from 'uuid';

async function createRefactoringTask(
  title: string,
  subtasks: string[]
): Promise<OrchestrationTask> {
  const taskId = uuidv4();
  
  const taskRequest: TaskRequest = {
    id: taskId,
    title: title,
    description: `Refactor: ${title}`,
    priority: 'high' as Priority,
    phase: 1,
    dependsOn: [],
    assignedProjectPath: '/path/to/project'
  };

  return OrchestrationRepository.create({
    id: taskRequest.id,
    title: taskRequest.title,
    options: {
      description: taskRequest.description,
      priority: taskRequest.priority,
      phase: taskRequest.phase,
      assignedProjectPath: taskRequest.assignedProjectPath
    }
  });
}
```

### Task Hierarchy with Dependencies

```typescript
import OrchestrationRepository from '@server/repositories/orchestration-repository.js';
import type { OrchestrationTask } from '@/types';
import { v4 as uuidv4 } from 'uuid';

async function createTaskWithSubtasks(
  parentTitle: string
): Promise<void> {
  // Create parent task
  const parentId = uuidv4();
  const parentTask: OrchestrationTask = {
    id: parentId,
    title: parentTitle,
    status: 'pending',
    priority: 'high',
    phase: 1,
    created_at: new Date().toISOString()
  };

  await OrchestrationRepository.create({
    id: parentTask.id,
    title: parentTask.title,
    options: {
      priority: parentTask.priority,
      phase: parentTask.phase
    }
  });

  // Create subtasks
  const subtaskIds: string[] = [];
  for (let i = 0; i < 3; i++) {
    const subtaskId = uuidv4();
    subtaskIds.push(subtaskId);

    await OrchestrationRepository.create({
      id: subtaskId,
      title: `Subtask ${i + 1}`,
      options: {
        parentId: parentId,
        priority: 'normal',
        phase: 1,
        dependsOn: i > 0 ? [subtaskIds[i - 1]] : []
      }
    });
  }
}
```

### Checking Task Dependencies

```typescript
import OrchestrationRepository from '@server/repositories/orchestration-repository.js';

async function canExecuteTask(taskId: string): Promise<boolean> {
  return OrchestrationRepository.areDependenciesMet(taskId);
}

async function getReadyTasks(phase: number) {
  return OrchestrationRepository.findReady({ phase });
}
```

### Updating Task Status

```typescript
import OrchestrationRepository from '@server/repositories/orchestration-repository.js';
import type { TaskStatus } from '@/types';

async function completeTask(
  taskId: string,
  result: Record<string, any>
): Promise<boolean> {
  return OrchestrationRepository.update(taskId, {
    status: 'completed' as TaskStatus,
    result: result
  });
}

async function failTask(
  taskId: string,
  error: string
): Promise<boolean> {
  return OrchestrationRepository.update(taskId, {
    status: 'failed' as TaskStatus,
    error: error
  });
}
```

---

## Master Messages

### Child Session Reporting Issue

```typescript
import MasterMessagesRepository from '@server/repositories/master-messages-repository.js';
import type { MasterMessage, MasterMessageType, Priority } from '@/types';

async function reportIssueToMaster(
  sessionId: string,
  projectPath: string,
  issue: string
): Promise<MasterMessage> {
  return MasterMessagesRepository.create({
    fromSessionId: sessionId,
    fromProjectPath: projectPath,
    type: 'issue_found' as MasterMessageType,
    summary: issue,
    options: {
      priority: 'high' as Priority,
      details: {
        timestamp: new Date().toISOString(),
        sessionId: sessionId,
        details: issue
      }
    }
  });
}
```

### AI Master Processing Messages

```typescript
import MasterMessagesRepository from '@server/repositories/master-messages-repository.js';
import type { MasterMessage } from '@/types';

async function processPendingMessages(
  masterSessionId: string
): Promise<void> {
  // Get pending messages
  const pendingMessages = await MasterMessagesRepository.findPending({
    limit: 10
  });

  for (const msg of pendingMessages) {
    // Mark as processing
    await MasterMessagesRepository.markProcessing(msg.id!, masterSessionId);

    try {
      // Process the message
      const response = await handleMasterMessage(msg);

      // Mark as handled
      await MasterMessagesRepository.markHandled(
        msg.id!,
        masterSessionId,
        response
      );
    } catch (error) {
      // Mark as dismissed on error
      await MasterMessagesRepository.dismiss(
        msg.id!,
        masterSessionId,
        `Error: ${error.message}`
      );
    }
  }
}

async function handleMasterMessage(msg: MasterMessage): Promise<string> {
  // Implementation depends on message type
  switch (msg.type) {
    case 'issue_found':
      return `Issue acknowledged: ${msg.summary}`;
    case 'help_needed':
      return `Help dispatched to ${msg.from_session_id}`;
    case 'task_completed':
      return `Task completion recorded`;
    default:
      return `Unhandled message type: ${msg.type}`;
  }
}
```

### Message Status Workflow

```typescript
import MasterMessagesRepository from '@server/repositories/master-messages-repository.js';
import type { MessageStatus } from '@/types';

// Status transitions:
// pending → processing → handled/dismissed

async function demonstrateWorkflow(messageId: number): Promise<void> {
  const masterSessionId = 'master_session_123';

  // 1. Message created in pending status (by child session)
  // (already in DB)

  // 2. Mark as processing (AI Master starts handling)
  await MasterMessagesRepository.markProcessing(messageId, masterSessionId);

  // 3. Do work...
  await new Promise(resolve => setTimeout(resolve, 1000));

  // 4. Mark as handled (or dismissed)
  const response = 'Issue resolved by running refactor script';
  await MasterMessagesRepository.markHandled(
    messageId,
    masterSessionId,
    response
  );
}
```

---

## Search & Indexing

### Full-Text Search with Filters

```typescript
import MessageRepository from '@server/repositories/message-repository.js';
import type { SearchOptions, SearchResult } from '@/types';

async function findRefactoringNotes(
  projectPath: string,
  sessionId?: string
): Promise<SearchResult> {
  const options: SearchOptions = {
    projectPath,
    sessionId,
    role: 'assistant',
    limit: 100,
    offset: 0
  };

  return MessageRepository.search(
    'refactor OR refactoring OR restructure',
    options
  );
}
```

### Batch Indexing JSONL Messages

```typescript
import MessageRepository from '@server/repositories/message-repository.js';
import type { Message } from '@/types';
import fs from 'fs';

async function indexSessionFromJSONL(
  sessionPath: string,
  sessionId: string,
  projectPath: string
): Promise<number> {
  const jsonlPath = `${sessionPath}/messages.jsonl`;
  
  const messages: Message[] = [];
  const fileContent = fs.readFileSync(jsonlPath, 'utf-8');
  
  for (const line of fileContent.split('\n')) {
    if (line.trim()) {
      try {
        const msg = JSON.parse(line);
        messages.push({
          ...msg,
          session_id: sessionId,
          project_path: projectPath
        });
      } catch (e) {
        console.error('Failed to parse message:', e);
      }
    }
  }

  return MessageRepository.indexBatch(sessionId, projectPath, messages);
}
```

### Index Status Tracking

```typescript
import MessageRepository from '@server/repositories/message-repository.js';
import type { IndexStatus } from '@/types';

async function trackIndexingProgress(
  projectPath: string,
  sessionId: string
): Promise<IndexStatus | null> {
  const status = await MessageRepository.getIndexStatus(projectPath, sessionId);
  
  if (status) {
    console.log(`Indexed ${status.message_count} messages`);
    console.log(`Status: ${status.status}`);
  }

  return status;
}
```

---

## API Responses

### Building Typed API Response

```typescript
import type { APIResponse, PaginatedResponse, Session } from '@/types';
import express, { Response } from 'express';

function sendSessionResponse(
  res: Response,
  session: Session
): void {
  const response: APIResponse<Session> = {
    success: true,
    data: session,
    message: 'Session retrieved successfully'
  };

  res.json(response);
}

function sendSessionListResponse(
  res: Response,
  sessions: Session[],
  total: number,
  limit: number,
  offset: number
): void {
  const response: PaginatedResponse<Session> = {
    success: true,
    data: sessions,
    total,
    limit,
    offset
  };

  res.json(response);
}

function sendErrorResponse(
  res: Response,
  statusCode: number,
  error: string
): void {
  const response: APIResponse = {
    success: false,
    error: error
  };

  res.status(statusCode).json(response);
}
```

### Express Route with Types

```typescript
import express, { Request, Response } from 'express';
import SessionRepository from '@server/repositories/session-repository.js';
import type { APIResponse, Session, QueryOptions } from '@/types';

const router = express.Router();

router.get('/sessions', async (req: Request, res: Response) => {
  try {
    const { projectPath, limit = 50, offset = 0 } = req.query;

    if (!projectPath) {
      return res.status(400).json({
        success: false,
        error: 'projectPath is required'
      } as APIResponse);
    }

    const options: QueryOptions = {
      projectPath: projectPath as string,
      limit: parseInt(limit as string) || 50,
      offset: parseInt(offset as string) || 0
    };

    const sessions = await SessionRepository.findAll(options);
    const count = await SessionRepository.count({ projectPath: projectPath as string });

    res.json({
      success: true,
      data: sessions,
      total: count,
      limit: options.limit,
      offset: options.offset
    } as APIResponse);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: (error as Error).message
    } as APIResponse);
  }
});

export default router;
```

---

## React Components

### Session Provider with Types

```typescript
import React, { createContext, useContext, useState, ReactNode } from 'react';
import type { Session, AsyncState } from '@/types';

interface SessionContextType {
  currentSession: Session | null;
  setCurrentSession: (session: Session | null) => void;
  sessionState: AsyncState<Session>;
}

const SessionContext = createContext<SessionContextType | undefined>(undefined);

interface SessionProviderProps {
  children: ReactNode;
}

export function SessionProvider({ children }: SessionProviderProps) {
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [sessionState, setSessionState] = useState<AsyncState<Session>>({
    data: null,
    loading: false,
    error: null
  });

  const value: SessionContextType = {
    currentSession,
    setCurrentSession,
    sessionState
  };

  return (
    <SessionContext.Provider value={value}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextType {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('useSession must be used within SessionProvider');
  }
  return context;
}
```

### Message Display Component

```typescript
import React from 'react';
import type { Message, ToolCall } from '@/types';

interface MessageItemProps {
  message: Message;
}

export function MessageItem({ message }: MessageItemProps) {
  const isAssistant = message.role === 'assistant';

  return (
    <div className={`message ${isAssistant ? 'assistant' : 'user'}`}>
      <div className="message-role">{message.role}</div>
      
      <div className="message-content">
        {typeof message.content === 'string' ? (
          <p>{message.content}</p>
        ) : (
          message.content.map((block, idx) => (
            <div key={idx} className={`content-block ${block.type}`}>
              {block.type === 'text' && <p>{block.text}</p>}
              {block.type === 'tool_use' && (
                <ToolUseBlock toolUse={block} />
              )}
            </div>
          ))
        )}
      </div>

      {message.tool_calls && message.tool_calls.length > 0 && (
        <div className="tool-calls">
          <h4>Tool Calls</h4>
          {message.tool_calls.map((tc: ToolCall) => (
            <ToolCallResult key={tc.id} toolCall={tc} />
          ))}
        </div>
      )}

      <div className="message-time">
        {new Date(message.created_at).toLocaleTimeString()}
      </div>
    </div>
  );
}

function ToolCallResult({ toolCall }: { toolCall: ToolCall }) {
  return (
    <div className={`tool-call ${toolCall.isError ? 'error' : 'success'}`}>
      <div className="tool-name">{toolCall.name}</div>
      {toolCall.result && (
        <pre className="tool-result">{toolCall.result}</pre>
      )}
    </div>
  );
}
```

### Task List Component

```typescript
import React, { useEffect, useState } from 'react';
import type { OrchestrationTask, TaskStatus } from '@/types';

interface TaskListProps {
  tasks: OrchestrationTask[];
  onTaskClick: (task: OrchestrationTask) => void;
}

export function TaskList({ tasks, onTaskClick }: TaskListProps) {
  const getStatusBadgeClass = (status: TaskStatus | string) => {
    const statusMap: Record<string, string> = {
      'pending': 'badge-warning',
      'in_progress': 'badge-info',
      'completed': 'badge-success',
      'failed': 'badge-danger',
      'cancelled': 'badge-secondary'
    };
    return statusMap[status] || 'badge-default';
  };

  const getPriorityColor = (priority: string) => {
    const colors: Record<string, string> = {
      'low': '#gray',
      'normal': '#blue',
      'high': '#orange',
      'urgent': '#red'
    };
    return colors[priority] || '#gray';
  };

  return (
    <div className="task-list">
      {tasks.map((task) => (
        <div
          key={task.id}
          className="task-item"
          onClick={() => onTaskClick(task)}
        >
          <div className="task-header">
            <h3>{task.title}</h3>
            <div className="task-badges">
              <span className={`badge ${getStatusBadgeClass(task.status)}`}>
                {task.status}
              </span>
              <span
                className="badge priority"
                style={{ backgroundColor: getPriorityColor(task.priority as string) }}
              >
                {task.priority}
              </span>
            </div>
          </div>

          {task.description && (
            <p className="task-description">{task.description}</p>
          )}

          <div className="task-meta">
            <span>Phase {task.phase}</span>
            {task.depends_on && task.depends_on.length > 0 && (
              <span>Depends on {task.depends_on.length} task(s)</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
```

---

## State Management

### Redux with Types

```typescript
import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { Session, Message, Project } from '@/types';

interface ChatState {
  projects: Project[];
  currentProject: Project | null;
  sessions: Session[];
  currentSession: Session | null;
  messages: Message[];
  loading: boolean;
  error: string | null;
}

const initialState: ChatState = {
  projects: [],
  currentProject: null,
  sessions: [],
  currentSession: null,
  messages: [],
  loading: false,
  error: null
};

const chatSlice = createSlice({
  name: 'chat',
  initialState,
  reducers: {
    setProjects: (state, action: PayloadAction<Project[]>) => {
      state.projects = action.payload;
    },
    setCurrentProject: (state, action: PayloadAction<Project | null>) => {
      state.currentProject = action.payload;
    },
    setCurrentSession: (state, action: PayloadAction<Session | null>) => {
      state.currentSession = action.payload;
    },
    addMessage: (state, action: PayloadAction<Message>) => {
      state.messages.push(action.payload);
    },
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.loading = action.payload;
    },
    setError: (state, action: PayloadAction<string | null>) => {
      state.error = action.payload;
    }
  }
});

export default chatSlice.reducer;
export const {
  setProjects,
  setCurrentProject,
  setCurrentSession,
  addMessage,
  setLoading,
  setError
} = chatSlice.actions;
```

### Zustand Store with Types

```typescript
import { create } from 'zustand';
import type { Session, Message, Project, AsyncState } from '@/types';

interface ChatStore {
  // State
  projects: Project[];
  currentProject: Project | null;
  currentSession: Session | null;
  messages: Message[];
  loading: boolean;
  error: string | null;

  // Actions
  setProjects: (projects: Project[]) => void;
  setCurrentProject: (project: Project | null) => void;
  setCurrentSession: (session: Session | null) => void;
  addMessage: (message: Message) => void;
  clearMessages: () => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
}

export const useChatStore = create<ChatStore>((set) => ({
  projects: [],
  currentProject: null,
  currentSession: null,
  messages: [],
  loading: false,
  error: null,

  setProjects: (projects) => set({ projects }),
  setCurrentProject: (currentProject) => set({ currentProject }),
  setCurrentSession: (currentSession) => set({ currentSession }),
  addMessage: (message) =>
    set((state) => ({ messages: [...state.messages, message] })),
  clearMessages: () => set({ messages: [] }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error })
}));
```

---

## Best Practices

### Type Safety Checklist

- Always use `type` imports: `import type { Session } from '@/types'`
- Import enums as values when needed: `import { TaskStatus } from '@/types'`
- Use `type` for complex objects, values for enums
- Provide default values matching type definitions
- Document expected invariants (e.g., "requires non-empty array")
- Validate at API boundaries

### Common Patterns

```typescript
// Pattern 1: Type guard
function isSession(value: unknown): value is Session {
  return (
    typeof value === 'object' &&
    value !== null &&
    'session_id' in value &&
    'project_path' in value
  );
}

// Pattern 2: Partial updates
async function updateSession(
  sessionId: string,
  updates: Partial<Session>
): Promise<void> {
  // Implementation
}

// Pattern 3: Type-safe enums
type TaskStatusValue = keyof typeof TaskStatus;
function isValidTaskStatus(value: string): value is TaskStatusValue {
  return value in TaskStatus;
}

// Pattern 4: Generic repository pattern
interface Repository<T> {
  findById(id: string): Promise<T | null>;
  findAll(options?: QueryOptions): Promise<T[]>;
  create(data: Partial<T>): Promise<T>;
  update(id: string, data: Partial<T>): Promise<boolean>;
  delete(id: string): Promise<boolean>;
}
```

