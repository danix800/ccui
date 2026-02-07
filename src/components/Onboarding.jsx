import React, { useState } from 'react';
import { GitBranch, LogIn } from 'lucide-react';
import LoginModal from './LoginModal';
import { authenticatedFetch } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import useAuthStatus from '../hooks/useAuthStatus';
import useGitConfig from '../features/git/hooks/useGitConfig';
import ProgressSteps from './onboarding/ProgressSteps';
import GitConfigStep from './onboarding/GitConfigStep';
import ConnectAgentsStep from './onboarding/ConnectAgentsStep';
import NavigationButtons from './onboarding/NavigationButtons';

const Onboarding = ({ onComplete }) => {
  const [currentStep, setCurrentStep] = useState(0);
  const [activeLoginProvider, setActiveLoginProvider] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isPlatform = import.meta.env.VITE_IS_PLATFORM === 'true';
  const [selectedProject] = useState({ name: 'default', fullPath: isPlatform ? '/workspace' : '' });

  const { user } = useAuth();

  // Use custom hooks
  const {
    claudeAuthStatus,
    cursorAuthStatus,
    codexAuthStatus,
    checkClaudeAuthStatus,
    checkCursorAuthStatus,
    checkCodexAuthStatus
  } = useAuthStatus(activeLoginProvider);

  const {
    gitName,
    setGitName,
    gitEmail,
    setGitEmail,
    saveGitConfig,
    isValid: isGitConfigValid
  } = useGitConfig();

  // Login handlers
  const handleClaudeLogin = () => setActiveLoginProvider('claude');
  const handleCursorLogin = () => setActiveLoginProvider('cursor');
  const handleCodexLogin = () => setActiveLoginProvider('codex');

  const handleLoginComplete = (exitCode) => {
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

  const handlePrevStep = () => {
    setError('');
    setCurrentStep(currentStep - 1);
  };

  const handleFinish = async () => {
    setIsSubmitting(true);
    setError('');

    try {
      const response = await authenticatedFetch('/api/user/complete-onboarding', {
        method: 'POST'
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to complete onboarding');
      }

      if (onComplete) {
        onComplete();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const steps = [
    {
      title: 'Git Configuration',
      description: 'Set up your git identity for commits',
      icon: GitBranch,
      required: true
    },
    {
      title: 'Connect Agents',
      description: 'Connect your AI coding assistants',
      icon: LogIn,
      required: false
    }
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
