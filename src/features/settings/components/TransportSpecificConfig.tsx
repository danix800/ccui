import { useTranslation } from 'react-i18next';

import { Input } from '../../../components/ui/input';

type TransportSpecificConfigData = {
  command?: string;
  args?: string[];
  url?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
};

interface TransportSpecificConfigProps {
  config?: TransportSpecificConfigData;
  importMode?: string;
  onConfigChange?: (key: string, value: unknown) => void;
  transportType?: string;
}

const TransportSpecificConfig: React.FC<TransportSpecificConfigProps> = ({
  importMode,
  transportType,
  config,
  onConfigChange,
}) => {
  const { t } = useTranslation('settings');

  const updateConfig = (key: string, value: unknown) => {
    onConfigChange?.(key, value);
  };

  // Only render transport-specific fields in form mode
  if (importMode !== 'form') return null;

  return (
    <div className="space-y-4">
      {/* stdio Transport Configuration */}
      {transportType === 'stdio' && (
        <>
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.command')} *
            </label>
            <Input
              value={config!.command || ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                updateConfig('command', e.target.value)
              }
              placeholder="/path/to/mcp-server"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.arguments')}
            </label>
            <textarea
              value={Array.isArray(config!.args) ? config!.args.join('\n') : ''}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                updateConfig(
                  'args',
                  e.target.value.split('\n').filter((arg) => arg.trim())
                )
              }
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
              rows={3}
              placeholder="--api-key&#10;abc123"
            />
          </div>
        </>
      )}

      {/* HTTP/SSE Transport Configuration */}
      {(transportType === 'sse' || transportType === 'http') && (
        <>
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.url')} *
            </label>
            <Input
              value={config!.url || ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                updateConfig('url', e.target.value)
              }
              placeholder="https://api.example.com/mcp"
              type="url"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.headers')}
            </label>
            <textarea
              value={Object.entries(config!.headers || {})
                .map(([k, v]) => `${k}=${v}`)
                .join('\n')}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
                const headers: Record<string, string> = {};
                e.target.value.split('\n').forEach((line) => {
                  const [key, ...valueParts] = line.split('=');
                  if (key && key.trim()) {
                    headers[key.trim()] = valueParts.join('=').trim();
                  }
                });
                updateConfig('headers', headers);
              }}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
              rows={3}
              placeholder="Authorization=Bearer token&#10;X-API-Key=your-key"
            />
          </div>
        </>
      )}

      {/* Environment Variables - Show for all transport types in form mode */}
      <div>
        <label className="block text-sm font-medium text-foreground mb-2">
          {t('mcpForm.fields.envVars')}
        </label>
        <textarea
          value={Object.entries(config!.env || {})
            .map(([k, v]) => `${k}=${v}`)
            .join('\n')}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
            const env: Record<string, string> = {};
            e.target.value.split('\n').forEach((line) => {
              const [key, ...valueParts] = line.split('=');
              if (key && key.trim()) {
                env[key.trim()] = valueParts.join('=').trim();
              }
            });
            updateConfig('env', env);
          }}
          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
          rows={3}
          placeholder="API_KEY=your-key&#10;DEBUG=true"
        />
      </div>
    </div>
  );
};

export default TransportSpecificConfig;
