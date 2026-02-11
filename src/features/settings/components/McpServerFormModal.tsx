import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { X, Terminal, Zap, Globe, FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ImportModeSelector from './ImportModeSelector';
import TransportSpecificConfig from './TransportSpecificConfig';
import ScopeSelector from './ScopeSelector';
import useJsonConfigValidator from '../hooks/useJsonConfigValidator';
import React from 'react';
import type { McpServer, Project } from '../../../types/domain';

interface McpServerFormModalProps {
  editingMcpServer?: McpServer | null;
  handleMcpSubmit?: (e: React.FormEvent) => void;
  mcpFormData?: any;
  mcpLoading?: boolean;
  projects?: Project[];
  resetMcpForm?: () => void;
  setMcpFormData?: React.Dispatch<React.SetStateAction<any>>;
  showMcpForm?: boolean;
  jsonValidationError?: string;
  setJsonValidationError?: (error: string) => void;
}

const McpServerFormModal: React.FC<McpServerFormModalProps> = ({
  showMcpForm,
  editingMcpServer,
  mcpFormData,
  setMcpFormData,
  mcpLoading,
  handleMcpSubmit,
  resetMcpForm,
  projects,
  jsonValidationError: externalJsonValidationError,
  setJsonValidationError: externalSetJsonValidationError,
}) => {
  const { t } = useTranslation('settings');
  const {
    jsonValidationError: internalJsonValidationError,
    setJsonValidationError: internalSetJsonValidationError,
  } = useJsonConfigValidator();

  // Use external validation error if provided, otherwise use internal
  const jsonValidationError =
    externalJsonValidationError !== undefined
      ? externalJsonValidationError
      : internalJsonValidationError;
  const setJsonValidationError = externalSetJsonValidationError || internalSetJsonValidationError;

  const updateMcpConfig = (key: string, value: any) => {
    setMcpFormData?.((prev: any) => ({
      ...prev,
      config: {
        ...prev.config,
        [key]: value,
      },
    }));
  };

  if (!showMcpForm) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[110] p-4">
      <div className="bg-background border border-border rounded-lg w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h3 className="text-lg font-medium text-foreground">
            {editingMcpServer ? t('mcpForm.title.edit') : t('mcpForm.title.add')}
          </h3>
          <Button variant="ghost" size="sm" onClick={resetMcpForm}>
            <X className="w-4 h-4" />
          </Button>
        </div>

        <form onSubmit={handleMcpSubmit} className="p-4 space-y-4">
          <ImportModeSelector
            importMode={mcpFormData.importMode}
            onImportModeChange={(mode: string) =>
              setMcpFormData?.((prev: any) => ({ ...prev, importMode: mode }))
            }
            jsonInput={mcpFormData.jsonInput}
            onJsonInputChange={(value: string) =>
              setMcpFormData?.((prev: any) => ({ ...prev, jsonInput: value }))
            }
            jsonValidationError={jsonValidationError}
            onJsonValidationError={setJsonValidationError}
            editingMcpServer={editingMcpServer}
          />

          {/* Scope Selection */}
          {mcpFormData.importMode === 'form' && (
            <ScopeSelector
              scope={mcpFormData.scope}
              projectPath={mcpFormData.projectPath}
              onScopeChange={(scope: string, projectPath: string) =>
                setMcpFormData?.((prev: any) => ({ ...prev, scope, projectPath }))
              }
              projects={projects}
              editingMcpServer={editingMcpServer}
            />
          )}

          {/* Basic Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className={mcpFormData.importMode === 'json' ? 'md:col-span-2' : ''}>
              <label className="block text-sm font-medium text-foreground mb-2">
                {t('mcpForm.fields.serverName')} *
              </label>
              <Input
                value={mcpFormData.name}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setMcpFormData?.((prev: any) => ({ ...prev, name: e.target.value }));
                }}
                placeholder={t('mcpForm.placeholders.serverName')}
                required
              />
            </div>

            {mcpFormData.importMode === 'form' && (
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  {t('mcpForm.fields.transportType')} *
                </label>
                <select
                  value={mcpFormData.type}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                    setMcpFormData?.((prev: any) => ({ ...prev, type: e.target.value }));
                  }}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="stdio">stdio</option>
                  <option value="sse">SSE</option>
                  <option value="http">HTTP</option>
                </select>
              </div>
            )}
          </div>

          {/* Show raw configuration details when editing */}
          {editingMcpServer && mcpFormData.raw && mcpFormData.importMode === 'form' && (
            <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
              <h4 className="text-sm font-medium text-foreground mb-2">
                {t('mcpForm.configDetails', {
                  configFile:
                    editingMcpServer.scope === 'global' ? '~/.claude.json' : 'project config',
                })}
              </h4>
              <pre className="text-xs bg-gray-100 dark:bg-gray-800 p-3 rounded overflow-x-auto">
                {JSON.stringify(mcpFormData.raw, null, 2)}
              </pre>
            </div>
          )}

          {/* Transport-specific Config */}
          <TransportSpecificConfig
            importMode={mcpFormData.importMode}
            transportType={mcpFormData.type}
            config={mcpFormData.config}
            onConfigChange={updateMcpConfig}
          />

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={resetMcpForm}>
              {t('mcpForm.actions.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={mcpLoading}
              className="bg-purple-600 hover:bg-purple-700 disabled:opacity-50"
            >
              {mcpLoading
                ? t('mcpForm.actions.saving')
                : editingMcpServer
                  ? t('mcpForm.actions.updateServer')
                  : t('mcpForm.actions.addServer')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default McpServerFormModal;
