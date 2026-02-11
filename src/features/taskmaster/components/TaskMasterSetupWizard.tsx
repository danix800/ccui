import React from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { useTaskMasterSetup } from '../hooks/useTaskOperations';
// @ts-expect-error - Wizard components to be created
import WizardHeader from './WizardHeader';
// @ts-expect-error - Wizard components to be created
import ProgressBar from './ProgressBar';
// @ts-expect-error - Wizard components to be created
import StepContent from './StepContent';
// @ts-expect-error - Wizard components to be created
import WizardFooter from './WizardFooter';
import type { Task } from '../types';
import type { Project } from '../../../../types/domain';

interface TaskMasterSetupWizardProps {
  className?: string;
  currentProject?: Project;
  isOpen?: boolean;
  onClose?: () => void;
  onComplete?: () => void;
}

const TaskMasterSetupWizard: React.FC<TaskMasterSetupWizardProps> = ({
  isOpen = true,
  onClose,
  onComplete,
  currentProject,
  className = '',
}: TaskMasterSetupWizardProps) => {
  const {
    currentStep,
    totalSteps,
    loading,
    error,
    setupData,
    setSetupData,
    handleNext,
    handlePrevious,
  } = useTaskMasterSetup(currentProject ?? null, onComplete, onClose);

  const steps = [
    {
      id: 1,
      title: 'Project Configuration',
      description: 'Configure basic TaskMaster settings for your project',
    },
    {
      id: 2,
      title: 'MCP Server Setup',
      description: 'Ensure TaskMaster MCP server is properly configured',
    },
    {
      id: 3,
      title: 'PRD Creation',
      description: 'Create or import a Product Requirements Document',
    },
    {
      id: 4,
      title: 'Complete Setup',
      description: 'Initialize TaskMaster and generate initial tasks',
    },
  ];

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop fixed inset-0 flex items-center justify-center z-[100] md:p-4 bg-black/50">
      <div
        className={cn(
          'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 md:rounded-lg shadow-xl',
          'w-full md:max-w-4xl h-full md:h-[90vh] flex flex-col',
          className
        )}
      >
        <WizardHeader
          currentStep={currentStep}
          totalSteps={totalSteps}
          steps={steps}
          onClose={onClose}
        />

        <ProgressBar currentStep={currentStep} steps={steps} />

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6">
          <StepContent
            currentStep={currentStep}
            setupData={setupData}
            setSetupData={setSetupData}
          />

          {error && (
            <div className="mt-4 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5" />
                <div>
                  <h4 className="font-medium text-red-900 dark:text-red-100 mb-1">Error</h4>
                  <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
                </div>
              </div>
            </div>
          )}
        </div>

        <WizardFooter
          currentStep={currentStep}
          totalSteps={totalSteps}
          loading={loading}
          handlePrevious={handlePrevious}
          handleNext={handleNext}
        />
      </div>
    </div>
  );
};

export default TaskMasterSetupWizard;
