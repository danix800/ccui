import { GitBranch, LogIn } from 'lucide-react';
import React, { useState } from 'react';

import LoginModal from '@/components/LoginModal';
import ConnectAgentsStep from '@/components/onboarding/ConnectAgentsStep';
import GitConfigStep from '@/components/onboarding/GitConfigStep';
import NavigationButtons from '@/components/onboarding/NavigationButtons';
import ProgressSteps from '@/components/onboarding/ProgressSteps';
import { useAuth } from '@/contexts/useAuth';
import useGitConfig from '@/features/git/hooks/useGitConfig';
import useAuthStatus from '@/hooks/useAuthStatus';
import { authenticatedFetch } from '@/utils/api';

import type { ProjectViewModel } from '@shared/models';

interface OnboardingProps {
  onComplete?: () => void;
}

const Onboarding: React.FC<OnboardingProps> = ({ onComplete }) => {
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [activeLoginProvider, setActiveLoginProvider] = useState<
    'claude' | 'cursor' | 'codex' | null
  >(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const isPlatform = import.meta.env.VITE_IS_PLATFORM === 'true';
  const [selectedProject] = useState<ProjectViewModel>({
    id: 'onboarding-default',
    name: 'default',
    path: isPlatform ? '/workspace' : '',
    type: 'local',
    created_at: new Date().toISOString(),
    sessions: [],
  });

  const { user: _user } = useAuth();

  // Use custom hooks
  const {
    claudeAuthStatus,
    cursorAuthStatus,
    codexAuthStatus,
    checkClaudeAuthStatus,
    checkCursorAuthStatus,
    checkCodexAuthStatus,
  } = useAuthStatus();

  const {
    gitName,
    setGitName,
    gitEmail,
    setGitEmail,
    saveGitConfig,
    isValid: isGitConfigValid,
  } = useGitConfig();

  // Login handlers
  const handleClaudeLogin = (): void => setActiveLoginProvider('claude');
  const handleCursorLogin = (): void => setActiveLoginProvider('cursor');
  const handleCodexLogin = (): void => setActiveLoginProvider('codex');

  const handleLoginComplete = (exitCode: number) => {
    if (exitCode === 0) {
      if (activeLoginProvider === 'claude') {
        checkClaudeAuthStatus();
      } else if (activeLoginProvider === 'cursor') {
        checkCursorAuthStatus();
      } else if (activeLoginProvider === 'codex') {
        checkCodexAuthStatus();
      }
    }
  };

  const handleNextStep = async () => {
    setError('');

    // Step 0: Git config validation and submission
    if (currentStep === 0) {
      setIsSubmitting(true);
      const success = await saveGitConfig();
      setIsSubmitting(false);

      if (success) {
        setCurrentStep(currentStep + 1);
      }
      return;
    }

    setCurrentStep(currentStep + 1);
  };

  const handlePrevStep = (): void => {
    setError('');
    setCurrentStep(currentStep - 1);
  };

  const handleFinish = async () => {
    setIsSubmitting(true);
    setError('');

    try {
      const response = await authenticatedFetch('/api/user/complete-onboarding', {
        method: 'POST',
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to complete onboarding');
      }

      if (onComplete) {
        onComplete();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to complete onboarding');
    } finally {
      setIsSubmitting(false);
    }
  };

  const steps = [
    {
      title: 'Git Configuration',
      description: 'Set up your git identity for commits',
      icon: GitBranch,
      required: true,
    },
    {
      title: 'Connect Agents',
      description: 'Connect your AI coding assistants',
      icon: LogIn,
      required: false,
    },
  ];

  const renderStepContent = () => {
    switch (currentStep) {
      case 0:
        return (
          <GitConfigStep
            gitName={gitName}
            setGitName={setGitName}
            gitEmail={gitEmail}
            setGitEmail={setGitEmail}
            isSubmitting={isSubmitting}
          />
        );

      case 1:
        return (
          <ConnectAgentsStep
            claudeAuthStatus={claudeAuthStatus}
            cursorAuthStatus={cursorAuthStatus}
            codexAuthStatus={codexAuthStatus}
            onClaudeLogin={handleClaudeLogin}
            onCursorLogin={handleCursorLogin}
            onCodexLogin={handleCodexLogin}
          />
        );

      default:
        return null;
    }
  };

  const isStepValid = () => {
    switch (currentStep) {
      case 0:
        return isGitConfigValid();
      case 1:
        return true;
      default:
        return false;
    }
  };

  return (
    <>
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-2xl">
          {/* Progress Steps */}
          <ProgressSteps steps={steps} currentStep={currentStep} />

          {/* Main Card */}
          <div className="bg-card rounded-lg shadow-lg border border-border p-8">
            {renderStepContent()}

            {/* Error Message */}
            {error && (
              <div className="mt-6 p-4 bg-red-100 dark:bg-red-900/20 border border-red-300 dark:border-red-800 rounded-lg">
                <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
              </div>
            )}

            {/* Navigation Buttons */}
            <NavigationButtons
              currentStep={currentStep}
              stepsLength={steps.length}
              isStepValid={isStepValid()}
              isSubmitting={isSubmitting}
              onPrevStep={handlePrevStep}
              onNextStep={handleNextStep}
              onFinish={handleFinish}
            />
          </div>
        </div>
      </div>

      {activeLoginProvider && (
        <LoginModal
          isOpen={!!activeLoginProvider}
          onClose={() => setActiveLoginProvider(null)}
          provider={activeLoginProvider}
          project={selectedProject}
          onComplete={handleLoginComplete}
        />
      )}
    </>
  );
};

export default Onboarding;
