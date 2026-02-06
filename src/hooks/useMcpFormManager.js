import { useState, useCallback } from 'react';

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
 * Custom hook for managing MCP server form state and operations
 * Handles form display, data management, validation, and submission logic
 */
export const useMcpFormManager = () => {
  const [showMcpForm, setShowMcpForm] = useState(false);
  const [editingMcpServer, setEditingMcpServer] = useState(null);
  const [mcpFormData, setMcpFormData] = useState(getInitialFormData());
  const [mcpLoading, setMcpLoading] = useState(false);
  const [jsonValidationError, setJsonValidationError] = useState('');

  /**
   * Reset form to initial state
   */
  const resetForm = useCallback(() => {
    setMcpFormData(getInitialFormData());
    setEditingMcpServer(null);
    setShowMcpForm(false);
    setJsonValidationError('');
  }, []);

  /**
   * Open form for creating new server or editing existing one
   * @param {Object|null} server - Server to edit (null for new server)
   */
  const openForm = useCallback((server = null) => {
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
      resetForm();
    }
    setShowMcpForm(true);
  }, [resetForm]);

  /**
   * Close the form
   */
  const closeForm = useCallback(() => {
    setShowMcpForm(false);
  }, []);

  /**
   * Update form data
   * @param {Object} updates - Partial updates to form data
   */
  const updateFormData = useCallback((updates) => {
    setMcpFormData(prev => ({ ...prev, ...updates }));
  }, []);

  /**
   * Set loading state
   * @param {boolean} loading - Loading state
   */
  const setLoading = useCallback((loading) => {
    setMcpLoading(loading);
  }, []);

  /**
   * Set JSON validation error
   * @param {string} error - Validation error message
   */
  const setValidationError = useCallback((error) => {
    setJsonValidationError(error);
  }, []);

  return {
    // State
    showMcpForm,
    editingMcpServer,
    mcpFormData,
    mcpLoading,
    jsonValidationError,

    // Actions
    resetForm,
    openForm,
    closeForm,
    updateFormData,
    setLoading,
    setValidationError,
    setMcpFormData,
    setJsonValidationError
  };
};

export default useMcpFormManager;