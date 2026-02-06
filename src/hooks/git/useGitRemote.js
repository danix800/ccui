import { useState, useCallback } from 'react';
import { authenticatedFetch } from '../../utils/api';

/**
 * Custom hook for Git remote operations
 * Handles fetch, pull, push, and publish operations
 */
export const useGitRemote = (selectedProject) => {
  const [isFetching, setIsFetching] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  // Fetch remote status
  const fetchRemoteStatus = useCallback(async () => {
    if (!selectedProject) return null;

    try {
      const response = await authenticatedFetch(`/api/git/remote-status?project=${encodeURIComponent(selectedProject.name)}`);
      const data = await response.json();

      return !data.error ? data : null;
    } catch (error) {
      console.error('Error fetching remote status:', error);
      return null;
    }
  }, [selectedProject]);

  // Handle fetch
  const handleFetch = useCallback(async () => {
    if (!selectedProject) return false;

    setIsFetching(true);
    try {
      const response = await authenticatedFetch('/api/git/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Fetch failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error fetching from remote:', error);
      return false;
    } finally {
      setIsFetching(false);
    }
  }, [selectedProject]);

  // Handle pull
  const handlePull = useCallback(async () => {
    if (!selectedProject) return false;

    setIsPulling(true);
    try {
      const response = await authenticatedFetch('/api/git/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Pull failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error pulling from remote:', error);
      return false;
    } finally {
      setIsPulling(false);
    }
  }, [selectedProject]);

  // Handle push
  const handlePush = useCallback(async () => {
    if (!selectedProject) return false;

    setIsPushing(true);
    try {
      const response = await authenticatedFetch('/api/git/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Push failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error pushing to remote:', error);
      return false;
    } finally {
      setIsPushing(false);
    }
  }, [selectedProject]);

  // Handle publish
  const handlePublish = useCallback(async (currentBranch) => {
    if (!selectedProject || !currentBranch) return false;

    setIsPublishing(true);
    try {
      const response = await authenticatedFetch('/api/git/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
          branch: currentBranch
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Publish failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error publishing branch:', error);
      return false;
    } finally {
      setIsPublishing(false);
    }
  }, [selectedProject]);

  return {
    // State
    isFetching,
    isPulling,
    isPushing,
    isPublishing,
    // Operations
    fetchRemoteStatus,
    handleFetch,
    handlePull,
    handlePush,
    handlePublish
  };
};

export default useGitRemote;