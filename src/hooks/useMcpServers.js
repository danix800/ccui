import { useState, useCallback } from 'react';
import McpServerAPI from '../services/mcpServerAPI';
import McpServerTester from '../utils/mcpServerTester';
import { useMcpFormManager } from './useMcpFormManager';

/**
 * Custom hook for managing Claude MCP servers
 * Orchestrates server management, form handling, and testing operations
 */
export const useMcpServers = () => {
  const [mcpServers, setMcpServers] = useState([]);
  const [mcpTestResults, setMcpTestResults] = useState({});
  const [mcpServerTools, setMcpServerTools] = useState({});
  const [mcpToolsLoading, setMcpToolsLoading] = useState({});

  // Use form manager hook for all form-related state and operations
  const formManager = useMcpFormManager();

  const fetchMcpServers = useCallback(async () => {
    const servers = await McpServerAPI.fetchServers();
    setMcpServers(servers);
  }, []);

  const handleMcpSubmit = useCallback(async (e, setSaveStatus) => {
    e.preventDefault();

    formManager.setLoading(true);

    try {
      if (formManager.mcpFormData.importMode === 'json') {
        // Use JSON import
        await McpServerAPI.saveServerFromJson(
          formManager.mcpFormData.name,
          formManager.mcpFormData.jsonInput,
          formManager.mcpFormData.scope,
          formManager.mcpFormData.projectPath
        );
      } else {
        // Use regular form-based save
        await McpServerAPI.saveServer(formManager.mcpFormData, formManager.editingMcpServer);
      }

      await fetchMcpServers(); // Refresh the list
      formManager.resetForm();
      setSaveStatus('success');
    } catch (error) {
      alert(`Error: ${error.message}`);
      setSaveStatus('error');
    } finally {
      formManager.setLoading(false);
    }
  }, [formManager, fetchMcpServers]);

  const handleMcpDelete = useCallback(async (serverId, scope, setSaveStatus) => {
    if (confirm('Are you sure you want to delete this MCP server?')) {
      try {
        await McpServerAPI.deleteServer(serverId, scope);
        await fetchMcpServers(); // Refresh the list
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

    // Form State (from form manager)
    showMcpForm: formManager.showMcpForm,
    editingMcpServer: formManager.editingMcpServer,
    mcpFormData: formManager.mcpFormData,
    mcpLoading: formManager.mcpLoading,
    jsonValidationError: formManager.jsonValidationError,

    // Form Setters (from form manager)
    setMcpFormData: formManager.setMcpFormData,
    setJsonValidationError: formManager.setJsonValidationError,

    // Actions
    fetchMcpServers,
    openMcpForm: formManager.openForm,
    resetMcpForm: formManager.resetForm,
    handleMcpSubmit,
    handleMcpDelete,
    handleMcpTest,
    handleMcpToolsDiscovery
  };
};

export default useMcpServers;
