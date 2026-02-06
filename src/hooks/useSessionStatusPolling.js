import { useEffect } from 'react';
import { api } from '../utils/api';

/**
 * Hook for polling session statuses
 * Manages fetching and updating session status information from the backend
 */
export function useSessionStatusPolling({ setSessionStatuses }) {
  useEffect(() => {
    const fetchSessionStatuses = async () => {
      try {
        const response = await api.activeSessions();
        if (response.ok) {
          const data = await response.json();
          // Convert array to map by sessionId
          const statusMap = {};
          data.sessions.forEach(session => {
            if (session.sessionId) {
              statusMap[session.sessionId] = {
                status: session.status,
                projectPath: session.projectPath,
                lastActivity: session.lastActivity,
                lastUserInput: session.lastUserInput || null
              };
            }
          });
          // Only update state if the data has actually changed
          setSessionStatuses(prev => {
            // Quick check: if session count differs, definitely changed
            const prevKeys = Object.keys(prev);
            const newKeys = Object.keys(statusMap);
            if (prevKeys.length !== newKeys.length) {
              return statusMap;
            }
            // Check if any session status actually changed
            for (const key of newKeys) {
              const prevSession = prev[key];
              const newSession = statusMap[key];
              if (!prevSession ||
                  prevSession.status !== newSession.status ||
                  prevSession.lastUserInput !== newSession.lastUserInput) {
                return statusMap;
              }
            }
            // No changes, return previous reference to prevent re-render
            return prev;
          });
        }
      } catch (error) {
        console.error('[App] Failed to fetch session statuses:', error);
      }
    };

    // Fetch immediately
    fetchSessionStatuses();

    // Set up polling interval
    const interval = setInterval(fetchSessionStatuses, 2000);

    return () => clearInterval(interval);
  }, [setSessionStatuses]);
}