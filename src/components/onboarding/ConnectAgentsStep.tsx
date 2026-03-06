import React, { forwardRef } from 'react';

import AgentCard from '@/components/onboarding/AgentCard';
import { useTheme } from '@/contexts/useTheme';

import type { LucideIcon, LucideProps } from 'lucide-react';

const ClaudeLogoIcon: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(
  ({ size = 24, className, ...rest }, ref) => (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      <image
        href="/icons/claude-ai-icon.svg"
        width="24"
        height="24"
        preserveAspectRatio="xMidYMid meet"
      />
    </svg>
  )
);
ClaudeLogoIcon.displayName = 'ClaudeLogoIcon';

const CursorLogoIcon: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(
  ({ size = 24, className, ...rest }, ref) => {
    const { isDarkMode } = useTheme();
    return (
      <svg
        ref={ref}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={className}
        aria-hidden="true"
        {...rest}
      >
        <image
          href={isDarkMode ? '/icons/cursor-white.svg' : '/icons/cursor.svg'}
          width="24"
          height="24"
          preserveAspectRatio="xMidYMid meet"
        />
      </svg>
    );
  }
);
CursorLogoIcon.displayName = 'CursorLogoIcon';

const CodexLogoIcon: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(
  ({ size = 24, className, ...rest }, ref) => {
    const { isDarkMode } = useTheme();
    return (
      <svg
        ref={ref}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={className}
        aria-hidden="true"
        {...rest}
      >
        <image
          href={isDarkMode ? '/icons/codex-white.svg' : '/icons/codex.svg'}
          width="24"
          height="24"
          preserveAspectRatio="xMidYMid meet"
        />
      </svg>
    );
  }
);
CodexLogoIcon.displayName = 'CodexLogoIcon';

interface AgentAuthStatusInput {
  authenticated?: boolean;
  loading?: boolean;
  email?: string | null;
}

interface ConnectAgentsStepProps {
  claudeAuthStatus?: AgentAuthStatusInput;
  codexAuthStatus?: AgentAuthStatusInput;
  cursorAuthStatus?: AgentAuthStatusInput;
  onClaudeLogin?: () => void;
  onCodexLogin?: () => void;
  onCursorLogin?: () => void;
}

const ConnectAgentsStep: React.FC<ConnectAgentsStepProps> = ({
  claudeAuthStatus,
  cursorAuthStatus,
  codexAuthStatus,
  onClaudeLogin,
  onCursorLogin,
  onCodexLogin,
}) => {
  const normalizeAuthStatus = (status?: AgentAuthStatusInput) => {
    if (!status) return undefined;
    return { ...status, email: status.email ?? undefined };
  };

  const normalizedClaudeAuthStatus = normalizeAuthStatus(claudeAuthStatus);
  const normalizedCursorAuthStatus = normalizeAuthStatus(cursorAuthStatus);
  const normalizedCodexAuthStatus = normalizeAuthStatus(codexAuthStatus);

  return (
    <div className="space-y-6">
      <div className="text-center mb-6">
        <h2 className="text-2xl font-bold text-foreground mb-2">Connect Your AI Agents</h2>
        <p className="text-muted-foreground">
          Login to one or more AI coding assistants. All are optional.
        </p>
      </div>

      {/* Agent Cards Grid */}
      <div className="space-y-3">
        {/* Claude */}
        <AgentCard
          name="Claude Code"
          logo={ClaudeLogoIcon}
          authStatus={normalizedClaudeAuthStatus}
          onLogin={onClaudeLogin}
          bgColor="bg-blue-50 dark:bg-blue-900/20"
          borderColor="border-blue-200 dark:border-blue-800"
          logoBgColor="bg-blue-100 dark:bg-blue-900/30"
          buttonColor="bg-blue-600 hover:bg-blue-700"
        />

        {/* Cursor */}
        <AgentCard
          name="Cursor"
          logo={CursorLogoIcon}
          authStatus={normalizedCursorAuthStatus}
          onLogin={onCursorLogin}
          bgColor="bg-purple-50 dark:bg-purple-900/20"
          borderColor="border-purple-200 dark:border-purple-800"
          logoBgColor="bg-purple-100 dark:bg-purple-900/30"
          buttonColor="bg-purple-600 hover:bg-purple-700"
        />

        {/* Codex */}
        <AgentCard
          name="OpenAI Codex"
          logo={CodexLogoIcon}
          authStatus={normalizedCodexAuthStatus}
          onLogin={onCodexLogin}
          bgColor="bg-gray-100 dark:bg-gray-800/50"
          borderColor="border-gray-300 dark:border-gray-600"
          logoBgColor="bg-gray-100 dark:bg-gray-800"
          buttonColor="bg-gray-800 hover:bg-gray-900 dark:bg-gray-700 dark:hover:bg-gray-600"
        />
      </div>

      <div className="text-center text-sm text-muted-foreground pt-2">
        <p>You can configure these later in Settings.</p>
      </div>
    </div>
  );
};

export default ConnectAgentsStep;
