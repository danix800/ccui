import React from 'react';
import { GitBranch, User, Mail } from 'lucide-react';
import type { User as UserType } from '../../types/components';

interface GitConfigStepProps {
  gitEmail?: any;
  gitName?: any;
  isSubmitting?: boolean;
  setGitEmail?: any;
  setGitName?: any;
}

const GitConfigStep: React.FC<GitConfigStepProps> = ({
  gitName,
  setGitName,
  gitEmail,
  setGitEmail,
  isSubmitting,
}) => {
  return (
    <div className="space-y-6">
      <div className="text-center mb-8">
        <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
          <GitBranch className="w-8 h-8 text-blue-600 dark:text-blue-400" />
        </div>
        <h2 className="text-2xl font-bold text-foreground mb-2">Git Configuration</h2>
        <p className="text-muted-foreground">
          Configure your git identity to ensure proper attribution for your commits
        </p>
      </div>

      <div className="space-y-4">
        <div>
          <label
            htmlFor="gitName"
            className="flex items-center gap-2 text-sm font-medium text-foreground mb-2"
          >
            <User className="w-4 h-4" />
            Git Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            id="gitName"
            value={gitName}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGitName(e.target.value)}
            className="w-full px-4 py-3 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="John Doe"
            required
            disabled={isSubmitting}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            This will be used as: git config --global user.name
          </p>
        </div>

        <div>
          <label
            htmlFor="gitEmail"
            className="flex items-center gap-2 text-sm font-medium text-foreground mb-2"
          >
            <Mail className="w-4 h-4" />
            Git Email <span className="text-red-500">*</span>
          </label>
          <input
            type="email"
            id="gitEmail"
            value={gitEmail}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGitEmail(e.target.value)}
            className="w-full px-4 py-3 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="john@example.com"
            required
            disabled={isSubmitting}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            This will be used as: git config --global user.email
          </p>
        </div>
      </div>
    </div>
  );
};

export default GitConfigStep;
