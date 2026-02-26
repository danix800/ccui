import { Check } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

interface ProgressIndicatorProps {
  step: number;
}

const ProgressIndicator: React.FC<ProgressIndicatorProps> = ({ step }) => {
  const { t } = useTranslation();

  return (
    <div className="px-6 pt-4 pb-2">
      <div className="flex items-center justify-between">
        {[1, 2, 3].map((s) => (
          <React.Fragment key={s}>
            <div className="flex items-center gap-2">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center font-medium text-sm ${
                  s < step
                    ? 'bg-green-500 text-white'
                    : s === step
                      ? 'bg-blue-500 text-white'
                      : 'bg-gray-200 dark:bg-gray-700 text-gray-500'
                }`}
              >
                {s < step ? <Check className="w-4 h-4" /> : s}
              </div>
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300 hidden sm:inline">
                {s === 1
                  ? t('projectWizard.steps.type')
                  : s === 2
                    ? t('projectWizard.steps.configure')
                    : t('projectWizard.steps.confirm')}
              </span>
            </div>
            {s < 3 && (
              <div
                className={`flex-1 h-1 mx-2 rounded ${
                  s < step ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-700'
                }`}
              />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

export default ProgressIndicator;
