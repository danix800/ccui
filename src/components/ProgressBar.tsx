import React from 'react';
import { CheckCircle } from 'lucide-react';
import { cn } from '../lib/utils';

interface ProgressStep {
  id: number;
  title: string;
}

interface ProgressBarProps {
  currentStep: number;
  steps: ProgressStep[];
}

const ProgressBar: React.FC<ProgressBarProps> = ({ currentStep, steps }) => {
  return (
    <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-gray-700">
      <div className="flex items-center justify-between mb-2">
        {steps.map((step, index) => (
          <div key={step.id} className="flex items-center">
            <div className={cn(
              'w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors',
              currentStep > step.id
                ? 'bg-green-500 text-white'
                : currentStep === step.id
                ? 'bg-blue-500 text-white'
                : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
            )}>
              {currentStep > step.id ? (
                <CheckCircle className="w-4 h-4" />
              ) : (
                step.id
              )}
            </div>
            {index < steps.length - 1 && (
              <div className={cn(
                'w-16 h-1 mx-2 rounded',
                currentStep > step.id
                  ? 'bg-green-500'
                  : 'bg-gray-200 dark:bg-gray-700'
              )} />
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs text-gray-600 dark:text-gray-400">
        {steps.map(step => (
          <span key={step.id} className="text-center">
            {step.title}
          </span>
        ))}
      </div>
    </div>
  );
};

export default ProgressBar;