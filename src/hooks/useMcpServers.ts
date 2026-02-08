import { useState, useCallback } from 'react';
import McpServerAPI from '../services/mcpServerAPI';
import McpServerTester from '../utils/mcpServerTester';
import { authenticatedFetch } from '../utils/api';


interface UseMcpServersReturn {
  mcpServers: any;
  mcpTestResults: any;
  mcpServerTools: any;
  mcpToolsLoading: any;
  showMcpForm: any;
  editingMcpServer: any;
  mcpFormData: any;
  mcpLoading: any;
  jsonValidationError: any;
  setMcpFormData: any;
  setJsonValidationError: any;
  fetchMcpServers: any;
  openMcpForm: any;
  resetMcpForm: any;
  handleMcpSubmit: any;
  handleMcpDelete: any;
  handleMcpTest: any;
  handleMcpToolsDiscovery: any;
}

/**
 * Initial form data structure for MCP server forms
 */
const getInitialFormData = () => ({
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
    timeout: 30000
  },
  jsonInput: '',
  importMode: 'form'
});

/**
 * Custom hook for managing Claude MCP servers
 * Consolidated from useMcpServers, useMcpFormManager, useCursorMcp, and useCodexMcp
 */
export const useMcpServers = () => {
  const [mcpServers, setMcpServers] = useState<any>([]);
  const [mcpTestResults, setMcpTestResults] = useState<any>({});
  const [mcpServerTools, setMcpServerTools] = useState<any>({});
  const [mcpToolsLoading, setMcpToolsLoading] = useState<any>({});

  // === Form State (inlined from useMcpFormManager) ===
  const [showMcpForm, setShowMcpForm] = useState<any>(false);
  const [editingMcpServer, setEditingMcpServer] = useState<any>(null);
  const [mcpFormData, setMcpFormData] = useState<any>(getInitialFormData());
  const [mcpLoading, setMcpLoading] = useState<any>(false);
  const [jsonValidationError, setJsonValidationError] = useState<any>('');

  // === Form Operations (inlined from useMcpFormManager) ===
  const resetMcpForm = useCallback(() => {
    setMcpFormData(getInitialFormData());
    setEditingMcpServer(null);
    setShowMcpForm(false);
    setJsonValidationError('');
  }, []);

  const openMcpForm = useCallback((server = null) => {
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
        jsonInput: ''
      });
    } else {
      resetMcpForm();
    }
    setShowMcpForm(true);
  }, [resetMcpForm]);

  // === Server Operations ===
  const fetchMcpServers = useCallback(async () => {
    const servers = await McpServerAPI.fetchServers();
    setMcpServers(servers);
  }, []);

  const handleMcpSubmit = useCallback(async (e, setSaveStatus) => {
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
        await McpServerAPI.saveServer(mcpFormData, editingMcpServer);
      }

      await fetchMcpServers();
      resetMcpForm();
      setSaveStatus('success');
    } catch (error) {
      alert(`Error: ${error.message}`);
      setSaveStatus('error');
    } finally {
      setMcpLoading(false);
    }
  }, [mcpFormData, editingMcpServer, fetchMcpServers, resetMcpForm]);

  const handleMcpDelete = useCallback(async (serverId, scope, setSaveStatus) => {
    if (confirm('Are you sure you want to delete this MCP server?')) {
      try {
        await McpServerAPI.deleteServer(serverId, scope);
        await fetchMcpServers();
        setSaveStatus('success');
      } catch (error) {
        alert(`Error: ${error.message}`);
        setSaveStatus('error');
      }
    }
  }, [fetchMcpServers]);

  const handleMcpTest = useCallback(async (serverId, scope) => {
    try {
      setMcpTestResults(prev => ({ ...prev, [serverId]: { loading: true } }));
      const result = await McpServerTester.testServer(serverId, scope);
      setMcpTestResults(prev => ({ ...prev, [serverId]: result }));
    } catch (error) {
      setMcpTestResults(prev => ({
        ...prev,
        [serverId]: McpServerTester.getDefaultTestResult(error.message)
      }));
    }
  }, []);

  const handleMcpToolsDiscovery = useCallback(async (serverId, scope) => {
    try {
      setMcpToolsLoading(prev => ({ ...prev, [serverId]: true }));
      const result = await McpServerTester.discoverTools(serverId, scope);
      setMcpServerTools(prev => ({ ...prev, [serverId]: result }));
    } catch (error) {
      setMcpServerTools(prev => ({
        ...prev,
        [serverId]: McpServerTester.getDefaultToolsResult()
      }));
    } finally {
      setMcpToolsLoading(prev => ({ ...prev, [serverId]: false }));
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
    handleMcpToolsDiscovery
  };
};

/**
 * Custom hook for managing Cursor MCP servers
 * Handles fetching Cursor-specific MCP configuration
 */
export const useCursorMcp = () => {
  const [cursorMcpServers, setCursorMcpServers] = useState<any>([]);

  const fetchCursorMcpServers = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/cursor/mcp');

      if (response.ok) {
        const data = await response.json();
        setCursorMcpServers(data.servers || []);
      } else {
        console.error('Failed to fetch Cursor MCP servers');
      }
    } catch (error) {
      console.error('Error fetching Cursor MCP servers:', error);
    }
  }, []);

  return {
    cursorMcpServers,
    fetchCursorMcpServers
  };
};

/**
 * Custom hook for managing Codex MCP servers
 * Handles CRUD operations for Codex-specific MCP configuration
 */
export const useCodexMcp = () => {
  const [codexMcpServers, setCodexMcpServers] = useState<any>([]);
  const [showCodexMcpForm, setShowCodexMcpForm] = useState<any>(false);
  const [codexMcpFormData, setCodexMcpFormData] = useState({
    name: '',
    type: 'stdio',
    config: {
      command: '',
      args: [],
      env: {}
    }
  });
  const [editingCodexMcpServer, setEditingCodexMcpServer] = useState<any>(null);
  const [codexMcpLoading, setCodexMcpLoading] = useState<any>(false);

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
          const servers = cliData.servers.map(server => ({
            id: server.name,
            name: server.name,
            type: server.type || 'stdio',
            scope: 'user',
            config: {
              command: server.command || '',
              args: server.args || [],
              env: server.env || {}
            }
          }));
          setCodexMcpServers(servers);
        }
      }
    } catch (error) {
      console.error('Error fetching Codex MCP servers:', error);
    }
  }, []);

  const saveCodexMcpServer = useCallback(async (serverData) => {
    try {
      const response = await authenticatedFetch('/api/codex/mcp/cli/add', {
        method: 'POST',
        body: JSON.stringify({
          name: serverData.name,
          command: serverData.config?.command,
          args: serverData.config?.args || [],
          env: serverData.config?.env || {}
        })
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
        const error = await response.json();
        throw new Error(error.error || 'Failed to save server');
      }
    } catch (error) {
      console.error('Error saving Codex MCP server:', error);
      throw error;
    }
  }, [fetchCodexMcpServers]);

  const deleteCodexMcpServer = useCallback(async (serverId) => {
    try {
      const response = await authenticatedFetch(`/api/codex/mcp/cli/remove/${serverId}`, {
        method: 'DELETE'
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
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete server');
      }
    } catch (error) {
      console.error('Error deleting Codex MCP server:', error);
      throw error;
    }
  }, [fetchCodexMcpServers]);

  const resetCodexMcpForm = useCallback(() => {
    setCodexMcpFormData({
      name: '',
      type: 'stdio',
      config: {
        command: '',
        args: [],
        env: {}
      }
    });
    setEditingCodexMcpServer(null);
    setShowCodexMcpForm(false);
  }, []);

  const openCodexMcpForm = useCallback((server = null) => {
    if (server) {
      setEditingCodexMcpServer(server);
      setCodexMcpFormData({
        name: server.name,
        type: server.type || 'stdio',
        config: {
          command: server.config?.command || '',
          args: server.config?.args || [],
          env: server.config?.env || {}
        }
      });
    } else {
      resetCodexMcpForm();
    }
    setShowCodexMcpForm(true);
  }, [resetCodexMcpForm]);

  const handleCodexMcpSubmit = useCallback(async (e, setSaveStatus) => {
    e.preventDefault();
    setCodexMcpLoading(true);

    try {
      if (editingCodexMcpServer) {
        await deleteCodexMcpServer(editingCodexMcpServer.name);
      }
      await saveCodexMcpServer(codexMcpFormData);
      resetCodexMcpForm();
      setSaveStatus('success');
    } catch (error) {
      alert(`Error: ${error.message}`);
      setSaveStatus('error');
    } finally {
      setCodexMcpLoading(false);
    }
  }, [codexMcpFormData, editingCodexMcpServer, deleteCodexMcpServer, saveCodexMcpServer, resetCodexMcpForm]);

  const handleCodexMcpDelete = useCallback(async (serverName, setSaveStatus) => {
    if (confirm('Are you sure you want to delete this MCP server?')) {
      try {
        await deleteCodexMcpServer(serverName);
        setSaveStatus('success');
      } catch (error) {
        alert(`Error: ${error.message}`);
        setSaveStatus('error');
      }
    }
  }, [deleteCodexMcpServer]);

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
    handleCodexMcpDelete
  };
};

export default useMcpServers;
