import { Check } from 'lucide-react';
import React from 'react';

type OnboardingStep = {
  title: string;
  required?: boolean;
  icon: React.ElementType<{ className?: string }>;
};

interface ProgressStepsProps {
  currentStep: number;
  steps: OnboardingStep[];
}

const ProgressSteps: React.FC<ProgressStepsProps> = ({ steps, currentStep }) => {
  return (
    <div className="mb-8">
      <div className="flex items-center justify-between">
        {steps.map((step, index) => (
          <React.Fragment key={index}>
            <div className="flex flex-col items-center flex-1">
              <div
                className={`w-12 h-12 rounded-full flex items-center justify-center border-2 transition-colors duration-200 ${
                  index < currentStep
                    ? 'bg-green-500 border-green-500 text-white'
                    : index === currentStep
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-background border-border text-muted-foreground'
                }`}
              >
                {index < currentStep ? (
                  <Check className="w-6 h-6" />
                ) : typeof step.icon === 'function' ? (
                  <step.icon />
                ) : (
                  <step.icon className="w-6 h-6" />
                )}
              </div>
              <div className="mt-2 text-center">
                <p
                  className={`text-sm font-medium ${
                    index === currentStep ? 'text-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {step.title}
                </p>
                {step.required && <span className="text-xs text-red-500">Required</span>}
              </div>
            </div>
            {index < steps.length - 1 && (
              <div
                className={`flex-1 h-0.5 mx-2 transition-colors duration-200 ${
                  index < currentStep ? 'bg-green-500' : 'bg-border'
                }`}
              />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

export default ProgressSteps;
