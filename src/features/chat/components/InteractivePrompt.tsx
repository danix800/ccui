import React from 'react';

/** Message type for interactive prompts */
interface InteractiveMessage {
  content: string;
  [key: string]: unknown;
}

interface InteractivePromptProps {
  message?: InteractiveMessage;
}

/**
 * InteractivePrompt component - Renders interactive prompts from the CLI
 * @component
 */
const InteractivePrompt: React.FC<InteractivePromptProps> = ({
  message,
}: InteractivePromptProps) => {
  if (!message) return null;

  const lines = String(message.content || '').split('\n');
  const promptIndex = lines.findIndex(
    (line: string) => line.includes('Do you want to proceed?') || line.includes('?')
  );
  const beforePrompt = promptIndex > 0 ? lines.slice(0, promptIndex).join('\n') : '';
  const promptLines = promptIndex >= 0 ? lines.slice(promptIndex) : lines;

  // Extract the question and options
  const questionLine =
    promptLines.find(
      (line: string) => line.includes('Do you want to proceed?') || line.includes('?')
    ) || '';
  const options: Array<{ number: string; text: string }> = [];

  // Parse numbered options (1. Yes, 2. No, etc.) - same logic as v1-baseline
  promptLines.forEach((line: string) => {
    const optionMatch = line.match(/^\s*(\d+)\.\s+(.+)$/);
    if (optionMatch) {
      options.push({
        number: optionMatch[1],
        text: optionMatch[2].trim(),
      });
    }
  });

  // Find which option was selected (usually indicated by "> 1" or similar) - v1-baseline logic
  const selectedMatch = String(message.content || '').match(/>\s*(\d+)/);
  const selectedOption = selectedMatch ? selectedMatch[1] : null;

  return (
    <div className="space-y-3">
      {beforePrompt && (
        <div className="bg-gray-900 dark:bg-gray-950 text-gray-100 rounded-lg p-3 font-mono text-xs overflow-x-auto">
          <pre className="whitespace-pre-wrap break-words">{beforePrompt}</pre>
        </div>
      )}
      <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 bg-amber-500 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
            <svg
              className="w-5 h-5 text-white"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </div>
          <div className="flex-1">
            <h4 className="font-semibold text-amber-900 dark:text-amber-100 text-base mb-2">
              Interactive Prompt
            </h4>
            <p className="text-sm text-amber-800 dark:text-amber-200 mb-4">{questionLine}</p>

            {/* Option buttons */}
            <div className="space-y-2 mb-4">
              {options.map((option) => (
                <button
                  key={option.number}
                  className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-all ${
                    selectedOption === option.number
                      ? 'bg-amber-600 dark:bg-amber-700 text-white border-amber-600 dark:border-amber-700 shadow-md'
                      : 'bg-white dark:bg-gray-800 text-amber-900 dark:text-amber-100 border-amber-300 dark:border-amber-700 hover:border-amber-400 dark:hover:border-amber-600 hover:shadow-sm'
                  } ${selectedOption ? 'cursor-default' : 'cursor-not-allowed opacity-75'}`}
                  disabled
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                        selectedOption === option.number
                          ? 'bg-white/20'
                          : 'bg-amber-100 dark:bg-amber-800/50'
                      }`}
                    >
                      {option.number}
                    </span>
                    <span className="text-sm sm:text-base font-medium flex-1">{option.text}</span>
                    {selectedOption === option.number && (
                      <svg
                        className="w-5 h-5 flex-shrink-0"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fillRule="evenodd"
                          d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                          clipRule="evenodd"
                        />
                      </svg>
                    )}
                  </div>
                </button>
              ))}
            </div>

            {selectedOption && (
              <div className="bg-amber-100 dark:bg-amber-800/30 rounded-lg p-3">
                <p className="text-amber-900 dark:text-amber-100 text-sm font-medium mb-1">
                  ✓ Claude selected option {selectedOption}
                </p>
                <p className="text-amber-800 dark:text-amber-200 text-xs">
                  In the CLI, you would select this option interactively using arrow keys or by
                  typing the number.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default InteractivePrompt;
