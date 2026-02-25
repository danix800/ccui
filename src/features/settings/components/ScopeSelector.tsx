import { Globe, FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { MCPServerSettings, ProjectViewModel as Project } from '../../../../shared/models';

interface ScopeSelectorProps {
  editingMcpServer?: MCPServerSettings | null;
  onScopeChange?: (scope: string, projectPath: string) => void;
  projectPath?: string;
  projects?: Project[];
  scope?: string;
}

const ScopeSelector: React.FC<ScopeSelectorProps> = ({
  scope,
  projectPath,
  onScopeChange,
  projects,
  editingMcpServer,
}) => {
  const { t } = useTranslation('settings');

  return (
    <>
      {/* Show current scope when editing */}
      {editingMcpServer && (
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-3">
          <label className="block text-sm font-medium text-foreground mb-2">
            {t('mcpForm.scope.label')}
          </label>
          <div className="flex items-center gap-2">
            {scope === 'user' ? <Globe className="w-4 h-4" /> : <FolderOpen className="w-4 h-4" />}
            <span className="text-sm">
              {scope === 'user' ? t('mcpForm.scope.userGlobal') : t('mcpForm.scope.projectLocal')}
            </span>
            {scope === 'local' && projectPath && (
              <span className="text-xs text-muted-foreground">- {projectPath}</span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-2">{t('mcpForm.scope.cannotChange')}</p>
        </div>
      )}

      {/* Scope Selection - Only show when not editing */}
      {!editingMcpServer && (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.scope.label')} *
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onScopeChange?.('user', '')}
                className={`flex-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                  scope === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                <div className="flex items-center justify-center gap-2">
                  <Globe className="w-4 h-4" />
                  <span>{t('mcpForm.scope.userGlobal')}</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onScopeChange?.('local', projectPath || '')}
                className={`flex-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                  scope === 'local'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                <div className="flex items-center justify-center gap-2">
                  <FolderOpen className="w-4 h-4" />
                  <span>{t('mcpForm.scope.projectLocal')}</span>
                </div>
              </button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {scope === 'user'
                ? t('mcpForm.scope.userDescription')
                : t('mcpForm.scope.projectDescription')}
            </p>
          </div>

          {/* Project Selection for Local Scope */}
          {scope === 'local' && (
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                {t('mcpForm.fields.selectProject')} *
              </label>
              <select
                value={projectPath || ''}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                  onScopeChange?.('local', e.target.value)
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                required={scope === 'local'}
              >
                <option value="">{t('mcpForm.fields.selectProject')}...</option>
                {(projects || []).map((project) => (
                  <option key={project.name} value={project.path}>
                    {project.displayName || project.name}
                  </option>
                ))}
              </select>
              {projectPath && (
                <p className="text-xs text-muted-foreground mt-1">
                  {t('mcpForm.projectPath', { path: projectPath })}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
};

export default ScopeSelector;
