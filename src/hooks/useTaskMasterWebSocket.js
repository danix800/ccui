import { useEffect } from 'react';

/**
 * Custom hook for handling TaskMaster-specific WebSocket messages
 * @param {Array} messages - Array of WebSocket messages
 * @param {Object} actions - Object containing action functions
 * @param {Function} actions.refreshProjects - Function to refresh projects
 * @param {Function} actions.refreshTasks - Function to refresh tasks
 * @param {Function} actions.refreshMCPStatus - Function to refresh MCP status
 * @param {Object} currentProject - Current project object
 */
export const useTaskMasterWebSocket = (messages, actions, currentProject) => {
  const { refreshProjects, refreshTasks, refreshMCPStatus } = actions;

  useEffect(() => {
    const latestMessage = messages[messages.length - 1];
    if (!latestMessage) return;

    switch (latestMessage.type) {
      case 'taskmaster-project-updated':
        // Refresh projects when TaskMaster state changes
        if (latestMessage.projectName) {
          refreshProjects();
        }
        break;

      case 'taskmaster-tasks-updated':
        // Refresh tasks for the current project
        if (latestMessage.projectName === currentProject?.name) {
          refreshTasks();
        }
        break;

      case 'taskmaster-mcp-status-changed':
        // Refresh MCP server status
        refreshMCPStatus();
        break;

      default:
        // Ignore non-TaskMaster messages
        break;
    }
  }, [messages, refreshProjects, refreshTasks, refreshMCPStatus, currentProject]);
};