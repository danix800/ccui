import { useTranslation } from 'react-i18next';

import type { MCPServerSettings } from '@shared/models/core/settings';

interface ImportModeSelectorProps {
  editingMcpServer?: MCPServerSettings | null;
  importMode?: string;
  jsonInput?: string;
  jsonValidationError?: string;
  onImportModeChange?: (mode: string) => void;
  onJsonInputChange?: (value: string) => void;
  onJsonValidationError?: (error: string) => void;
}

const ImportModeSelector: React.FC<ImportModeSelectorProps> = ({
  importMode,
  onImportModeChange,
  jsonInput,
  onJsonInputChange,
  jsonValidationError,
  onJsonValidationError,
  editingMcpServer,
}) => {
  const { t } = useTranslation('settings');

  const handleJsonInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    onJsonInputChange?.(value);

    // Validate JSON as user types
    try {
      if (value.trim()) {
        const parsed = JSON.parse(value);
        // Basic validation
        if (!parsed.type) {
          onJsonValidationError?.(t('mcpForm.validation.missingType'));
        } else if (parsed.type === 'stdio' && !parsed.command) {
          onJsonValidationError?.(t('mcpForm.validation.stdioRequiresCommand'));
        } else if ((parsed.type === 'http' || parsed.type === 'sse') && !parsed.url) {
          onJsonValidationError?.(t('mcpForm.validation.httpRequiresUrl', { type: parsed.type }));
        } else {
          onJsonValidationError?.('');
        }
      }
    } catch (_err) {
      if (value.trim()) {
        onJsonValidationError?.(t('mcpForm.validation.invalidJson'));
      } else {
        onJsonValidationError?.('');
      }
    }
  };

  return (
    <>
      {/* Import Mode Tabs - Only show when not editing */}
      {!editingMcpServer && (
        <div className="flex gap-2 mb-4">
          <button
            type="button"
            onClick={() => onImportModeChange?.('form')}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              importMode === 'form'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            {t('mcpForm.importMode.form')}
          </button>
          <button
            type="button"
            onClick={() => onImportModeChange?.('json')}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              importMode === 'json'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            {t('mcpForm.importMode.json')}
          </button>
        </div>
      )}

      {/* JSON Configuration Mode */}
      {importMode === 'json' && (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.jsonConfig')} *
            </label>
            <textarea
              value={jsonInput}
              onChange={handleJsonInputChange}
              className={`w-full px-3 py-2 border ${
                jsonValidationError ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
              } bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500 font-mono text-sm`}
              rows={8}
              placeholder={
                '{\n  "type": "stdio",\n  "command": "/path/to/server",\n  "args": ["--api-key", "abc123"],\n  "env": {\n    "CACHE_DIR": "/tmp"\n  }\n}'
              }
              required
            />
            {jsonValidationError && (
              <p className="text-xs text-red-500 mt-1">{jsonValidationError}</p>
            )}
            <p className="text-xs text-muted-foreground mt-2">
              {t('mcpForm.validation.jsonHelp')}
              <br />• stdio: {`{"type":"stdio","command":"npx","args":["@upstash/context7-mcp"]}`}
              <br />• http/sse: {`{"type":"http","url":"https://api.example.com/mcp"}`}
            </p>
          </div>
        </div>
      )}
    </>
  );
};

export default ImportModeSelector;
