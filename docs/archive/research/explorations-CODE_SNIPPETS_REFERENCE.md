---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-09
updated: 2026-02-12
archived_from: docs/explorations/CODE_SNIPPETS_REFERENCE.md
---

# Claude Code UI - Code Snippets Reference

Quick code examples for key operations in the session management system.

---

## Frontend: Sending a Message to Claude

**File**: `src/features/chat/components/ChatInput/useMessageSubmit.ts`

```typescript
const handleSubmit = useCallback(
  async (e, input, attachedImages) => {
    // 1. Prepare message
    const messageContent = input;

    // 2. Upload images if any
    let uploadedImages = [];
    if (attachedImages.length > 0) {
      const formData = new FormData();
      attachedImages.forEach((file) => formData.append('images', file));
      const response = await authenticatedFetch(
        `/api/projects/${selectedProject.name}/upload-images`,
        { method: 'POST', body: formData }
      );
      uploadedImages = (await response.json()).images;
    }

    // 3. Add to UI immediately
    setChatMessages((prev) => [
      ...prev,
      {
        type: 'user',
        content: input,
        images: uploadedImages,
        timestamp: new Date(),
      },
    ]);

    // 4. Send via WebSocket
    sendMessage({
      type: 'claude-command',
      command: messageContent,
      options: {
        projectPath: selectedProject.path,
        cwd: selectedProject.fullPath,
        sessionId: currentSessionId || 'new',
        toolsSettings: getToolsSettings(),
        permissionMode: permissionMode,
        model: claudeModel,
        images: uploadedImages,
      },
    });
  },
  [
    /* dependencies */
  ]
);
```

---

## Frontend: WebSocket Context Setup

**File**: `src/contexts/WebSocketContext.tsx`

```typescript
export const WebSocketProvider: React.FC<WebSocketProviderProps> = ({ children }) => {
  const webSocketData = useWebSocket();

  return (
    <WebSocketContext.Provider value={webSocketData}>
      {children}
    </WebSocketContext.Provider>
  );
};

// Usage in components:
const { ws, sendMessage, messages } = useWebSocketContext();
```

---

## Frontend: WebSocket Connection

**File**: `src/utils/websocket.ts`

```typescript
export function useWebSocket(): UseWebSocketReturn {
  const [ws, setWs] = useState<WebSocket | null>(null);
  const [messages, setMessages] = useState<WebSocketMessage[]>([]);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    connect();
    return () => {
      if (ws) ws.close();
    };
  }, []);

  const connect = async (): Promise<void> => {
    const token = localStorage.getItem('auth-token');
    if (!token) {
      setTimeout(() => connect(), 1000);
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;

    const websocket = new WebSocket(wsUrl);

    websocket.onopen = () => {
      setIsConnected(true);
      setWs(websocket);
    };

    websocket.onmessage = (event: MessageEvent) => {
      const data = JSON.parse(event.data);
      data._receivedAt = Date.now();
      setMessages((prev) => {
        const newMessages = [...prev, data];
        return cullMessages(newMessages);
      });
    };
  };

  const sendMessage = (message: any) => {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  };

  return { ws, sendMessage, messages, isConnected };
}
```

---

## Backend: WebSocket Handler Setup

**File**: `server/index/ws-connection-manager.ts`

```typescript
export function createWebSocketServer(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => {
    // Authenticate token
    const token = url.parse(req.url || '', true).query.token;

    if (!token || !verifyToken(token)) {
      socket.destroy();
      return;
    }

    // Upgrade to WebSocket
    wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
      wss.emit('connection', ws);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    const data = ws.url?.split('?')[0];

    if (data?.includes('chat')) {
      handleChatConnection(ws);
    } else if (data?.includes('shell')) {
      handleShellConnection(ws);
    }
  });

  return wss;
}
```

---

## Backend: Chat Message Handler

**File**: `server/index/ws-chat-handler.ts`

```typescript
export function handleChatConnection(ws: WebSocket): void {
  const connectedClients = getConnectedClients();
  connectedClients.add(ws);

  const writer = new WebSocketWriter(ws);

  ws.on('message', async (message: Buffer | string) => {
    try {
      const data = JSON.parse(message.toString());

      if (data.type === 'claude-command') {
        await handleClaudeCommand(data, writer, connectedClients);
      } else if (data.type === 'claude-permission-response') {
        handlePermissionResponse(data);
      } else if (data.type === 'abort-session') {
        await handleAbortSession(data, writer);
      }
    } catch (error) {
      writer.send({ type: 'error', error: error.message });
    }
  });

  ws.on('close', () => {
    connectedClients.delete(ws);
  });
}

async function handleClaudeCommand(data, writer, connectedClients) {
  // Broadcast user message to all clients for split-view sync
  if (data.command && data.options?.sessionId) {
    const userMessage = {
      type: 'user-message',
      sessionId: data.options.sessionId,
      content: data.command,
      timestamp: Date.now(),
    };
    connectedClients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify(userMessage));
      }
    });
  }

  // Invoke Claude SDK
  await queryClaudeSDK(data.command, data.options, writer);
}
```

---

## Backend: Query Claude SDK

**File**: `server/claude-sdk/core.ts`

```typescript
async function queryClaudeSDK(
  command: string,
  options: ClaudeOptions = {},
  ws: WebSocket
): Promise<void> {
  const { sessionId } = options;
  let capturedSessionId = sessionId;

  try {
    // 1. Map CLI options to SDK format
    const sdkOptions = mapCliOptionsToSDK(options);

    // 2. Load MCP servers
    const mcpServers = await loadMcpConfig(options.cwd);
    if (mcpServers) {
      sdkOptions.mcpServers = mcpServers;
    }

    // 3. Process images
    const imageResult = await handleImages(command, options.images, options.cwd, options.sessionId);

    // 4. Create canUseTool callback for permissions
    sdkOptions.canUseTool = createCanUseToolCallback({
      sdkOptions,
      options,
      ws,
      getSessionId: () => capturedSessionId,
    });

    // 5. Create Query instance
    const queryInstance = createRegularQuery({
      finalCommand: imageResult.modifiedCommand,
      imageContentBlocks: imageResult.imageContentBlocks,
      sdkOptions,
    });

    // 6. Track session
    addSession(
      capturedSessionId,
      queryInstance,
      [],
      null,
      options.cwd,
      command,
      options.permissionPolicy
    );

    // 7. Run message loop
    await runRegularMessageLoop({
      queryInstance,
      ws,
      options,
      finalCommand: imageResult.modifiedCommand,
      sessionId,
      capturedSessionId,
      sessionCreatedSent: false,
      tempImagePaths: [],
      tempDir: null,
    });
  } catch (error) {
    sendErrorEvent(ws, error);
  }
}
```

---

## Backend: Map CLI Options to SDK

**File**: `server/claude-sdk/core.ts`

```typescript
function mapCliOptionsToSDK(options: ClaudeOptions = {}): SDKOptions {
  const sdkOptions: SDKOptions = {};

  // Working directory
  if (options.cwd) {
    sdkOptions.cwd = options.cwd;
  }

  // Load permission policy from DB if available
  if (options.sessionId) {
    const metadata = sessionMetadataDb.getSessionMetadata(options.sessionId);
    if (metadata?.permission_policy) {
      options.permissionPolicy = metadata.permission_policy;
    }
  }

  // Permission mode
  if (options.permissionPolicy?.mode === 'bypass_all') {
    sdkOptions.permissionMode = 'bypassPermissions';
  } else if (options.permissionMode && options.permissionMode !== 'default') {
    sdkOptions.permissionMode = options.permissionMode;
  }

  // Tools
  sdkOptions.allowedTools = options.toolsSettings?.allowedTools || [];
  sdkOptions.disallowedTools = options.toolsSettings?.disallowedTools || [];

  // Model
  sdkOptions.model = options.model || process.env.CLAUDE_DEFAULT_MODEL || 'claude-3-5-sonnet';

  // System prompt
  sdkOptions.systemPrompt = {
    type: 'preset',
    preset: 'claude_code', // Uses CLAUDE.md
  };

  // Resume session if provided
  if (options.sessionId) {
    sdkOptions.resume = options.sessionId;
  }

  return sdkOptions;
}
```

---

## Backend: Session Management

**File**: `server/claude-sdk/session-management.ts`

```typescript
const activeSessions = new Map<string, SessionData>();

export function addSession(
  sessionId: string,
  queryInstance: any,
  imagePaths: string[],
  imageDir: string | null,
  cwd: string,
  lastInput: string,
  permissionPolicy?: PermissionPolicy
): void {
  // Save permission policy to database
  if (sessionId) {
    sessionMetadataDb.saveSessionMetadata(sessionId, cwd, {
      permissionPolicy,
      model: process.env.CLAUDE_DEFAULT_MODEL || 'claude-3-5-sonnet',
    });
  }

  activeSessions.set(sessionId, {
    queryInstance,
    imagePaths,
    imageDir,
    cwd,
    lastInput,
    permissionPolicy,
  });
}

export function getSession(sessionId: string): SessionData | undefined {
  return activeSessions.get(sessionId);
}

export async function abortClaudeSDKSession(sessionId: string): Promise<boolean> {
  const session = activeSessions.get(sessionId);
  if (!session || !session.queryInstance) {
    return false;
  }

  try {
    if (session.queryInstance.abort) {
      await session.queryInstance.abort();
    }
    activeSessions.delete(sessionId);
    return true;
  } catch (error) {
    console.error('[ERROR] Failed to abort session:', error);
    return false;
  }
}
```

---

## Backend: Message Loop

**File**: `server/claude-sdk/message-loop.ts`

```typescript
export async function runRegularMessageLoop({
  queryInstance,
  ws,
  options,
  finalCommand,
  sessionId,
  capturedSessionId,
  sessionCreatedSent,
}: MessageLoopParams) {
  for await (const chunk of queryInstance) {
    // Handle different chunk types
    if (chunk.type === 'content_block_start') {
      // Initialize content block
    } else if (chunk.type === 'content_block_delta') {
      // Accumulate deltas
      if (chunk.delta.type === 'text_delta') {
        currentText += chunk.delta.text;
      }
    } else if (chunk.type === 'content_block_stop') {
      // Send accumulated content
      WebSocketWriter.send({
        type: 'message',
        role: 'assistant',
        content: currentText,
        sessionId: capturedSessionId,
      });
    } else if (chunk.type === 'message_stop') {
      // Completion
      // Save to database
      messageIndexDb.indexMessage(capturedSessionId, options.cwd, {
        id: messageId,
        role: 'assistant',
        content: currentText,
      });

      // Update session metadata
      sessionMetadataDb.saveSessionMetadata(capturedSessionId, options.cwd, {
        permissionPolicy: options.permissionPolicy,
      });

      // Send completion
      sendCompletionEvent(ws, capturedSessionId);

      // Schedule cleanup
      scheduleSessionRemoval(capturedSessionId, 5000);
    }
  }
}
```

---

## Backend: Permission Approval

**File**: `server/claude-sdk/permission-approval.ts`

```typescript
const pendingApprovals = new Map<
  string,
  {
    resolve: (response: any) => void;
    timeout: NodeJS.Timeout;
  }
>();

export function createCanUseToolCallback({ sdkOptions, options, ws, getSessionId }) {
  return async (toolName: string, input: any): Promise<ToolApprovalResponse> => {
    const sessionId = getSessionId();
    const permissionPolicy = options.permissionPolicy;

    // Check permission mode
    if (permissionPolicy?.mode === 'bypass_all') {
      return { allow: true };
    }

    if (permissionPolicy?.mode === 'auto_safe') {
      // Check if tool is safe
      const isSafe = checkToolSafety(toolName);
      if (isSafe) return { allow: true };
    }

    // Manual approval needed
    const requestId = generateRequestId();

    // Send tool-use request to UI
    ws.send(
      JSON.stringify({
        type: 'tool-use',
        toolName,
        input,
        requestId,
        sessionId,
      })
    );

    // Wait for user response
    return new Promise((resolve) => {
      const timeout = setTimeout(
        () => {
          pendingApprovals.delete(requestId);
          resolve({ allow: false }); // Auto-deny after 5 min
        },
        5 * 60 * 1000
      );

      pendingApprovals.set(requestId, { resolve, timeout });
    });
  };
}

export function resolveToolApproval(requestId: string, response: ToolApprovalResponse): void {
  const approval = pendingApprovals.get(requestId);
  if (approval) {
    clearTimeout(approval.timeout);
    approval.resolve(response);
    pendingApprovals.delete(requestId);
  }
}
```

---

## Backend: Session Metadata Operations

**File**: `server/database/sessions.ts`

```typescript
export const sessionMetadataDb = {
  saveSessionMetadata: (
    sessionId: string,
    projectPath: string,
    options: SessionSaveOptions = {}
  ) => {
    const { permissionPolicy = null, model = null } = options;
    const stmt = db.prepare(`
      INSERT INTO session_metadata (session_id, project_path, permission_policy, model)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        permission_policy = COALESCE(excluded.permission_policy, permission_policy),
        model = COALESCE(excluded.model, model),
        updated_at = CURRENT_TIMESTAMP
    `);
    stmt.run(
      sessionId,
      projectPath,
      permissionPolicy ? JSON.stringify(permissionPolicy) : null,
      model
    );
    return { sessionId, projectPath };
  },

  getPermissionPolicy: (sessionId: string): PermissionPolicy | null => {
    const row = db
      .prepare('SELECT permission_policy FROM session_metadata WHERE session_id = ?')
      .get(sessionId);

    if (row?.permission_policy) {
      return JSON.parse(row.permission_policy);
    }
    return null;
  },

  deleteSessionMetadata: (sessionId: string): boolean => {
    const result = db.prepare('DELETE FROM session_metadata WHERE session_id = ?').run(sessionId);
    return result.changes > 0;
  },
};
```

---

## Backend: Message Indexing for Search

**File**: `server/database/sessions.ts`

```typescript
export const messageIndexDb = {
  indexMessage: (sessionId: string, projectPath: string, message: Message): boolean => {
    const stmt = db.prepare(`
      INSERT INTO message_index (session_id, project_path, message_id, role, content, tool_calls, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id, message_id) DO UPDATE SET
        content = excluded.content,
        indexed_at = CURRENT_TIMESTAMP
    `);

    // Extract text from message
    let content = '';
    if (typeof message.content === 'string') {
      content = message.content;
    } else if (Array.isArray(message.content)) {
      content = message.content
        .filter((item) => item.type === 'text')
        .map((item) => item.text || '')
        .join('\n');
    }

    stmt.run(
      sessionId,
      projectPath,
      message.id,
      message.role,
      content,
      message.tool_calls ? JSON.stringify(message.tool_calls) : null,
      message.created_at || new Date().toISOString()
    );

    return true;
  },

  search: (query: string, options: SearchOptions = {}): SearchResponse => {
    // Sanitize query for FTS5
    const sanitized = query
      .replace(/["\*\-\+\(\)\:\^]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 0)
      .map((w) => `"${w}"`)
      .join(' ');

    if (!sanitized) {
      return { results: [], total: 0, limit: options.limit || 50, offset: options.offset || 0 };
    }

    // FTS5 search
    const results = db
      .prepare(
        `
      SELECT mi.*, snippet(messages_fts, 4, '<mark>', '</mark>', '...', 50) as snippet
      FROM message_index mi
      JOIN messages_fts ON mi.id = messages_fts.rowid
      WHERE messages_fts MATCH ?
      ${options.sessionId ? 'AND mi.session_id = ?' : ''}
      ${options.projectPath ? 'AND mi.project_path = ?' : ''}
      ORDER BY rank DESC, mi.created_at DESC
      LIMIT ? OFFSET ?
    `
      )
      .all(sanitized, ...buildParams(options));

    return {
      results,
      total: results.length,
      limit: options.limit || 50,
      offset: options.offset || 0,
    };
  },
};
```

---

## Database Schema

**File**: `server/database/init.sql`

```sql
-- Session metadata
CREATE TABLE IF NOT EXISTS session_metadata (
  session_id TEXT PRIMARY KEY,
  project_path TEXT NOT NULL,
  permission_policy TEXT,  -- JSON: {"mode":"bypass_all"}
  model TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Message indexing
CREATE TABLE IF NOT EXISTS message_index (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  project_path TEXT NOT NULL,
  message_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  tool_calls TEXT,
  created_at DATETIME NOT NULL,
  indexed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(session_id, message_id)
);

-- FTS5 virtual table for full-text search
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  session_id UNINDEXED,
  project_path UNINDEXED,
  message_id UNINDEXED,
  role UNINDEXED,
  content,
  tokenize = 'porter'
);

-- Triggers to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS message_index_ai AFTER INSERT ON message_index BEGIN
  INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
  VALUES (new.id, new.session_id, new.project_path, new.message_id, new.role, new.content);
END;
```

---

## API Endpoints

**File**: `server/index/api-routes.ts` and `server/routes/projects.ts`

```typescript
// Get all projects with sessions
app.get('/api/projects', authenticateToken, (req, res) => {
  const projects = getProjects();
  res.json(projects);
});

// Get session messages
app.get('/api/projects/:name/messages', authenticateToken, (req, res) => {
  const { name } = req.params;
  const { sessionId, limit = 50, offset = 0 } = req.query;

  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId required' });
  }

  const messages = getSessionMessages(name, String(sessionId), Number(limit), Number(offset));
  res.json(messages);
});

// Search messages
app.post('/api/search/messages', authenticateToken, (req, res) => {
  const { query, sessionId, projectPath, limit, offset } = req.body;

  const results = messageIndexDb.search(query, {
    sessionId,
    projectPath,
    limit,
    offset,
  });

  res.json(results);
});

// Delete session
app.delete('/api/projects/:name/sessions/:id', authenticateToken, (req, res) => {
  const { name, id } = req.params;
  deleteSession(name, id);
  res.json({ success: true });
});
```

---

End of Code Snippets Reference
