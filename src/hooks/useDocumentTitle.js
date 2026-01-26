import { useEffect, useState, useRef } from 'react';

// Session status constants (matching backend)
const SESSION_STATUS = {
  RUNNING: 'running',
  WAITING_INPUT: 'waiting_input',
  COMPLETED: 'completed',
  FAILED: 'failed',
  IDLE: 'idle'
};

const statusIndicators = {
  [SESSION_STATUS.RUNNING]: '🔵',
  [SESSION_STATUS.WAITING_INPUT]: '🟠',
  [SESSION_STATUS.COMPLETED]: '🟢',
  [SESSION_STATUS.FAILED]: '🔴',
  [SESSION_STATUS.IDLE]: null
};

/**
 * Custom hook to manage browser document title based on global session states.
 * Shows status indicators for all sessions (not just the current one).
 * Priority: 🟠 (waiting_input) > rotate between 🔴/🟢/🔵 if they exist
 *
 * @param {Object} options - Options object
 * @param {Object|null} options.selectedSession - Currently selected session
 * @param {Object} options.sessionStatuses - Map of sessionId to status objects
 */
function useDocumentTitle({ selectedSession, sessionStatuses }) {
  const [rotatingIndex, setRotatingIndex] = useState(0);
  const intervalRef = useRef(null);

  useEffect(() => {
    const baseTitle = 'Claude Code UI';

    // Get session name for subtitle
    const sessionName = selectedSession
      ? (selectedSession.__provider === 'cursor'
        ? (selectedSession.name || 'Untitled Session')
        : (selectedSession.summary || 'New Session'))
      : null;

    // Collect all active statuses from all sessions
    const activeStatuses = {};
    if (sessionStatuses) {
      Object.values(sessionStatuses).forEach(sessionInfo => {
        const status = sessionInfo?.status;
        if (status && status !== SESSION_STATUS.IDLE) {
          if (!activeStatuses[status]) {
            activeStatuses[status] = 0;
          }
          activeStatuses[status]++;
        }
      });
    }

    // Priority 1: Check for waiting_input (highest priority)
    if (activeStatuses[SESSION_STATUS.WAITING_INPUT]) {
      const title = sessionName
        ? `🟠 ${sessionName} - ${baseTitle}`
        : `🟠 ${baseTitle}`;
      document.title = title;

      // Clear rotation when showing waiting_input
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    // Priority 2: Rotate between other statuses (failed, completed, running)
    const otherStatuses = [];
    if (activeStatuses[SESSION_STATUS.FAILED]) {
      otherStatuses.push(SESSION_STATUS.FAILED);
    }
    if (activeStatuses[SESSION_STATUS.COMPLETED]) {
      otherStatuses.push(SESSION_STATUS.COMPLETED);
    }
    if (activeStatuses[SESSION_STATUS.RUNNING]) {
      otherStatuses.push(SESSION_STATUS.RUNNING);
    }

    if (otherStatuses.length > 0) {
      // Start rotation if we have multiple statuses
      if (otherStatuses.length > 1 && !intervalRef.current) {
        intervalRef.current = setInterval(() => {
          setRotatingIndex(prev => (prev + 1) % otherStatuses.length);
        }, 3000); // Rotate every 3 seconds
      }

      // Show current status in rotation
      const currentStatus = otherStatuses[rotatingIndex % otherStatuses.length];
      const indicator = statusIndicators[currentStatus];
      const title = sessionName
        ? `${indicator} ${sessionName} - ${baseTitle}`
        : `${indicator} ${baseTitle}`;
      document.title = title;
    } else {
      // No active statuses - just show session name or base title
      document.title = sessionName
        ? `${sessionName} - ${baseTitle}`
        : baseTitle;

      // Clear rotation when no statuses
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    // Cleanup
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      document.title = baseTitle;
    };
  }, [selectedSession, sessionStatuses, rotatingIndex]);
}

export default useDocumentTitle;
