import { ChevronLeft, ChevronRight } from 'lucide-react';
import React from 'react';

interface WizardFooterProps {
  currentStep?: number;
  handleNext?: () => void;
  handlePrevious?: () => void;
  loading?: boolean;
  totalSteps?: number;
}

const WizardFooter: React.FC<WizardFooterProps> = ({
  currentStep,
  totalSteps,
  loading,
  handlePrevious,
  handleNext,
}) => {
  return (
    <div className="flex items-center justify-between p-4 md:p-6 border-t border-gray-200 dark:border-gray-700 flex-shrink-0">
      <button
        onClick={handlePrevious}
        disabled={currentStep === 1}
        className="flex items-center gap-2 px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <ChevronLeft className="w-4 h-4" />
        Previous
      </button>

      <div className="text-sm text-gray-500 dark:text-gray-400">
        {currentStep} of {totalSteps}
      </div>

      <button
        onClick={handleNext}
        disabled={loading}
        className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {loading ? (
          <>
            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
            {currentStep === totalSteps ? 'Setting up...' : 'Processing...'}
          </>
        ) : (
          <>
            {currentStep === totalSteps ? 'Complete Setup' : 'Next'}
            <ChevronRight className="w-4 h-4" />
          </>
        )}
      </button>
    </div>
  );
};

export default WizardFooter;
