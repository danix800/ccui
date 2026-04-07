import { useState, useCallback } from 'react';

import McpServerAPI from '@/services/mcpServerAPI';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import McpServerTester from '@/utils/mcpServerTester';

const log = createLogger('useMcpServers');

import type { TestResult, ToolsResult } from '@/utils/mcpServerTester';
import type { Dispatch, SetStateAction } from 'react';

// Type definitions
interface McpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeout?: number;
}

interface McpServer {
  id?: string;
  name: string;
  type: string;
  scope: string;
  projectPath?: string;
  config: McpServerConfig;
  raw?: unknown;
}

interface McpFormData {
  name: string;
  type: string;
  scope: string;
  projectPath: string;
  config: McpServerConfig;
  jsonInput: string;
  importMode: string;
  raw?: unknown;
}

interface McpTestResult extends Partial<TestResult> {
  loading?: boolean;
}

interface McpToolsResult extends Partial<ToolsResult> {
  loading?: boolean;
}

type SaveStatus = 'success' | 'error' | null;

/**
 * Initial form data structure for MCP server forms
 */
const getInitialFormData = (): McpFormData => ({
  name: '',
  type: 'stdio',
  scope: 'user',
  projectPath: '',
  config: {
    command: '',
    args: [],
    env: {},
    url: '',
    headers: {},
    timeout: 30000,
  },
  jsonInput: '',
  importMode: 'form',
});

/**
 * Custom hook for managing Claude MCP servers
 * Consolidated from useMcpServers, useMcpFormManager, useCursorMcp, and useCodexMcp
 */
export const useMcpServers = () => {
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [mcpTestResults, setMcpTestResults] = useState<Record<string, McpTestResult>>({});
  const [mcpServerTools, setMcpServerTools] = useState<Record<string, McpToolsResult>>({});
  const [mcpToolsLoading, setMcpToolsLoading] = useState<Record<string, boolean>>({});

  // === Form State (inlined from useMcpFormManager) ===
  const [showMcpForm, setShowMcpForm] = useState<boolean>(false);
  const [editingMcpServer, setEditingMcpServer] = useState<McpServer | null>(null);
  const [mcpFormData, setMcpFormData] = useState<McpFormData>(getInitialFormData());
  const [mcpLoading, setMcpLoading] = useState<boolean>(false);
  const [jsonValidationError, setJsonValidationError] = useState<string>('');

  // === Form Operations (inlined from useMcpFormManager) ===
  const resetMcpForm = useCallback(() => {
    setMcpFormData(getInitialFormData());
    setEditingMcpServer(null);
    setShowMcpForm(false);
    setJsonValidationError('');
  }, []);

  const openMcpForm = useCallback(
    (server: McpServer | null = null) => {
      if (server) {
        setEditingMcpServer(server);
        setMcpFormData({
          name: server.name,
          type: server.type,
          scope: server.scope,
          projectPath: server.projectPath || '',
          config: { ...server.config },
          raw: server.raw,
          importMode: 'form',
          jsonInput: '',
        });
      } else {
        resetMcpForm();
      }
      setShowMcpForm(true);
    },
    [resetMcpForm]
  );

  // === Server Operations ===
  const fetchMcpServers = useCallback(async () => {
    const servers = await McpServerAPI.fetchServers();
    setMcpServers(servers);
  }, []);

  const handleMcpSubmit = useCallback(
    async (e: React.FormEvent, setSaveStatus: Dispatch<SetStateAction<SaveStatus>>) => {
      e.preventDefault();

      setMcpLoading(true);

      try {
        if (mcpFormData.importMode === 'json') {
          await McpServerAPI.saveServerFromJson(
            mcpFormData.name,
            mcpFormData.jsonInput,
            mcpFormData.scope,
            mcpFormData.projectPath
          );
        } else {
          await McpServerAPI.saveServer(mcpFormData as never, editingMcpServer as never);
        }

        await fetchMcpServers();
        resetMcpForm();
        setSaveStatus('success');
      } catch (_error) {
        alert(`Error: ${(_error as Error).message}`);
        setSaveStatus('error');
      } finally {
        setMcpLoading(false);
      }
    },
    [mcpFormData, editingMcpServer, fetchMcpServers, resetMcpForm]
  );

  const handleMcpDelete = useCallback(
    async (
      serverId: string,
      scope: string,
      setSaveStatus: Dispatch<SetStateAction<SaveStatus>>
    ) => {
      if (confirm('Are you sure you want to delete this MCP server?')) {
        try {
          await McpServerAPI.deleteServer(serverId, scope);
          await fetchMcpServers();
          setSaveStatus('success');
        } catch (_error) {
          alert(`Error: ${(_error as Error).message}`);
          setSaveStatus('error');
        }
      }
    },
    [fetchMcpServers]
  );

  const handleMcpTest = useCallback(async (serverId: string, scope: string) => {
    try {
      setMcpTestResults((prev: Record<string, McpTestResult>) => ({
        ...prev,
        [serverId]: { loading: true },
      }));
      const result = await McpServerTester.testServer(serverId, scope);
      setMcpTestResults((prev: Record<string, McpTestResult>) => ({ ...prev, [serverId]: result }));
    } catch (_error) {
      setMcpTestResults((prev: Record<string, McpTestResult>) => ({
        ...prev,
        [serverId]: McpServerTester.getDefaultTestResult((_error as Error).message),
      }));
    }
  }, []);

  const handleMcpToolsDiscovery = useCallback(async (serverId: string, scope: string) => {
    try {
      setMcpToolsLoading((prev: Record<string, boolean>) => ({ ...prev, [serverId]: true }));
      const result = await McpServerTester.discoverTools(serverId, scope);
      setMcpServerTools((prev: Record<string, McpToolsResult>) => ({
        ...prev,
        [serverId]: result,
      }));
    } catch (_error) {
      setMcpServerTools((prev: Record<string, McpToolsResult>) => ({
        ...prev,
        [serverId]: McpServerTester.getDefaultToolsResult(),
      }));
    } finally {
      setMcpToolsLoading((prev: Record<string, boolean>) => ({ ...prev, [serverId]: false }));
    }
  }, []);

  return {
    // Server State
    mcpServers,
    mcpTestResults,
    mcpServerTools,
    mcpToolsLoading,

    // Form State
    showMcpForm,
    editingMcpServer,
    mcpFormData,
    mcpLoading,
    jsonValidationError,

    // Form Setters
    setMcpFormData,
    setJsonValidationError,

    // Actions
    fetchMcpServers,
    openMcpForm,
    resetMcpForm,
    handleMcpSubmit,
    handleMcpDelete,
    handleMcpTest,
    handleMcpToolsDiscovery,
  };
};

/**
 * Custom hook for managing Cursor MCP servers
 * Handles fetching Cursor-specific MCP configuration
 */
export const useCursorMcp = () => {
  const [cursorMcpServers, setCursorMcpServers] = useState<McpServer[]>([]);

  const fetchCursorMcpServers = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/cursor/mcp');

      if (response.ok) {
        const data = await response.json();
        setCursorMcpServers(data.servers || []);
      } else {
        log.error('Failed to fetch Cursor MCP servers');
      }
    } catch (_error) {
      log.error('Error fetching Cursor MCP servers', { err: _error });
    }
  }, []);

  return {
    cursorMcpServers,
    fetchCursorMcpServers,
  };
};

// Codex MCP form data type
interface CodexMcpFormData {
  name: string;
  type: string;
  config: McpServerConfig;
}

/**
 * Custom hook for managing Codex MCP servers
 * Handles CRUD operations for Codex-specific MCP configuration
 */
export const useCodexMcp = () => {
  const [codexMcpServers, setCodexMcpServers] = useState<McpServer[]>([]);
  const [showCodexMcpForm, setShowCodexMcpForm] = useState<boolean>(false);
  const [codexMcpFormData, setCodexMcpFormData] = useState<CodexMcpFormData>({
    name: '',
    type: 'stdio',
    config: {
      command: '',
      args: [],
      env: {},
    },
  });
  const [editingCodexMcpServer, setEditingCodexMcpServer] = useState<McpServer | null>(null);
  const [codexMcpLoading, setCodexMcpLoading] = useState<boolean>(false);

  const fetchCodexMcpServers = useCallback(async () => {
    try {
      const configResponse = await authenticatedFetch('/api/codex/mcp/config/read');

      if (configResponse.ok) {
        const configData = await configResponse.json();
        if (configData.success && configData.servers) {
          setCodexMcpServers(configData.servers);
          return;
        }
      }

      const cliResponse = await authenticatedFetch('/api/codex/mcp/cli/list');

      if (cliResponse.ok) {
        const cliData = await cliResponse.json();
        if (cliData.success && cliData.servers) {
          const servers: McpServer[] = cliData.servers.map(
            (server: {
              name: string;
              type?: string;
              command?: string;
              args?: string[];
              env?: Record<string, string>;
            }) => ({
              id: server.name,
              name: server.name,
              type: server.type || 'stdio',
              scope: 'user',
              config: {
                command: server.command || '',
                args: server.args || [],
                env: server.env || {},
              },
            })
          );
          setCodexMcpServers(servers);
        }
      }
    } catch (_error) {
      log.error('Error fetching Codex MCP servers', { err: _error });
    }
  }, []);

  const saveCodexMcpServer = useCallback(
    async (serverData: CodexMcpFormData) => {
      try {
        const response = await authenticatedFetch('/api/codex/mcp/cli/add', {
          method: 'POST',
          body: JSON.stringify({
            name: serverData.name,
            command: serverData.config?.command,
            args: serverData.config?.args || [],
            env: serverData.config?.env || {},
          }),
        });

        if (response.ok) {
          const result = await response.json();
          if (result.success) {
            await fetchCodexMcpServers();
            return true;
          } else {
            throw new Error(result.error || 'Failed to save Codex MCP server');
          }
        } else {
          const _error = await response.json();
          throw new Error(_error.error || 'Failed to save server');
        }
      } catch (_error) {
        log.error('Error saving Codex MCP server', { err: _error });
        throw _error;
      }
    },
    [fetchCodexMcpServers]
  );

  const deleteCodexMcpServer = useCallback(
    async (serverId: string) => {
      try {
        const response = await authenticatedFetch(`/api/codex/mcp/cli/remove/${serverId}`, {
          method: 'DELETE',
        });

        if (response.ok) {
          const result = await response.json();
          if (result.success) {
            await fetchCodexMcpServers();
            return true;
          } else {
            throw new Error(result.error || 'Failed to delete Codex MCP server');
          }
        } else {
          const _error = await response.json();
          throw new Error(_error.error || 'Failed to delete server');
        }
      } catch (_error) {
        log.error('Error deleting Codex MCP server', { err: _error });
        throw _error;
      }
    },
    [fetchCodexMcpServers]
  );

  const resetCodexMcpForm = useCallback(() => {
    setCodexMcpFormData({
      name: '',
      type: 'stdio',
      config: {
        command: '',
        args: [],
        env: {},
      },
    });
    setEditingCodexMcpServer(null);
    setShowCodexMcpForm(false);
  }, []);

  const openCodexMcpForm = useCallback(
    (server: McpServer | null = null) => {
      if (server) {
        setEditingCodexMcpServer(server);
        setCodexMcpFormData({
          name: server.name,
          type: server.type || 'stdio',
          config: {
            command: server.config?.command || '',
            args: server.config?.args || [],
            env: server.config?.env || {},
          },
        });
      } else {
        resetCodexMcpForm();
      }
      setShowCodexMcpForm(true);
    },
    [resetCodexMcpForm]
  );

  const handleCodexMcpSubmit = useCallback(
    async (e: React.FormEvent, setSaveStatus: Dispatch<SetStateAction<SaveStatus>>) => {
      e.preventDefault();
      setCodexMcpLoading(true);

      try {
        if (editingCodexMcpServer) {
          await deleteCodexMcpServer(editingCodexMcpServer.name);
        }
        await saveCodexMcpServer(codexMcpFormData);
        resetCodexMcpForm();
        setSaveStatus('success');
      } catch (_error) {
        alert(`Error: ${(_error as Error).message}`);
        setSaveStatus('error');
      } finally {
        setCodexMcpLoading(false);
      }
    },
    [
      codexMcpFormData,
      editingCodexMcpServer,
      deleteCodexMcpServer,
      saveCodexMcpServer,
      resetCodexMcpForm,
    ]
  );

  const handleCodexMcpDelete = useCallback(
    async (serverName: string, setSaveStatus: Dispatch<SetStateAction<SaveStatus>>) => {
      if (confirm('Are you sure you want to delete this MCP server?')) {
        try {
          await deleteCodexMcpServer(serverName);
          setSaveStatus('success');
        } catch (_error) {
          alert(`Error: ${(_error as Error).message}`);
          setSaveStatus('error');
        }
      }
    },
    [deleteCodexMcpServer]
  );

  return {
    // State
    codexMcpServers,
    showCodexMcpForm,
    codexMcpFormData,
    editingCodexMcpServer,
    codexMcpLoading,

    // Setters
    setCodexMcpFormData,

    // Actions
    fetchCodexMcpServers,
    openCodexMcpForm,
    resetCodexMcpForm,
    handleCodexMcpSubmit,
    handleCodexMcpDelete,
  };
};

export default useMcpServers;
