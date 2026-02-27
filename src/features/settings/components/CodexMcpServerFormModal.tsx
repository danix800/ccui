import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';

import type { MCPServerSettings } from '../../../../shared/models';

type McpServerConfig = {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeout?: number;
};

type CodexMcpFormState = {
  name: string;
  type: string;
  config: McpServerConfig;
};

interface CodexMcpServerFormModalProps {
  codexMcpFormData: CodexMcpFormState;
  codexMcpLoading?: boolean;
  editingCodexMcpServer?: MCPServerSettings | null;
  handleCodexMcpSubmit?: (e: React.FormEvent) => void;
  resetCodexMcpForm?: () => void;
  setCodexMcpFormData?: React.Dispatch<React.SetStateAction<CodexMcpFormState>>;
  showCodexMcpForm?: boolean;
}

const CodexMcpServerFormModal: React.FC<CodexMcpServerFormModalProps> = ({
  showCodexMcpForm,
  editingCodexMcpServer,
  codexMcpFormData,
  setCodexMcpFormData,
  codexMcpLoading,
  handleCodexMcpSubmit,
  resetCodexMcpForm,
}) => {
  const { t } = useTranslation('settings');

  if (!showCodexMcpForm) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[110] p-4">
      <div className="bg-background border border-border rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h3 className="text-lg font-medium text-foreground">
            {editingCodexMcpServer ? t('mcpForm.title.edit') : t('mcpForm.title.add')}
          </h3>
          <Button variant="ghost" size="sm" onClick={resetCodexMcpForm}>
            <X className="w-4 h-4" />
          </Button>
        </div>

        <form onSubmit={handleCodexMcpSubmit} className="p-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.serverName')} *
            </label>
            <Input
              value={codexMcpFormData.name}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setCodexMcpFormData?.((prev) => ({ ...prev, name: e.target.value }))
              }
              placeholder={t('mcpForm.placeholders.serverName')}
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.command')} *
            </label>
            <Input
              value={codexMcpFormData.config?.command || ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setCodexMcpFormData?.((prev) => ({
                  ...prev,
                  config: { ...prev.config, command: e.target.value },
                }))
              }
              placeholder="npx @my-org/mcp-server"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.arguments')}
            </label>
            <textarea
              value={(codexMcpFormData.config?.args || []).join('\n')}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                setCodexMcpFormData?.((prev) => ({
                  ...prev,
                  config: {
                    ...prev.config,
                    args: e.target.value.split('\n').filter((a: string) => a.trim()),
                  },
                }))
              }
              placeholder="--port&#10;3000"
              rows={3}
              className="w-full px-3 py-2 text-sm bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.envVars')}
            </label>
            <textarea
              value={Object.entries(codexMcpFormData.config?.env || {})
                .map(([k, v]) => `${k}=${v}`)
                .join('\n')}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
                const env: Record<string, string> = {};
                e.target.value.split('\n').forEach((line) => {
                  const [key, ...valueParts] = line.split('=');
                  if (key && valueParts.length > 0) {
                    env[key.trim()] = valueParts.join('=').trim();
                  }
                });
                setCodexMcpFormData?.((prev) => ({
                  ...prev,
                  config: { ...prev.config, env },
                }));
              }}
              placeholder="API_KEY=xxx&#10;DEBUG=true"
              rows={3}
              className="w-full px-3 py-2 text-sm bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-border">
            <Button type="button" variant="outline" onClick={resetCodexMcpForm}>
              {t('mcpForm.actions.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={
                codexMcpLoading || !codexMcpFormData.name || !codexMcpFormData.config?.command
              }
              className="bg-green-600 hover:bg-green-700 text-white"
            >
              {codexMcpLoading
                ? t('mcpForm.actions.saving')
                : editingCodexMcpServer
                  ? t('mcpForm.actions.updateServer')
                  : t('mcpForm.actions.addServer')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CodexMcpServerFormModal;
