import { useState, useCallback } from 'react';
import { authenticatedFetch } from '../utils/api';

/**
 * Custom hook for managing Cursor MCP servers
 * Handles fetching Cursor-specific MCP configuration
 */
export const useCursorMcp = () => {
  const [cursorMcpServers, setCursorMcpServers] = useState([]);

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

export default useCursorMcp;
