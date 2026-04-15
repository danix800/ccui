import React, { useState, useEffect, useRef, useCallback } from 'react';

import { cn } from '@/utils/twUtils';

interface ClaudeStatusProps {
  status?: {
    text?: string;
    tokens?: number;
    can_interrupt?: boolean;
  };
  onAbort?: () => void;
  isLoading: boolean;
  provider?: string;
  children?: React.ReactNode;
  isFocused?: boolean;
  showThinking?: boolean;
}

function ClaudeStatus({
  status,
  onAbort,
  isLoading,
  provider: _provider = 'claude',
  children,
  isFocused = true,
}: ClaudeStatusProps) {
  const [elapsedTime, setElapsedTime] = useState(0);
  const [animationPhase, setAnimationPhase] = useState(0);
  const [fakeTokens, setFakeTokens] = useState(0);
  const [escPressCount, setEscPressCount] = useState(0);
  const escResetTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Update elapsed time every second
  useEffect(() => {
    if (!isLoading) {
      setElapsedTime(0);
      setFakeTokens(0);
      return;
    }

    const startTime = Date.now();
    // Calculate random token rate once (30-50 tokens per second)
    const tokenRate = 30 + Math.random() * 20;

    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      setElapsedTime(elapsed);
      // Simulate token count increasing over time
      setFakeTokens(Math.floor(elapsed * tokenRate));
    }, 1000);

    return () => clearInterval(timer);
  }, [isLoading]);

  // Animate the status indicator
  useEffect(() => {
    if (!isLoading) return;

    const timer = setInterval(() => {
      setAnimationPhase((prev) => (prev + 1) % 4);
    }, 500);

    return () => clearInterval(timer);
  }, [isLoading]);

  // Reset ESC count when loading stops
  useEffect(() => {
    if (!isLoading) {
      setEscPressCount(0);
      if (escResetTimerRef.current) {
        clearTimeout(escResetTimerRef.current);
        escResetTimerRef.current = null;
      }
    }
  }, [isLoading]);

  // Handle ESC key press - double ESC to stop (only when focused)
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isLoading && onAbort && isFocused) {
        if (e.defaultPrevented) return;
        e.preventDefault();

        // Clear existing reset timer
        if (escResetTimerRef.current) {
          clearTimeout(escResetTimerRef.current);
        }

        setEscPressCount((prev) => {
          const newCount = prev + 1;
          if (newCount >= 2) {
            // Double ESC - actually stop
            onAbort();
            return 0;
          } else {
            // First ESC - show warning, auto-reset after 1.5 seconds
            escResetTimerRef.current = setTimeout(() => {
              setEscPressCount(0);
            }, 1500);
            return newCount;
          }
        });
      }
    },
    [isLoading, onAbort, isFocused]
  );

  // Add global keyboard listener
  useEffect(() => {
    if (!isLoading) return;

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      // Note: Don't clear the reset timer here - it should only be cleared
      // when isLoading changes (handled in the separate effect above)
      // Clearing it here would cause bugs when handleKeyDown is recreated
    };
  }, [isLoading, handleKeyDown]);

  // Don't show if loading is false
  // Note: showThinking only controls the reasoning accordion in messages, not this processing indicator
  if (!isLoading) return null;

  // Clever action words that cycle
  const actionWords = ['Thinking', 'Processing', 'Analyzing', 'Working', 'Computing', 'Reasoning'];
  const actionIndex = Math.floor(elapsedTime / 3) % actionWords.length;

  // Parse status data
  const statusText = status?.text || actionWords[actionIndex];
  const tokens = status?.tokens || fakeTokens;
  const canInterrupt = status?.can_interrupt !== false;

  // Animation characters
  const spinners = ['✻', '✹', '✸', '✶'];
  const currentSpinner = spinners[animationPhase];

  return (
    <div className="w-full mb-3 sm:mb-4 animate-in slide-in-from-bottom duration-300">
      <div className="flex items-center justify-between max-w-4xl mx-auto bg-gray-800 dark:bg-gray-900 text-white rounded-lg shadow-lg px-2.5 py-1.5 sm:px-4 sm:py-2 border border-gray-700 dark:border-gray-800">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-shrink">
          {/* Animated spinner */}
          <span
            className={cn(
              'text-base sm:text-lg transition-all duration-500 flex-shrink-0',
              animationPhase % 2 === 0 ? 'text-blue-400 scale-110' : 'text-blue-300'
            )}
          >
            {currentSpinner}
          </span>

          {/* Status text - compact */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <span className="font-medium text-xs sm:text-sm truncate">{statusText}...</span>
            <span className="text-gray-400 text-xs sm:text-sm flex-shrink-0">({elapsedTime}s)</span>
            {tokens > 0 && (
              <>
                <span className="text-gray-500 hidden sm:inline">·</span>
                <span className="text-gray-300 text-xs sm:text-sm hidden sm:inline flex-shrink-0">
                  ⚒ {tokens.toLocaleString()}
                </span>
              </>
            )}
            <span className="text-gray-500 hidden md:inline">·</span>
            <span
              className={cn(
                'text-xs sm:text-sm hidden md:inline flex-shrink-0',
                escPressCount > 0 ? 'text-yellow-400 font-medium animate-pulse' : 'text-gray-400'
              )}
            >
              {escPressCount > 0 ? 'esc again' : 'esc to stop'}
            </span>
          </div>
        </div>

        {/* Children (mode selector, token usage, etc.) and Interrupt button */}
        <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
          {/* Render children (e.g., ThinkingModeSelector, TokenUsagePie) */}
          {children}

          {/* Interrupt button */}
          {canInterrupt && onAbort && (
            <button
              onClick={onAbort}
              className="text-xs bg-red-600 hover:bg-red-700 active:bg-red-800 text-white px-2 py-1 sm:px-3 sm:py-1.5 rounded-md transition-colors flex items-center gap-1 sm:gap-1.5 flex-shrink-0 font-medium"
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
              <span className="hidden sm:inline">Stop</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default ClaudeStatus;
