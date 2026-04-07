import { GitBranch, RefreshCw, History, FileText } from 'lucide-react';
import React, { useState, useEffect, useRef } from 'react';

import ConfirmationModal from '@/components/ConfirmationModal';
import GitFileList from '@/components/git/GitFileList';
import GitFileSelectionControls from '@/components/git/GitFileSelectionControls';
import GitHistoryView from '@/components/git/GitHistoryView';
import GitRemoteActions from '@/components/git/GitRemoteActions';
import GitStatusLegend from '@/components/git/GitStatusLegend';
import BranchSelector from '@/features/git/components/BranchSelector';
import CommitArea from '@/features/git/components/CommitArea';
import NewBranchModal from '@/features/git/components/NewBranchModal';
import { useGitOperations } from '@/features/git/hooks/useGitOperations';
import { useGitPanelOperations } from '@/hooks/git/useGitPanelOperations';
import { useGitStatus } from '@/hooks/git/useGitStatus';
import { createLogger } from '@/utils/logger';

import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { ProjectViewModel } from '@shared/models';

const log = createLogger('GitPanel');

interface ConfirmActionPayload {
  type: string;
  file?: string;
  message: string;
}

interface GitPanelProps {
  isMobile?: boolean;
  onFileOpen?: (path: string, diffInfo?: DiffInfo) => void;
  selectedProject: ProjectViewModel | null;
}

const GitPanel: React.FC<GitPanelProps> = ({ selectedProject, isMobile, onFileOpen }) => {
  // Use the extracted git operations hook
  const gitOps = useGitOperations(selectedProject ?? null);

  // Local state for UI interactions
  const [wrapText, setWrapText] = useState<boolean>(true);
  const [showLegend, setShowLegend] = useState<boolean>(false);
  const [activeView, setActiveView] = useState<string>('changes'); // 'changes' or 'history'
  const [isCommitAreaCollapsed, setIsCommitAreaCollapsed] = useState<boolean>(isMobile ?? false);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionPayload | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Use extracted hooks
  const gitStatusHook = useGitStatus(selectedProject, gitOps, activeView);
  // Consolidated hook for branch and commit operations
  const gitPanelOps = useGitPanelOperations(gitOps, gitStatusHook.loadGitData);

  // Load commit history when switching to history view
  useEffect(() => {
    if (activeView === 'history') {
      gitPanelOps.loadCommitHistory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView]);

  // Remote operations
  const handlePull = async (): Promise<void> => {
    const success = await gitOps.handlePull();
    if (success) {
      gitStatusHook.loadGitData();
    }
  };

  const handlePush = async (): Promise<void> => {
    const success = await gitOps.handlePush();
    if (success) {
      gitStatusHook.loadGitData();
    }
  };

  const handlePublish = async (): Promise<void> => {
    const success = await gitOps.handlePublish(gitStatusHook.currentBranch);
    if (success) {
      gitStatusHook.loadGitData();
    }
  };

  // File operations
  const handleDiscardChanges = async (filePath: string) => {
    const success = await gitOps.discardChanges(filePath);
    if (success) {
      gitStatusHook.handleFileOperationSuccess(filePath);
    }
  };

  const handleDeleteUntrackedFile = async (filePath: string) => {
    const success = await gitOps.deleteUntrackedFile(filePath);
    if (success) {
      gitStatusHook.handleFileOperationSuccess(filePath);
    }
  };

  const confirmAndExecute = async () => {
    if (!confirmAction) return;

    const { type, file } = confirmAction;
    setConfirmAction(null);

    try {
      switch (type) {
        case 'discard':
          if (file) await handleDiscardChanges(file);
          break;
        case 'delete':
          if (file) await handleDeleteUntrackedFile(file);
          break;
        case 'commit':
          await gitPanelOps.handleCommit(gitStatusHook.selectedFiles);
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
      log.error('error executing action', { type, err: error });
    }
  };

  const handleFileOpen = (filePath: string) => {
    if (onFileOpen) {
      gitOps.handleFileOpen(filePath, onFileOpen);
    }
  };

  // Wrapper function for setting confirm action
  const handleSetConfirmAction = (action: ConfirmActionPayload) => {
    setConfirmAction(action);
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
      <div
        className={`flex items-center justify-between border-b border-gray-200 dark:border-gray-700 ${isMobile ? 'px-3 py-2' : 'px-4 py-3'}`}
      >
        <BranchSelector
          ref={gitPanelOps.dropdownRef}
          currentBranch={gitStatusHook.currentBranch}
          branches={gitStatusHook.branches}
          remoteStatus={gitStatusHook.remoteStatus}
          showDropdown={gitPanelOps.showBranchDropdown}
          isMobile={isMobile}
          onToggleDropdown={() =>
            gitPanelOps.setShowBranchDropdown(!gitPanelOps.showBranchDropdown)
          }
          onSwitchBranch={(branchName) =>
            gitPanelOps.handleSwitchBranch(branchName, gitStatusHook.setCurrentBranch)
          }
          onCreateNewBranch={gitPanelOps.openNewBranchModal}
        />

        <div className={`flex items-center ${isMobile ? 'gap-1' : 'gap-2'}`}>
          <GitRemoteActions
            remoteStatus={gitStatusHook.remoteStatus}
            currentBranch={gitStatusHook.currentBranch}
            gitOps={gitOps}
            onConfirmAction={handleSetConfirmAction}
            isMobile={isMobile}
          />

          <button
            onClick={gitStatusHook.loadGitData}
            disabled={gitOps.isLoading}
            className={`hover:bg-gray-100 dark:hover:bg-gray-800 rounded ${isMobile ? 'p-1' : 'p-1.5'}`}
          >
            <RefreshCw
              className={`${gitOps.isLoading ? 'animate-spin' : ''} ${isMobile ? 'w-3 h-3' : 'w-4 h-4'}`}
            />
          </button>
        </div>
      </div>

      {/* Git Repository Not Found Message */}
      {gitStatusHook.gitStatus?.error ? (
        <div className="flex-1 flex flex-col items-center justify-center text-gray-500 dark:text-gray-400 px-6 py-12">
          <GitBranch className="w-20 h-20 mb-6 opacity-30" />
          <h3 className="text-xl font-medium mb-3 text-center">{gitStatusHook.gitStatus.error}</h3>
          {gitStatusHook.gitStatus.details && (
            <p className="text-sm text-center leading-relaxed mb-6 max-w-md">
              {gitStatusHook.gitStatus.details}
            </p>
          )}
          <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-800 max-w-md">
            <p className="text-sm text-blue-700 dark:text-blue-300 text-center">
              <strong>Tip:</strong> Run{' '}
              <code className="bg-blue-100 dark:bg-blue-900 px-2 py-1 rounded font-mono text-xs">
                git init
              </code>{' '}
              in your project directory to initialize git source control.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Tab Navigation */}
          <div
            className={`flex border-b border-gray-200 dark:border-gray-700 transition-all duration-300 ease-in-out ${
              gitStatusHook.expandedFiles.size === 0
                ? 'max-h-16 opacity-100 translate-y-0'
                : 'max-h-0 opacity-0 -translate-y-2 overflow-hidden'
            }`}
          >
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
              <div
                className={`transition-all duration-300 ease-in-out ${
                  gitStatusHook.expandedFiles.size === 0
                    ? 'max-h-96 opacity-100 translate-y-0'
                    : 'max-h-0 opacity-0 -translate-y-2 overflow-hidden'
                }`}
              >
                <CommitArea
                  commitMessage={gitPanelOps.commitMessage}
                  selectedFiles={gitStatusHook.selectedFiles}
                  isCommitting={gitOps.isCommitting}
                  isGeneratingMessage={gitOps.isGeneratingMessage}
                  isCollapsed={isCommitAreaCollapsed}
                  isMobile={isMobile}
                  textareaRef={textareaRef}
                  onCommitMessageChange={gitPanelOps.setCommitMessage}
                  onCommit={() =>
                    setConfirmAction({
                      type: 'commit',
                      message: `Commit ${gitStatusHook.selectedFiles.size} file${gitStatusHook.selectedFiles.size !== 1 ? 's' : ''} with message: "${gitPanelOps.commitMessage.trim()}"?`,
                    })
                  }
                  onGenerateMessage={() =>
                    gitPanelOps.handleGenerateCommitMessage(gitStatusHook.selectedFiles)
                  }
                  onToggleCollapsed={setIsCommitAreaCollapsed}
                />
              </div>

              {/* File Selection Controls */}
              <GitFileSelectionControls
                gitStatus={gitStatusHook.gitStatus}
                selectedFiles={gitStatusHook.selectedFiles}
                isMobile={isMobile}
                expandedFiles={gitStatusHook.expandedFiles}
                onSelectAll={gitStatusHook.selectAllFiles}
                onDeselectAll={gitStatusHook.deselectAllFiles}
              />

              {/* Status Legend */}
              <GitStatusLegend
                showLegend={showLegend}
                onToggleLegend={() => setShowLegend(!showLegend)}
                isMobile={isMobile}
              />
            </>
          )}

          {/* File List - Changes View */}
          {activeView === 'changes' && !gitStatusHook.gitStatus?.error && (
            <div className={`flex-1 overflow-y-auto ${isMobile ? 'pb-mobile-nav' : ''}`}>
              <GitFileList
                gitStatus={gitStatusHook.gitStatus}
                gitDiff={gitStatusHook.gitDiff}
                selectedFiles={gitStatusHook.selectedFiles}
                expandedFiles={gitStatusHook.expandedFiles}
                isMobile={isMobile}
                wrapText={wrapText}
                gitOps={gitOps}
                onToggleExpanded={gitStatusHook.toggleFileExpanded}
                onToggleSelected={gitStatusHook.toggleFileSelected}
                onFileOpen={handleFileOpen}
                onConfirmAction={handleSetConfirmAction}
                onWrapToggle={setWrapText}
                onCreateInitialCommit={() => gitPanelOps.handleCreateInitialCommit()}
              />
            </div>
          )}

          {/* History View */}
          {activeView === 'history' && (
            <>
              {/* Status Legend for History View */}
              <GitStatusLegend
                showLegend={showLegend}
                onToggleLegend={() => setShowLegend(!showLegend)}
                isMobile={isMobile}
              />
            </>
          )}

          {/* History View Content */}
          {activeView === 'history' && !gitStatusHook.gitStatus?.error && (
            <div className={`flex-1 overflow-y-auto ${isMobile ? 'pb-mobile-nav' : ''}`}>
              <GitHistoryView
                recentCommits={gitPanelOps.recentCommits}
                expandedCommits={gitPanelOps.expandedCommits}
                commitDiffs={gitPanelOps.commitDiffs}
                isMobile={isMobile}
                wrapText={wrapText}
                gitOps={gitOps}
                hasMore={gitPanelOps.hasMoreCommits}
                onLoadMore={gitPanelOps.loadMoreCommits}
                onToggleCommitExpanded={gitPanelOps.toggleCommitExpanded}
              />
            </div>
          )}
        </>
      )}

      {/* Modals */}
      <NewBranchModal
        isVisible={gitPanelOps.showNewBranchModal}
        branchName={gitPanelOps.newBranchName}
        currentBranch={gitStatusHook.currentBranch}
        isCreating={gitOps.isCreatingBranch}
        onBranchNameChange={gitPanelOps.setNewBranchName}
        onCreateBranch={() => gitPanelOps.handleCreateBranch(gitStatusHook.setCurrentBranch)}
        onClose={gitPanelOps.closeNewBranchModal}
      />

      <ConfirmationModal
        confirmAction={confirmAction}
        onConfirm={confirmAndExecute}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};

export default GitPanel;
