import React, { useState, useEffect, useRef } from 'react';
import { GitBranch, GitCommit, RefreshCw, ChevronDown, ChevronRight, Info, History, FileText } from 'lucide-react';
import { useGitOperations } from '../hooks/useGitOperations.js';
import BranchSelector from './BranchSelector.jsx';
import CommitHistoryItem from './CommitHistoryItem.jsx';
import FileChangeItem from './FileChangeItem.jsx';
import NewBranchModal from './NewBranchModal.jsx';
import ConfirmationModal from './ConfirmationModal.jsx';
import CommitArea from './CommitArea.jsx';

function GitPanel({ selectedProject, isMobile, onFileOpen }) {
  // Use the extracted git operations hook
  const gitOps = useGitOperations(selectedProject);

  // Local state
  const [gitStatus, setGitStatus] = useState(null);
  const [gitDiff, setGitDiff] = useState({});
  const [commitMessage, setCommitMessage] = useState('');
  const [expandedFiles, setExpandedFiles] = useState(new Set());
  const [selectedFiles, setSelectedFiles] = useState(new Set());
  const [currentBranch, setCurrentBranch] = useState('');
  const [branches, setBranches] = useState([]);
  const [wrapText, setWrapText] = useState(true);
  const [showLegend, setShowLegend] = useState(false);
  const [showBranchDropdown, setShowBranchDropdown] = useState(false);
  const [showNewBranchModal, setShowNewBranchModal] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [activeView, setActiveView] = useState('changes'); // 'changes' or 'history'
  const [recentCommits, setRecentCommits] = useState([]);
  const [expandedCommits, setExpandedCommits] = useState(new Set());
  const [commitDiffs, setCommitDiffs] = useState({});
  const [remoteStatus, setRemoteStatus] = useState(null);
  const [isCommitAreaCollapsed, setIsCommitAreaCollapsed] = useState(isMobile); // Collapsed by default on mobile
  const [confirmAction, setConfirmAction] = useState(null);
  const textareaRef = useRef(null);
  const dropdownRef = useRef(null);

  // Get current provider from localStorage
  const [provider, setProvider] = useState(() => {
    return localStorage.getItem('selected-provider') || 'claude';
  });

  // Listen for provider changes in localStorage
  useEffect(() => {
    const handleStorageChange = () => {
      const newProvider = localStorage.getItem('selected-provider') || 'claude';
      setProvider(newProvider);
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // Load data when project changes
  useEffect(() => {
    if (selectedProject) {
      loadGitData();
    }
  }, [selectedProject, activeView]);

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

  // Centralized data loading function using the hook
  const loadGitData = async () => {
    const [status, branchList, remoteInfo] = await Promise.all([
      gitOps.fetchGitStatus(),
      gitOps.fetchBranches(),
      gitOps.fetchRemoteStatus()
    ]);

    if (status) {
      setGitStatus(status);
      if (status.branch) {
        setCurrentBranch(status.branch);
      }

      // Auto-select all changed files
      const allFiles = new Set([
        ...(status.modified || []),
        ...(status.added || []),
        ...(status.deleted || []),
        ...(status.untracked || [])
      ]);
      setSelectedFiles(allFiles);

      // Fetch diffs for changed files
      const filesToFetch = [...allFiles];
      for (const file of filesToFetch) {
        fetchDiffForFile(file);
      }
    }

    setBranches(branchList);
    setRemoteStatus(remoteInfo);

    if (activeView === 'history') {
      loadCommitHistory();
    }
  };

  const loadCommitHistory = async () => {
    const commits = await gitOps.fetchRecentCommits(10);
    setRecentCommits(commits);
  };

  const fetchDiffForFile = async (filePath) => {
    const diff = await gitOps.fetchFileDiff(filePath);
    if (diff) {
      setGitDiff(prev => ({
        ...prev,
        [filePath]: diff
      }));
    }
  };

  // Branch operations
  const handleSwitchBranch = async (branchName) => {
    const success = await gitOps.switchBranch(branchName);
    if (success) {
      setCurrentBranch(branchName);
      setShowBranchDropdown(false);
      loadGitData(); // Refresh status after branch switch
    }
  };

  const handleCreateBranch = async () => {
    if (!newBranchName.trim()) return;

    const success = await gitOps.createBranch(newBranchName.trim());
    if (success) {
      setCurrentBranch(newBranchName.trim());
      setShowNewBranchModal(false);
      setShowBranchDropdown(false);
      setNewBranchName('');
      loadGitData();
    }
  };

  // Remote operations
  const handleFetch = async () => {
    const success = await gitOps.handleFetch();
    if (success) {
      loadGitData();
    }
  };

  const handlePull = async () => {
    const success = await gitOps.handlePull();
    if (success) {
      loadGitData();
    }
  };

  const handlePush = async () => {
    const success = await gitOps.handlePush();
    if (success) {
      loadGitData();
    }
  };

  const handlePublish = async () => {
    const success = await gitOps.handlePublish(currentBranch);
    if (success) {
      loadGitData();
    }
  };

  // File operations
  const handleDiscardChanges = async (filePath) => {
    const success = await gitOps.discardChanges(filePath);
    if (success) {
      // Remove from selected files and refresh status
      setSelectedFiles(prev => {
        const newSet = new Set(prev);
        newSet.delete(filePath);
        return newSet;
      });
      loadGitData();
    }
  };

  const handleDeleteUntrackedFile = async (filePath) => {
    const success = await gitOps.deleteUntrackedFile(filePath);
    if (success) {
      // Remove from selected files and refresh status
      setSelectedFiles(prev => {
        const newSet = new Set(prev);
        newSet.delete(filePath);
        return newSet;
      });
      loadGitData();
    }
  };

  // Commit operations
  const handleCommit = async () => {
    if (!commitMessage.trim() || selectedFiles.size === 0) return;

    const success = await gitOps.handleCommit(commitMessage, selectedFiles);
    if (success) {
      // Reset state after successful commit
      setCommitMessage('');
      setSelectedFiles(new Set());
      loadGitData();
    }
  };

  const handleCreateInitialCommit = async () => {
    const success = await gitOps.createInitialCommit();
    if (success) {
      loadGitData();
    }
  };

  const handleGenerateCommitMessage = async () => {
    const message = await gitOps.generateCommitMessage(selectedFiles, provider);
    if (message) {
      setCommitMessage(message);
    }
  };

  const confirmAndExecute = async () => {
    if (!confirmAction) return;

    const { type, file } = confirmAction;
    setConfirmAction(null);

    try {
      switch (type) {
        case 'discard':
          await handleDiscardChanges(file);
          break;
        case 'delete':
          await handleDeleteUntrackedFile(file);
          break;
        case 'commit':
          await handleCommit();
          break;
        case 'pull':
          await handlePull();
          break;
        case 'push':
          await handlePush();
          break;
        case 'publish':
          await handlePublish();
          break;
      }
    } catch (error) {
      console.error(`Error executing ${type}:`, error);
    }
  };

  const handleFileOpen = (filePath) => {
    gitOps.handleFileOpen(filePath, onFileOpen);
  };

  // Toggle functions
  const toggleFileExpanded = (filePath) => {
    setExpandedFiles(prev => {
      const newSet = new Set(prev);
      if (newSet.has(filePath)) {
        newSet.delete(filePath);
      } else {
        newSet.add(filePath);
      }
      return newSet;
    });
  };

  const toggleCommitExpanded = (commitHash) => {
    setExpandedCommits(prev => {
      const newSet = new Set(prev);
      if (newSet.has(commitHash)) {
        newSet.delete(commitHash);
      } else {
        newSet.add(commitHash);
        // Fetch diff for this commit if not already fetched
        if (!commitDiffs[commitHash]) {
          fetchCommitDiff(commitHash);
        }
      }
      return newSet;
    });
  };

  const fetchCommitDiff = async (commitHash) => {
    const diff = await gitOps.fetchCommitDiff(commitHash);
    if (diff) {
      setCommitDiffs(prev => ({
        ...prev,
        [commitHash]: diff
      }));
    }
  };

  const toggleFileSelected = (filePath) => {
    setSelectedFiles(prev => {
      const newSet = new Set(prev);
      if (newSet.has(filePath)) {
        newSet.delete(filePath);
      } else {
        newSet.add(filePath);
      }
      return newSet;
    });
  };

  if (!selectedProject) {
    return (
      <div className="h-full flex items-center justify-center text-gray-500 dark:text-gray-400">
        <p>Select a project to view source control</p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-background">
      {/* Header */}
      <div className={`flex items-center justify-between border-b border-gray-200 dark:border-gray-700 ${isMobile ? 'px-3 py-2' : 'px-4 py-3'}`}>
        <BranchSelector
          ref={dropdownRef}
          currentBranch={currentBranch}
          branches={branches}
          remoteStatus={remoteStatus}
          showDropdown={showBranchDropdown}
          isMobile={isMobile}
          onToggleDropdown={() => setShowBranchDropdown(!showBranchDropdown)}
          onSwitchBranch={handleSwitchBranch}
          onCreateNewBranch={() => {
            setShowNewBranchModal(true);
            setShowBranchDropdown(false);
          }}
        />

        <div className={`flex items-center ${isMobile ? 'gap-1' : 'gap-2'}`}>
          {/* Remote action buttons */}
          {remoteStatus?.hasRemote && (
            <>
              {!remoteStatus?.hasUpstream && (
                <button
                  onClick={() => setConfirmAction({
                    type: 'publish',
                    message: `Publish branch "${currentBranch}" to ${remoteStatus.remoteName}?`
                  })}
                  disabled={gitOps.isPublishing}
                  className="px-2 py-1 text-xs bg-purple-600 text-white rounded hover:bg-purple-700 disabled:opacity-50 flex items-center gap-1"
                >
                  <span>{gitOps.isPublishing ? 'Publishing...' : 'Publish'}</span>
                </button>
              )}
              {remoteStatus?.hasUpstream && !remoteStatus?.isUpToDate && remoteStatus.behind > 0 && (
                <button
                  onClick={() => setConfirmAction({
                    type: 'pull',
                    message: `Pull ${remoteStatus.behind} commit${remoteStatus.behind !== 1 ? 's' : ''} from ${remoteStatus.remoteName}?`
                  })}
                  disabled={gitOps.isPulling}
                  className="px-2 py-1 text-xs bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50"
                >
                  {gitOps.isPulling ? 'Pulling...' : `Pull ${remoteStatus.behind}`}
                </button>
              )}
              {remoteStatus?.hasUpstream && !remoteStatus?.isUpToDate && remoteStatus.ahead > 0 && (
                <button
                  onClick={() => setConfirmAction({
                    type: 'push',
                    message: `Push ${remoteStatus.ahead} commit${remoteStatus.ahead !== 1 ? 's' : ''} to ${remoteStatus.remoteName}?`
                  })}
                  disabled={gitOps.isPushing}
                  className="px-2 py-1 text-xs bg-orange-600 text-white rounded hover:bg-orange-700 disabled:opacity-50"
                >
                  {gitOps.isPushing ? 'Pushing...' : `Push ${remoteStatus.ahead}`}
                </button>
              )}
            </>
          )}

          <button
            onClick={loadGitData}
            disabled={gitOps.isLoading}
            className={`hover:bg-gray-100 dark:hover:bg-gray-800 rounded ${isMobile ? 'p-1' : 'p-1.5'}`}
          >
            <RefreshCw className={`${gitOps.isLoading ? 'animate-spin' : ''} ${isMobile ? 'w-3 h-3' : 'w-4 h-4'}`} />
          </button>
        </div>
      </div>

      {/* Git Repository Not Found Message */}
      {gitStatus?.error ? (
        <div className="flex-1 flex flex-col items-center justify-center text-gray-500 dark:text-gray-400 px-6 py-12">
          <GitBranch className="w-20 h-20 mb-6 opacity-30" />
          <h3 className="text-xl font-medium mb-3 text-center">{gitStatus.error}</h3>
          {gitStatus.details && (
            <p className="text-sm text-center leading-relaxed mb-6 max-w-md">{gitStatus.details}</p>
          )}
          <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-800 max-w-md">
            <p className="text-sm text-blue-700 dark:text-blue-300 text-center">
              <strong>Tip:</strong> Run <code className="bg-blue-100 dark:bg-blue-900 px-2 py-1 rounded font-mono text-xs">git init</code> in your project directory to initialize git source control.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Tab Navigation */}
          <div className={`flex border-b border-gray-200 dark:border-gray-700 transition-all duration-300 ease-in-out ${
            expandedFiles.size === 0
              ? 'max-h-16 opacity-100 translate-y-0'
              : 'max-h-0 opacity-0 -translate-y-2 overflow-hidden'
          }`}>
            <button
              onClick={() => setActiveView('changes')}
              className={`flex-1 px-4 py-2 text-sm font-medium transition-colors ${
                activeView === 'changes'
                  ? 'text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <div className="flex items-center justify-center gap-2">
                <FileText className="w-4 h-4" />
                <span>Changes</span>
              </div>
            </button>
            <button
              onClick={() => setActiveView('history')}
              className={`flex-1 px-4 py-2 text-sm font-medium transition-colors ${
                activeView === 'history'
                  ? 'text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <div className="flex items-center justify-center gap-2">
                <History className="w-4 h-4" />
                <span>History</span>
              </div>
            </button>
          </div>

          {/* Changes View */}
          {activeView === 'changes' && (
            <>
              {/* Commit Area */}
              <div className={`transition-all duration-300 ease-in-out ${
                expandedFiles.size === 0
                  ? 'max-h-96 opacity-100 translate-y-0'
                  : 'max-h-0 opacity-0 -translate-y-2 overflow-hidden'
              }`}>
                <CommitArea
                  commitMessage={commitMessage}
                  selectedFiles={selectedFiles}
                  isCommitting={gitOps.isCommitting}
                  isGeneratingMessage={gitOps.isGeneratingMessage}
                  isCollapsed={isCommitAreaCollapsed}
                  isMobile={isMobile}
                  textareaRef={textareaRef}
                  onCommitMessageChange={setCommitMessage}
                  onCommit={() => setConfirmAction({
                    type: 'commit',
                    message: `Commit ${selectedFiles.size} file${selectedFiles.size !== 1 ? 's' : ''} with message: "${commitMessage.trim()}"?`
                  })}
                  onGenerateMessage={handleGenerateCommitMessage}
                  onToggleCollapsed={setIsCommitAreaCollapsed}
                />
              </div>

              {/* File Selection Controls */}
              {gitStatus && !gitStatus.error && (
                <div className={`border-b border-gray-200 dark:border-gray-700 flex items-center justify-between transition-all duration-300 ease-in-out ${isMobile ? 'px-3 py-1.5' : 'px-4 py-2'} ${
                  expandedFiles.size === 0
                    ? 'max-h-16 opacity-100 translate-y-0'
                    : 'max-h-0 opacity-0 -translate-y-2 overflow-hidden'
                }`}>
                  <span className={`text-gray-600 dark:text-gray-400 ${isMobile ? 'text-xs' : 'text-xs'}`}>
                    {selectedFiles.size} of {(gitStatus?.modified?.length || 0) + (gitStatus?.added?.length || 0) + (gitStatus?.deleted?.length || 0) + (gitStatus?.untracked?.length || 0)} {isMobile ? '' : 'files'} selected
                  </span>
                  <div className={`flex ${isMobile ? 'gap-1' : 'gap-2'}`}>
                    <button
                      onClick={() => {
                        const allFiles = new Set([
                          ...(gitStatus?.modified || []),
                          ...(gitStatus?.added || []),
                          ...(gitStatus?.deleted || []),
                          ...(gitStatus?.untracked || [])
                        ]);
                        setSelectedFiles(allFiles);
                      }}
                      className={`text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 ${isMobile ? 'text-xs' : 'text-xs'}`}
                    >
                      {isMobile ? 'All' : 'Select All'}
                    </button>
                    <span className="text-gray-300 dark:text-gray-600">|</span>
                    <button
                      onClick={() => setSelectedFiles(new Set())}
                      className={`text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 ${isMobile ? 'text-xs' : 'text-xs'}`}
                    >
                      {isMobile ? 'None' : 'Deselect All'}
                    </button>
                  </div>
                </div>
              )}

              {/* Status Legend Toggle - Hide on mobile by default */}
              {!gitStatus?.error && !isMobile && (
                <div className="border-b border-gray-200 dark:border-gray-700">
                  <button
                    onClick={() => setShowLegend(!showLegend)}
                    className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-750 text-xs text-gray-600 dark:text-gray-400 flex items-center justify-center gap-1"
                  >
                    <Info className="w-3 h-3" />
                    <span>File Status Guide</span>
                    {showLegend ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  </button>

                  {showLegend && (
                    <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 text-xs">
                      <div className={`${isMobile ? 'grid grid-cols-2 gap-3 justify-items-center' : 'flex justify-center gap-6'}`}>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-5 h-5 bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300 rounded border border-yellow-200 dark:border-yellow-800 font-bold text-xs">M</span>
                          <span className="text-gray-600 dark:text-gray-400 italic">Modified</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-5 h-5 bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300 rounded border border-green-200 dark:border-green-800 font-bold text-xs">A</span>
                          <span className="text-gray-600 dark:text-gray-400 italic">Added</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-5 h-5 bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300 rounded border border-red-200 dark:border-red-800 font-bold text-xs">D</span>
                          <span className="text-gray-600 dark:text-gray-400 italic">Deleted</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-5 h-5 bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 rounded border border-gray-300 dark:border-gray-600 font-bold text-xs">U</span>
                          <span className="text-gray-600 dark:text-gray-400 italic">Untracked</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* File List - Changes View */}
          {activeView === 'changes' && !gitStatus?.error && (
            <div className={`flex-1 overflow-y-auto ${isMobile ? 'pb-mobile-nav' : ''}`}>
              {gitOps.isLoading ? (
                <div className="flex items-center justify-center h-32">
                  <RefreshCw className="w-6 h-6 animate-spin text-gray-400" />
                </div>
              ) : gitStatus?.hasCommits === false ? (
                <div className="flex flex-col items-center justify-center p-8 text-center">
                  <GitBranch className="w-16 h-16 mb-4 opacity-30 text-gray-400 dark:text-gray-500" />
                  <h3 className="text-lg font-medium mb-2 text-gray-900 dark:text-white">No commits yet</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-6 max-w-md">
                    This repository doesn't have any commits yet. Create your first commit to start tracking changes.
                  </p>
                  <button
                    onClick={handleCreateInitialCommit}
                    disabled={gitOps.isCreatingInitialCommit}
                    className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {gitOps.isCreatingInitialCommit ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Creating Initial Commit...</span>
                      </>
                    ) : (
                      <>
                        <GitCommit className="w-4 h-4" />
                        <span>Create Initial Commit</span>
                      </>
                    )}
                  </button>
                </div>
              ) : !gitStatus || (!gitStatus.modified?.length && !gitStatus.added?.length && !gitStatus.deleted?.length && !gitStatus.untracked?.length) ? (
                <div className="flex flex-col items-center justify-center h-32 text-gray-500 dark:text-gray-400">
                  <GitCommit className="w-12 h-12 mb-2 opacity-50" />
                  <p className="text-sm">No changes detected</p>
                </div>
              ) : (
                <div className={isMobile ? 'pb-4' : ''}>
                  {gitStatus.modified?.map(file => (
                    <FileChangeItem
                      key={file}
                      filePath={file}
                      status='M'
                      isExpanded={expandedFiles.has(file)}
                      isSelected={selectedFiles.has(file)}
                      diff={gitDiff[file]}
                      isMobile={isMobile}
                      wrapText={wrapText}
                      onToggleExpanded={toggleFileExpanded}
                      onToggleSelected={toggleFileSelected}
                      onFileOpen={handleFileOpen}
                      onConfirmAction={setConfirmAction}
                      onWrapToggle={setWrapText}
                    />
                  ))}
                  {gitStatus.added?.map(file => (
                    <FileChangeItem
                      key={file}
                      filePath={file}
                      status='A'
                      isExpanded={expandedFiles.has(file)}
                      isSelected={selectedFiles.has(file)}
                      diff={gitDiff[file]}
                      isMobile={isMobile}
                      wrapText={wrapText}
                      onToggleExpanded={toggleFileExpanded}
                      onToggleSelected={toggleFileSelected}
                      onFileOpen={handleFileOpen}
                      onConfirmAction={setConfirmAction}
                      onWrapToggle={setWrapText}
                    />
                  ))}
                  {gitStatus.deleted?.map(file => (
                    <FileChangeItem
                      key={file}
                      filePath={file}
                      status='D'
                      isExpanded={expandedFiles.has(file)}
                      isSelected={selectedFiles.has(file)}
                      diff={gitDiff[file]}
                      isMobile={isMobile}
                      wrapText={wrapText}
                      onToggleExpanded={toggleFileExpanded}
                      onToggleSelected={toggleFileSelected}
                      onFileOpen={handleFileOpen}
                      onConfirmAction={setConfirmAction}
                      onWrapToggle={setWrapText}
                    />
                  ))}
                  {gitStatus.untracked?.map(file => (
                    <FileChangeItem
                      key={file}
                      filePath={file}
                      status='U'
                      isExpanded={expandedFiles.has(file)}
                      isSelected={selectedFiles.has(file)}
                      diff={gitDiff[file]}
                      isMobile={isMobile}
                      wrapText={wrapText}
                      onToggleExpanded={toggleFileExpanded}
                      onToggleSelected={toggleFileSelected}
                      onFileOpen={handleFileOpen}
                      onConfirmAction={setConfirmAction}
                      onWrapToggle={setWrapText}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* History View */}
          {activeView === 'history' && !gitStatus?.error && (
            <div className={`flex-1 overflow-y-auto ${isMobile ? 'pb-mobile-nav' : ''}`}>
              {gitOps.isLoading ? (
                <div className="flex items-center justify-center h-32">
                  <RefreshCw className="w-6 h-6 animate-spin text-gray-400" />
                </div>
              ) : recentCommits.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-32 text-gray-500 dark:text-gray-400">
                  <History className="w-12 h-12 mb-2 opacity-50" />
                  <p className="text-sm">No commits found</p>
                </div>
              ) : (
                <div className={isMobile ? 'pb-4' : ''}>
                  {recentCommits.map(commit => (
                    <CommitHistoryItem
                      key={commit.hash}
                      commit={commit}
                      isExpanded={expandedCommits.has(commit.hash)}
                      diff={commitDiffs[commit.hash]}
                      onToggleExpanded={() => toggleCommitExpanded(commit.hash)}
                      isMobile={isMobile}
                      wrapText={wrapText}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Modals */}
      <NewBranchModal
        isVisible={showNewBranchModal}
        branchName={newBranchName}
        currentBranch={currentBranch}
        isCreating={gitOps.isCreatingBranch}
        onBranchNameChange={setNewBranchName}
        onCreateBranch={handleCreateBranch}
        onClose={() => {
          setShowNewBranchModal(false);
          setNewBranchName('');
        }}
      />

      <ConfirmationModal
        confirmAction={confirmAction}
        onConfirm={confirmAndExecute}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}

export default GitPanel;