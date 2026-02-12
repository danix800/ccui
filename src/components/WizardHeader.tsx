import { X, Sparkles } from 'lucide-react';
import React from 'react';

interface WizardStep {
  id: number;
  title: string;
  description: string;
}

interface WizardHeaderProps {
  currentStep?: number;
  onClose?: () => void;
  steps?: WizardStep[];
  totalSteps?: number;
}

const WizardHeader: React.FC<WizardHeaderProps> = ({ currentStep, totalSteps, steps, onClose }) => {
  return (
    <div className="flex items-center justify-between p-4 md:p-6 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
      <div className="flex items-center gap-3">
        <Sparkles className="w-6 h-6 text-blue-600" />
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">
            TaskMaster Setup Wizard
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Step {currentStep} of {totalSteps}:{' '}
            {currentStep ? steps?.[currentStep - 1]?.description : ''}
          </p>
        </div>
      </div>

      <button
        onClick={onClose}
        className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md transition-colors"
        title="Close"
      >
        <X className="w-5 h-5" />
      </button>
    </div>
  );
};

export default WizardHeader;
