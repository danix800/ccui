import { useEffect } from 'react';

/**
 * Custom hook to manage browser document title based on session state.
 * Shows processing indicator (⏳) when session is actively processing.
 *
 * @param {Object} options - Options object
 * @param {Object|null} options.selectedSession - Currently selected session
 * @param {Set} options.processingSessions - Set of session IDs currently processing
 */
function useDocumentTitle({ selectedSession, processingSessions }) {
  useEffect(() => {
    const baseTitle = 'Claude Code UI';

    if (!selectedSession) {
      document.title = baseTitle;
      return;
    }

    // Determine session name based on provider
    const sessionName = selectedSession.__provider === 'cursor'
      ? (selectedSession.name || 'Untitled Session')
      : (selectedSession.summary || 'New Session');

    // Check if current session is processing
    const isProcessing = selectedSession.id && processingSessions?.has(selectedSession.id);

    // Build title with status indicator
    if (isProcessing) {
      document.title = `⏳ ${sessionName} - ${baseTitle}`;
    } else {
      document.title = `${sessionName} - ${baseTitle}`;
    }

    // Cleanup: restore base title when component unmounts
    return () => {
      document.title = baseTitle;
    };
  }, [selectedSession, processingSessions, selectedSession?.id, selectedSession?.summary, selectedSession?.name, selectedSession?.__provider]);
}

export default useDocumentTitle;
