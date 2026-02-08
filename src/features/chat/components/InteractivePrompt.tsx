import React from 'react';

interface InteractivePromptProps {
  message?: Message;
}

/**
 * InteractivePrompt component - Renders interactive prompts from the CLI
 * @component
 */
const InteractivePrompt: React.FC<InteractivePromptProps> = ({  message  }: InteractivePromptProps) => {
  const lines = message.content.split('\n').filter(line => line.trim());
  const questionLine = lines.find(line => line.includes('?')) || lines[0] || '';
  const options = [];

  // Parse the menu options
  lines.forEach(line => {
    // Match lines like "❯ 1. Yes" or "  2. No"
    const optionMatch = line.match(/[❯\s]*(\d+)\.\s+(.+)/);
    if (optionMatch) {
      const isSelected = line.includes('❯');
      options.push({
        number: optionMatch[1],
        text: optionMatch[2].trim(),
        isSelected
      });
    }
  });

  return (
    <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 bg-amber-500 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
          <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <div className="flex-1">
          <h4 className="font-semibold text-amber-900 dark:text-amber-100 text-base mb-3">
            Interactive Prompt
          </h4>

          <p className="text-sm text-amber-800 dark:text-amber-200 mb-4">
            {questionLine}
          </p>

          {/* Option buttons */}
          <div className="space-y-2 mb-4">
            {options.map((option) => (
              <button
                key={option.number}
                className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-all ${
                  option.isSelected
                    ? 'bg-amber-600 dark:bg-amber-700 text-white border-amber-600 dark:border-amber-700 shadow-md'
                    : 'bg-white dark:bg-gray-800 text-amber-900 dark:text-amber-100 border-amber-300 dark:border-amber-700'
                } cursor-not-allowed opacity-75`}
                disabled
              >
                <div className="flex items-center gap-3">
                  <span className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                    option.isSelected
                      ? 'bg-white/20'
                      : 'bg-amber-100 dark:bg-amber-800/50'
                  }`}>
                    {option.number}
                  </span>
                  <span className="text-sm sm:text-base font-medium flex-1">
                    {option.text}
                  </span>
                  {option.isSelected && (
                    <span className="text-lg">❯</span>
                  )}
                </div>
              </button>
            ))}
          </div>

          <div className="bg-amber-100 dark:bg-amber-800/30 rounded-lg p-3">
            <p className="text-amber-900 dark:text-amber-100 text-sm font-medium mb-1">
              ⏳ Waiting for your response in the CLI
            </p>
            <p className="text-amber-800 dark:text-amber-200 text-xs">
              Please select an option in your terminal where Claude is running.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default InteractivePrompt;