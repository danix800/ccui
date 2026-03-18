import React, { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { PERMISSION_TIMEOUT_SECONDS, useCountdown } from '@/hooks/useCountdown';

import type { PermissionRequest } from '@/types/messageHandlers';

// ---------------------------------------------------------------------------
// Types matching the AskUserQuestion tool schema
// ---------------------------------------------------------------------------

interface QuestionOption {
  label: string;
  description?: string;
}

interface Question {
  question: string;
  header?: string;
  options: QuestionOption[];
  multiSelect?: boolean;
}

interface AskUserQuestionInput {
  questions: Question[];
  answers?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface AskUserQuestionToolProps {
  /** Raw JSON string of the tool input */
  toolInput: string;
  /** Raw tool result (present when already answered) */
  toolResult?: {
    isError?: boolean;
    content?: string;
    /** The updatedInput that was sent back through the permission flow (contains answers) */
    toolUseResult?: AskUserQuestionInput | unknown;
  } | null;
  /** Pending permission request matching this tool call (present when waiting for answer) */
  pendingRequest?: PermissionRequest;
  /** Callback to send the user's answer back through the permission flow */
  onAnswer?: (
    requestId: string,
    decision: { allow: boolean; updatedInput?: unknown; message?: string }
  ) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseInput(raw: string): AskUserQuestionInput | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      'questions' in parsed &&
      Array.isArray((parsed as AskUserQuestionInput).questions)
    ) {
      return parsed as AskUserQuestionInput;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Try to extract per-question answers from the tool result content string.
 * The AskUserQuestion tool result typically contains the user's answers in
 * a structured format. We attempt multiple heuristics to recover them.
 */
function extractAnswersFromResult(
  resultContent: string,
  questions: Question[]
): Record<string, string> {
  const answers: Record<string, string> = {};

  for (const q of questions) {
    // Try to find "{question text}" followed by an answer in the result
    // Common formats: "question: answer", "question → answer", etc.
    const escaped = q.question.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(`${escaped}\\s*[:：→]\\s*(.+?)(?:\\n|$)`, 'i'),
      new RegExp(`"${escaped}"\\s*[:：→]\\s*"?(.+?)"?(?:\\n|,|$)`, 'i'),
    ];

    for (const pattern of patterns) {
      const match = resultContent.match(pattern);
      if (match?.[1]) {
        answers[q.question] = match[1].trim().replace(/^["']|["']$/g, '');
        break;
      }
    }
  }

  // If we couldn't extract per-question answers, try to parse JSON from the content
  if (Object.keys(answers).length === 0) {
    try {
      const jsonMatch = resultContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed && typeof parsed === 'object') {
          for (const q of questions) {
            if (typeof parsed[q.question] === 'string') {
              answers[q.question] = parsed[q.question];
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return answers;
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

interface QuestionCardProps {
  question: Question;
  questionKey: string;
  selectedValues: string[];
  otherText: string;
  isAnswered: boolean;
  onSelect: (value: string) => void;
  onOtherTextChange: (text: string) => void;
}

const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  questionKey: _questionKey,
  selectedValues,
  otherText,
  isAnswered,
  onSelect,
  onOtherTextChange,
}) => {
  const isOtherSelected = selectedValues.includes('__other__');

  return (
    <div className="space-y-3">
      {/* Header chip + question text */}
      <div className="flex items-start gap-2">
        {question.header && (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200 flex-shrink-0 mt-0.5">
            {question.header}
          </span>
        )}
        <p className="text-sm font-medium text-gray-900 dark:text-white leading-snug">
          {question.question}
        </p>
      </div>

      {/* Options */}
      <div className="space-y-2">
        {question.options.map((option) => {
          const isSelected = selectedValues.includes(option.label);

          return (
            <button
              key={option.label}
              type="button"
              disabled={isAnswered}
              onClick={() => onSelect(option.label)}
              className={`w-full text-left px-3 py-2.5 rounded-lg border-2 transition-all ${
                isSelected
                  ? 'bg-blue-50 dark:bg-blue-900/30 border-blue-400 dark:border-blue-500 shadow-sm'
                  : isAnswered
                    ? 'bg-gray-50 dark:bg-gray-800/50 border-gray-200 dark:border-gray-700 opacity-60'
                    : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-600 hover:shadow-sm'
              } ${isAnswered ? 'cursor-default' : 'cursor-pointer'}`}
            >
              <div className="flex items-start gap-2.5">
                {/* Selection indicator */}
                <div
                  className={`mt-0.5 flex-shrink-0 w-5 h-5 rounded-${question.multiSelect ? 'md' : 'full'} border-2 flex items-center justify-center ${
                    isSelected
                      ? 'border-blue-500 dark:border-blue-400 bg-blue-500 dark:bg-blue-400'
                      : 'border-gray-300 dark:border-gray-600'
                  }`}
                >
                  {isSelected && (
                    <svg
                      className="w-3 h-3 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={3}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-900 dark:text-white">
                    {option.label}
                  </div>
                  {option.description && (
                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {option.description}
                    </div>
                  )}
                </div>
              </div>
            </button>
          );
        })}

        {/* "Other" option */}
        <button
          type="button"
          disabled={isAnswered}
          onClick={() => onSelect('__other__')}
          className={`w-full text-left px-3 py-2.5 rounded-lg border-2 transition-all ${
            isOtherSelected
              ? 'bg-blue-50 dark:bg-blue-900/30 border-blue-400 dark:border-blue-500 shadow-sm'
              : isAnswered
                ? 'bg-gray-50 dark:bg-gray-800/50 border-gray-200 dark:border-gray-700 opacity-60'
                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-600 hover:shadow-sm'
          } ${isAnswered ? 'cursor-default' : 'cursor-pointer'}`}
        >
          <div className="flex items-start gap-2.5">
            <div
              className={`mt-0.5 flex-shrink-0 w-5 h-5 rounded-${question.multiSelect ? 'md' : 'full'} border-2 flex items-center justify-center ${
                isOtherSelected
                  ? 'border-blue-500 dark:border-blue-400 bg-blue-500 dark:bg-blue-400'
                  : 'border-gray-300 dark:border-gray-600'
              }`}
            >
              {isOtherSelected && (
                <svg
                  className="w-3 h-3 text-white"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={3}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
              )}
            </div>
            <span className="text-sm font-medium text-gray-900 dark:text-white">Other</span>
          </div>
        </button>

        {/* Free text input for "Other" */}
        {isOtherSelected && (
          <div className="ml-7">
            <input
              type="text"
              value={otherText}
              onChange={(e) => onOtherTextChange(e.target.value)}
              disabled={isAnswered}
              placeholder="Type your answer..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-400 dark:focus:ring-blue-500 focus:border-transparent disabled:opacity-60"
              autoFocus
            />
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const AskUserQuestionTool: React.FC<AskUserQuestionToolProps> = ({
  toolInput,
  toolResult,
  pendingRequest,
  onAnswer,
}) => {
  const { t } = useTranslation('chat');
  const input = parseInput(toolInput);
  const isAnswered = Boolean(toolResult);
  const isError = Boolean(toolResult?.isError);
  const isWaiting = Boolean(pendingRequest) && !isAnswered;

  // Countdown timer
  const remaining = useCountdown(isWaiting ? pendingRequest?.createdAt : undefined);
  const expired = isWaiting && remaining === 0;
  const fraction = remaining / PERMISSION_TIMEOUT_SECONDS;
  const urgentThreshold = 10;
  const isUrgent = remaining <= urgentThreshold && remaining > 0;

  // State for selections: { [questionText]: string[] }
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [otherTexts, setOtherTexts] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  // Persist the final answers after submit so they survive re-renders
  const [submittedAnswers, setSubmittedAnswers] = useState<Record<string, string>>({});

  const handleSelect = useCallback((questionText: string, value: string, multiSelect: boolean) => {
    setSelections((prev) => {
      const current = prev[questionText] || [];

      if (value === '__other__') {
        // Toggle "other"
        if (current.includes('__other__')) {
          return { ...prev, [questionText]: current.filter((v) => v !== '__other__') };
        }
        if (multiSelect) {
          return { ...prev, [questionText]: [...current, '__other__'] };
        }
        return { ...prev, [questionText]: ['__other__'] };
      }

      if (multiSelect) {
        // Toggle in multi-select mode
        if (current.includes(value)) {
          return { ...prev, [questionText]: current.filter((v) => v !== value) };
        }
        return { ...prev, [questionText]: [...current, value] };
      }

      // Single select - replace
      return { ...prev, [questionText]: [value] };
    });
  }, []);

  const handleOtherTextChange = useCallback((questionText: string, text: string) => {
    setOtherTexts((prev) => ({ ...prev, [questionText]: text }));
  }, []);

  const handleSubmit = useCallback(() => {
    if (!pendingRequest || !input || !onAnswer) return;

    // Build answers map: { questionText: selectedOption(s) }
    const answers: Record<string, string> = {};
    for (const question of input.questions) {
      const selected = selections[question.question] || [];
      const parts: string[] = [];

      // Collect regular option labels
      for (const val of selected) {
        if (val !== '__other__') {
          parts.push(val);
        }
      }

      // Append "Other" free-text if selected
      if (selected.includes('__other__')) {
        const otherText = (otherTexts[question.question] || '').trim();
        if (otherText) {
          parts.push(otherText);
        }
      }

      if (parts.length > 0) {
        answers[question.question] = parts.join(', ');
      }
    }

    // Save answers for display persistence
    setSubmittedAnswers(answers);

    // Send the answer as a permission response with updatedInput
    onAnswer(pendingRequest.requestId, {
      allow: true,
      updatedInput: { ...input, answers },
    });

    setSubmitted(true);
  }, [pendingRequest, input, selections, otherTexts, onAnswer]);

  if (!input || !input.questions || input.questions.length === 0) {
    return null;
  }

  // Check if all questions have a selection
  const allAnswered = input.questions.every((q) => {
    const selected = selections[q.question] || [];
    if (selected.length === 0) return false;
    if (selected.includes('__other__') && !(otherTexts[q.question] || '').trim()) return false;
    return true;
  });

  // Resolve answers for display, with fallback chain:
  // 1. submittedAnswers (from current session submit)
  // 2. toolResult.toolUseResult.answers (persisted updatedInput from permission flow)
  // 3. input.answers (if tool input already has answers)
  // 4. Extract from toolResult.content (text heuristic for other formats)
  const resolveDisplayAnswers = (): Record<string, string> => {
    // Current session: user just submitted
    if (Object.keys(submittedAnswers).length > 0) {
      return submittedAnswers;
    }

    // Check toolUseResult.answers (the updatedInput persisted by the backend)
    if (toolResult?.toolUseResult && typeof toolResult.toolUseResult === 'object') {
      const updatedInput = toolResult.toolUseResult as AskUserQuestionInput;
      if (updatedInput.answers && Object.keys(updatedInput.answers).length > 0) {
        return updatedInput.answers;
      }
    }

    // Input already contains answers (e.g. updatedInput was persisted)
    if (input.answers && Object.keys(input.answers).length > 0) {
      return input.answers;
    }

    // Historical: try to extract from tool result content
    if (toolResult?.content && typeof toolResult.content === 'string') {
      return extractAnswersFromResult(toolResult.content, input.questions);
    }

    return {};
  };

  const displayAnswers = resolveDisplayAnswers();

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br border rounded-lg p-4 mb-2 transition-opacity ${
        expired
          ? 'from-gray-50/50 to-gray-100/50 dark:from-gray-950/20 dark:to-gray-900/20 border-gray-200/30 dark:border-gray-700/30 opacity-60'
          : 'from-amber-50/50 to-orange-50/50 dark:from-amber-950/20 dark:to-orange-950/20 border-amber-100/30 dark:border-amber-800/30'
      }`}
    >
      {/* Countdown progress bar at top */}
      {isWaiting && !submitted && !expired && (
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gray-200 dark:bg-gray-700">
          <div
            className={`h-full transition-all duration-1000 ease-linear ${
              isUrgent ? 'bg-red-500' : 'bg-amber-500'
            }`}
            style={{ width: `${fraction * 100}%` }}
          />
        </div>
      )}

      {/* Header */}
      <div className="flex items-center gap-3 mb-4">
        <div className="w-8 h-8 bg-gradient-to-br from-amber-500 to-orange-600 dark:from-amber-400 dark:to-orange-500 rounded-lg flex items-center justify-center shadow-lg shadow-amber-500/20 dark:shadow-amber-400/20">
          <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
        </div>
        <div className="flex flex-col flex-1">
          <span className="font-semibold text-gray-900 dark:text-white text-sm">
            {t('askUser.title', 'Question for You')}
          </span>
          {isWaiting && !submitted && !expired && (
            <span className="text-xs text-amber-600 dark:text-amber-400 animate-pulse">
              {t('askUser.waiting', 'Waiting for your answer...')}
            </span>
          )}
          {expired && (
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {t('permission.expired', 'Expired')}
            </span>
          )}
          {isError && (
            <span className="text-xs text-red-500 dark:text-red-400">
              {toolResult?.content || 'Error'}
            </span>
          )}
          {(isAnswered || submitted) && !isError && (
            <span className="text-xs text-green-600 dark:text-green-400">
              {t('askUser.answered', 'Answered')}
            </span>
          )}
        </div>
        {/* Countdown badge */}
        {isWaiting && !submitted && (
          <div
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
              expired
                ? 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                : isUrgent
                  ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300'
                  : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300'
            }`}
          >
            {expired
              ? t('permission.expired', 'Expired')
              : t('permission.countdown', '{{seconds}}s').replace('{{seconds}}', String(remaining))}
          </div>
        )}
      </div>

      {/* Questions */}
      <div className="space-y-5">
        {input.questions.map((question, idx) => {
          const questionKey = question.question;

          // For answered state (historical or just-submitted), show the answer
          if (isAnswered || submitted) {
            const answer = displayAnswers[questionKey] || '';

            return (
              <div key={idx} className="space-y-2">
                <div className="flex items-start gap-2">
                  {question.header && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200 flex-shrink-0 mt-0.5">
                      {question.header}
                    </span>
                  )}
                  <p className="text-sm font-medium text-gray-900 dark:text-white leading-snug">
                    {question.question}
                  </p>
                </div>
                {answer ? (
                  <div className="ml-0 px-3 py-2 rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200/60 dark:border-green-800/60">
                    <div className="flex items-center gap-2">
                      <svg
                        className="w-4 h-4 text-green-500 flex-shrink-0"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2.5}
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                      <span className="text-sm text-green-800 dark:text-green-200 font-medium">
                        {answer}
                      </span>
                    </div>
                  </div>
                ) : isError ? null : (
                  <div className="ml-0 px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60">
                    <span className="text-xs text-gray-500 dark:text-gray-400 italic">
                      Answer not available
                    </span>
                  </div>
                )}
              </div>
            );
          }

          // Interactive state
          return (
            <QuestionCard
              key={idx}
              question={question}
              questionKey={questionKey}
              selectedValues={selections[questionKey] || []}
              otherText={otherTexts[questionKey] || ''}
              isAnswered={false}
              onSelect={(value) => handleSelect(questionKey, value, question.multiSelect ?? false)}
              onOtherTextChange={(text) => handleOtherTextChange(questionKey, text)}
            />
          );
        })}
      </div>

      {/* Submit button (only when waiting and not yet submitted) */}
      {isWaiting && !submitted && (
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!allAnswered || expired}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              allAnswered && !expired
                ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm hover:shadow-md'
                : 'bg-gray-200 dark:bg-gray-700 text-gray-400 dark:text-gray-500 cursor-not-allowed'
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
            {t('askUser.submit', 'Submit Answer')}
          </button>
        </div>
      )}
    </div>
  );
};

export default React.memo(AskUserQuestionTool);
