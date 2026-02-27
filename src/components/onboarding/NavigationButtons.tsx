import { ChevronLeft, ChevronRight, Check, Loader2 } from 'lucide-react';
import React from 'react';

interface NavigationButtonsProps {
  currentStep: number;
  isStepValid?: boolean;
  isSubmitting?: boolean;
  onFinish?: () => void;
  onNextStep?: () => void;
  onPrevStep?: () => void;
  stepsLength: number;
}

const NavigationButtons: React.FC<NavigationButtonsProps> = ({
  currentStep,
  stepsLength,
  isStepValid,
  isSubmitting,
  onPrevStep,
  onNextStep,
  onFinish,
}) => {
  return (
    <div className="flex items-center justify-between mt-8 pt-6 border-t border-border">
      <button
        onClick={onPrevStep}
        disabled={currentStep === 0 || isSubmitting}
        className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-200"
      >
        <ChevronLeft className="w-4 h-4" />
        Previous
      </button>

      <div className="flex items-center gap-3">
        {currentStep < stepsLength - 1 ? (
          <button
            onClick={onNextStep}
            disabled={!isStepValid || isSubmitting}
            className="flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors duration-200"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                Next
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>
        ) : (
          <button
            onClick={onFinish}
            disabled={isSubmitting}
            className="flex items-center gap-2 px-6 py-3 bg-green-600 hover:bg-green-700 disabled:bg-green-400 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors duration-200"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Completing...
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                Complete Setup
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
};

export default NavigationButtons;
