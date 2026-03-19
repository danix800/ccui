import {
  X,
  ChevronRight,
  ChevronLeft,
  Check,
  Loader2,
  AlertCircle,
  FolderPlus,
} from 'lucide-react';
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

interface ProjectCreationWizardProps {
  onClose?: () => void;
  onProjectCreated?: () => void;
}

// Extracted components

// Extracted hooks

import ConfirmationStep from '@/components/ProjectWizard/ConfirmationStep';
import FolderBrowserModal from '@/components/ProjectWizard/FolderBrowserModal';
import ProgressIndicator from '@/components/ProjectWizard/ProgressIndicator';
import WorkspaceConfiguration from '@/components/ProjectWizard/WorkspaceConfiguration';
import WorkspaceTypeSelection from '@/components/ProjectWizard/WorkspaceTypeSelection';
import { Button } from '@/components/ui/button';
import { useGithubTokens } from '@/features/git/hooks/useGithubTokens';
import { useFolderBrowser } from '@/hooks/useFileOperations';
import { usePathSuggestions } from '@/hooks/usePathSuggestions';
import { useProjectCreation } from '@/hooks/useProjects';
import { useWizardState } from '@/hooks/useWizardState';

export interface PathSuggestion {
  name: string;
  path: string;
  // isDirectory: boolean;
}

const ProjectCreationWizard: React.FC<ProjectCreationWizardProps> = ({
  onClose,
  onProjectCreated,
}) => {
  const { t } = useTranslation();

  // Extract state management to custom hooks
  const {
    step,
    setStep,
    workspaceType,
    setWorkspaceType,
    workspacePath,
    setWorkspacePath,
    githubUrl,
    setGithubUrl,
    selectedGithubToken,
    setSelectedGithubToken,
    tokenMode,
    setTokenMode,
    newGithubToken,
    setNewGithubToken,
    error,
    setError,
  } = useWizardState();

  // GitHub tokens management
  const { availableTokens, loadingTokens } = useGithubTokens(step, workspaceType, githubUrl);

  // Path suggestions
  const { pathSuggestions, showPathDropdown, selectPathSuggestion } =
    usePathSuggestions(workspacePath);

  // Folder browser
  const folderBrowserProps = useFolderBrowser();

  // Project creation
  const { isCreating, cloneProgress, handleNext, handleBack, handleCreate } = useProjectCreation();

  // Close on Escape key (unless creating)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isCreating) {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isCreating, onClose]);

  // Auto-select first token if available
  useEffect(() => {
    if (availableTokens.length > 0 && !selectedGithubToken) {
      setSelectedGithubToken(availableTokens[0].id.toString());
    }
  }, [availableTokens, selectedGithubToken, setSelectedGithubToken]);

  const handleNextStep = (): void => {
    handleNext(step, setStep, setError, workspaceType, workspacePath);
  };

  const handleBackStep = (): void => {
    handleBack(step, setStep, setError);
  };

  const handleProjectCreate = (): void => {
    handleCreate({
      workspaceType,
      workspacePath,
      githubUrl,
      tokenMode,
      selectedGithubToken,
      newGithubToken,
      onProjectCreated,
      onClose: onClose ?? (() => {}),
      setError,
    });
  };

  return (
    <div
      className="fixed top-0 left-0 right-0 bottom-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[60] p-0 sm:p-4"
      onClick={() => {
        if (!isCreating) onClose?.();
      }}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-none sm:rounded-lg shadow-xl w-full h-full sm:h-auto sm:max-w-2xl border-0 sm:border border-gray-200 dark:border-gray-700 overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-blue-100 dark:bg-blue-900/50 rounded-lg flex items-center justify-center">
              <FolderPlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              {t('projectWizard.title')}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700"
            disabled={isCreating}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Progress Indicator */}
        <ProgressIndicator step={step} />

        {/* Content */}
        <div className="p-6 space-y-6 min-h-[300px]">
          {/* Error Display */}
          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
              </div>
            </div>
          )}

          {/* Step 1: Choose workspace type */}
          {step === 1 && (
            <WorkspaceTypeSelection
              workspaceType={workspaceType}
              setWorkspaceType={setWorkspaceType}
            />
          )}

          {/* Step 2: Configure workspace */}
          {step === 2 && (
            <WorkspaceConfiguration
              workspaceType={workspaceType}
              workspacePath={workspacePath}
              setWorkspacePath={setWorkspacePath}
              githubUrl={githubUrl}
              setGithubUrl={setGithubUrl}
              selectedGithubToken={selectedGithubToken}
              setSelectedGithubToken={setSelectedGithubToken}
              tokenMode={tokenMode}
              setTokenMode={setTokenMode}
              newGithubToken={newGithubToken}
              setNewGithubToken={setNewGithubToken}
              pathSuggestions={pathSuggestions}
              showPathDropdown={showPathDropdown}
              selectPathSuggestion={(suggestion: PathSuggestion) =>
                selectPathSuggestion(suggestion, setWorkspacePath)
              }
              openFolderBrowser={folderBrowserProps.openFolderBrowser}
              availableTokens={availableTokens}
              loadingTokens={loadingTokens}
            />
          )}

          {/* Step 3: Confirm */}
          {step === 3 && (
            <ConfirmationStep
              workspaceType={workspaceType}
              workspacePath={workspacePath}
              githubUrl={githubUrl}
              tokenMode={tokenMode}
              selectedGithubToken={selectedGithubToken}
              newGithubToken={newGithubToken}
              availableTokens={availableTokens}
              isCreating={isCreating}
              cloneProgress={cloneProgress}
            />
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-6 border-t border-gray-200 dark:border-gray-700">
          <Button
            variant="outline"
            onClick={step === 1 ? onClose : handleBackStep}
            disabled={isCreating}
          >
            {step === 1 ? (
              t('projectWizard.buttons.cancel')
            ) : (
              <>
                <ChevronLeft className="w-4 h-4 mr-1" />
                {t('projectWizard.buttons.back')}
              </>
            )}
          </Button>

          <Button
            onClick={step === 3 ? handleProjectCreate : handleNextStep}
            disabled={isCreating || (step === 1 && !workspaceType)}
          >
            {isCreating ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                {githubUrl
                  ? t('projectWizard.buttons.cloning', 'Cloning...')
                  : t('projectWizard.buttons.creating')}
              </>
            ) : step === 3 ? (
              <>
                <Check className="w-4 h-4 mr-1" />
                {t('projectWizard.buttons.createProject')}
              </>
            ) : (
              <>
                {t('projectWizard.buttons.next')}
                <ChevronRight className="w-4 h-4 ml-1" />
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Folder Browser Modal */}
      <FolderBrowserModal
        {...folderBrowserProps}
        workspaceType={workspaceType}
        setWorkspacePath={setWorkspacePath}
        setStep={setStep}
        setError={setError}
      />
    </div>
  );
};

export default ProjectCreationWizard;
