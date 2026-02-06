import { useEffect } from 'react';
import { api } from '../utils/api';

export const useActiveSessionsTracking = (setActiveSessions) => {
  // Fetch active sessions status periodically
  useEffect(() => {
    const fetchActiveSessions = async () => {
      try {
        const response = await api.activeSessions();
        if (response.ok) {
          const data = await response.json();
          // Convert array to map by sessionId for quick lookup
          const sessionsMap = {};
          data.sessions.forEach(session => {
            if (session.sessionId) {
              sessionsMap[session.sessionId] = {
                status: session.status,
                projectPath: session.projectPath,
                lastActivity: session.lastActivity
              };
            }
          });
          setActiveSessions(sessionsMap);
        }
      } catch (error) {
        console.error('Error fetching active sessions:', error);
      }
    };

    // Fetch immediately and then every 2 seconds
    fetchActiveSessions();
    const timer = setInterval(fetchActiveSessions, 2000);

    return () => clearInterval(timer);
  }, [setActiveSessions]);
};