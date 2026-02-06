import { useState, useEffect, useRef } from 'react';

/**
 * Hook for managing branch operations and branch selector state
 */
export function useBranchOperations(gitOps, loadGitData) {
  const [showBranchDropdown, setShowBranchDropdown] = useState(false);
  const [showNewBranchModal, setShowNewBranchModal] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const dropdownRef = useRef(null);

  // Handle click outside dropdown
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowBranchDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSwitchBranch = async (branchName, setCurrentBranch) => {
    const success = await gitOps.switchBranch(branchName);
    if (success) {
      setCurrentBranch(branchName);
      setShowBranchDropdown(false);
      loadGitData(); // Refresh status after branch switch
      return true;
    }
    return false;
  };

  const handleCreateBranch = async (setCurrentBranch) => {
    if (!newBranchName.trim()) return false;

    const success = await gitOps.createBranch(newBranchName.trim());
    if (success) {
      setCurrentBranch(newBranchName.trim());
      setShowNewBranchModal(false);
      setShowBranchDropdown(false);
      setNewBranchName('');
      loadGitData();
      return true;
    }
    return false;
  };

  const openNewBranchModal = () => {
    setShowNewBranchModal(true);
    setShowBranchDropdown(false);
  };

  const closeNewBranchModal = () => {
    setShowNewBranchModal(false);
    setNewBranchName('');
  };

  return {
    // State
    showBranchDropdown,
    showNewBranchModal,
    newBranchName,
    dropdownRef,

    // Actions
    setShowBranchDropdown,
    setNewBranchName,
    handleSwitchBranch,
    handleCreateBranch,
    openNewBranchModal,
    closeNewBranchModal
  };
}