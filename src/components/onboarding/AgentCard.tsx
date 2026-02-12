import { Check } from 'lucide-react';
import React from 'react';

import type { LucideIcon } from 'lucide-react';

interface AuthStatus {
  authenticated?: boolean;
  loading?: boolean;
  email?: string;
}

interface AgentCardProps {
  authStatus?: AuthStatus;
  bgColor?: string;
  borderColor?: string;
  buttonColor?: string;
  logo?: LucideIcon;
  logoBgColor?: string;
  name?: string;
  onLogin?: () => void;
}

const AgentCard: React.FC<AgentCardProps> = ({
  name,
  logo: Logo,
  authStatus,
  onLogin,
  bgColor = 'bg-blue-50 dark:bg-blue-900/20',
  borderColor = 'border-blue-200 dark:border-blue-800',
  logoBgColor = 'bg-blue-100 dark:bg-blue-900/30',
  buttonColor = 'bg-blue-600 hover:bg-blue-700',
}) => {
  return (
    <div
      className={`border rounded-lg p-4 transition-colors ${
        authStatus?.authenticated ? `${bgColor} ${borderColor}` : 'border-border bg-card'
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 ${logoBgColor} rounded-full flex items-center justify-center`}>
            {Logo && <Logo size={20} />}
          </div>
          <div>
            <div className="font-medium text-foreground flex items-center gap-2">
              {name}
              {authStatus?.authenticated && <Check className="w-4 h-4 text-green-500" />}
            </div>
            <div className="text-xs text-muted-foreground">
              {authStatus?.loading
                ? 'Checking...'
                : authStatus?.authenticated
                  ? authStatus?.email || 'Connected'
                  : 'Not connected'}
            </div>
          </div>
        </div>
        {!authStatus?.authenticated && !authStatus?.loading && (
          <button
            onClick={onLogin}
            className={`${buttonColor} text-white text-sm font-medium py-2 px-4 rounded-lg transition-colors`}
          >
            Login
          </button>
        )}
      </div>
    </div>
  );
};

export default AgentCard;
