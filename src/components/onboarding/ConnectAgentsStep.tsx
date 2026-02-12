import React from 'react';

import ClaudeLogo from '../ClaudeLogo';
import CodexLogo from '../CodexLogo';
import CursorLogo from '../CursorLogo';

import AgentCard from './AgentCard';

interface ConnectAgentsStepProps {
  claudeAuthStatus?: any;
  codexAuthStatus?: any;
  cursorAuthStatus?: any;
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
          logo={ClaudeLogo as any}
          authStatus={claudeAuthStatus}
          onLogin={onClaudeLogin}
          bgColor="bg-blue-50 dark:bg-blue-900/20"
          borderColor="border-blue-200 dark:border-blue-800"
          logoBgColor="bg-blue-100 dark:bg-blue-900/30"
          buttonColor="bg-blue-600 hover:bg-blue-700"
        />

        {/* Cursor */}
        <AgentCard
          name="Cursor"
          logo={CursorLogo as any}
          authStatus={cursorAuthStatus}
          onLogin={onCursorLogin}
          bgColor="bg-purple-50 dark:bg-purple-900/20"
          borderColor="border-purple-200 dark:border-purple-800"
          logoBgColor="bg-purple-100 dark:bg-purple-900/30"
          buttonColor="bg-purple-600 hover:bg-purple-700"
        />

        {/* Codex */}
        <AgentCard
          name="OpenAI Codex"
          logo={CodexLogo as any}
          authStatus={codexAuthStatus}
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
