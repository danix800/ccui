import { Plus, Server } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import McpServerCard from '@/features/settings/components/McpServerCard';

import type { McpServer } from '@/features/settings/components/McpServerCard';
import type { MCPServerSettings } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';

// Convert MCPServerSettings to the legacy format expected by McpServerCard
function toMcpServerFormat(server: MCPServerSettings): McpServer {
  return {
    ...server,
    config: {
      command: server.command,
      url: server.url,
      args: server.args,
      env: server.env,
    },
  };
}

interface TestResult {
  success?: boolean;
  message?: string;
}

type Tool = {
  name: string;
} & UnknownRecord;

interface ServerTool {
  tools?: Tool[];
}

type CardTestResult = { success: boolean; message: string };
type CardServerTool = { tools: Tool[] };

function toCardTestResults(
  results: Record<string | number, TestResult> | undefined
): Record<string | number, CardTestResult> | undefined {
  if (!results) return undefined;
  const normalized: Record<string | number, CardTestResult> = {};
  for (const [key, value] of Object.entries(results)) {
    normalized[key] = {
      success: value.success === true,
      message: typeof value.message === 'string' ? value.message : '',
    };
  }
  return normalized;
}

function toCardServerTools(
  tools: Record<string | number, ServerTool> | undefined
): Record<string | number, CardServerTool> | undefined {
  if (!tools) return undefined;
  const normalized: Record<string | number, CardServerTool> = {};
  for (const [key, value] of Object.entries(tools)) {
    normalized[key] = { tools: Array.isArray(value.tools) ? value.tools : [] };
  }
  return normalized;
}

interface McpServerListProps {
  agent?: string;
  onAdd?: () => void;
  onDelete?: (serverId: string | number | undefined, scope?: string) => void;
  onEdit?: (server: MCPServerSettings) => void;
  serverTools?: Record<string | number, ServerTool>;
  servers?: MCPServerSettings[];
  showHelpSection?: boolean;
  testResults?: Record<string | number, TestResult>;
}

// Agent-specific configurations
const getAgentConfig = (agent: string) => {
  switch (agent) {
    case 'claude':
      return {
        iconColor: 'text-purple-500',
        buttonClass: 'bg-purple-600 hover:bg-purple-700 text-white',
        descriptionKey: 'mcpServers.description.claude',
      };
    case 'cursor':
      return {
        iconColor: 'text-purple-500',
        buttonClass: 'bg-purple-600 hover:bg-purple-700 text-white',
        descriptionKey: 'mcpServers.description.cursor',
      };
    case 'codex':
      return {
        iconColor: 'text-gray-700 dark:text-gray-300',
        buttonClass:
          'bg-gray-800 hover:bg-gray-900 dark:bg-gray-700 dark:hover:bg-gray-600 text-white',
        descriptionKey: 'mcpServers.description.codex',
      };
    default:
      return {
        iconColor: 'text-gray-500',
        buttonClass: 'bg-gray-600 hover:bg-gray-700 text-white',
        descriptionKey: 'mcpServers.description.claude',
      };
  }
};

const McpServerList: React.FC<McpServerListProps> = ({
  agent = 'claude',
  servers,
  onAdd,
  onEdit,
  onDelete,
  testResults,
  serverTools,
  showHelpSection = false,
}) => {
  const { t } = useTranslation('settings');
  const config = getAgentConfig(agent);
  const cardTestResults = toCardTestResults(testResults);
  const cardServerTools = toCardServerTools(serverTools);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Server className={`w-5 h-5 ${config.iconColor}`} />
        <h3 className="text-lg font-medium text-foreground">{t('mcpServers.title')}</h3>
      </div>

      {/* Description */}
      <p className="text-sm text-muted-foreground">{t(config.descriptionKey)}</p>

      {/* Add Button */}
      <div className="flex justify-between items-center">
        <Button onClick={onAdd} className={config.buttonClass} size="sm">
          <Plus className="w-4 h-4 mr-2" />
          {t('mcpServers.addButton')}
        </Button>
      </div>

      {/* Server List */}
      <div className="space-y-2">
        {servers?.map((server) => {
          const serverKey = server.id || server.name;
          return (
            <McpServerCard
              key={serverKey}
              server={toMcpServerFormat(server)}
              onEdit={onEdit ? () => onEdit(server) : undefined}
              onDelete={onDelete}
              testResults={cardTestResults}
              serverTools={cardServerTools}
              agent={agent}
            />
          );
        })}

        {/* Empty State */}
        {(servers?.length ?? 0) === 0 && (
          <div className="text-center py-8 text-gray-500 dark:text-gray-400">
            {t('mcpServers.empty')}
          </div>
        )}
      </div>

      {/* Help Section (Codex only) */}
      {showHelpSection && (
        <div className="bg-gray-100 dark:bg-gray-800/50 border border-gray-300 dark:border-gray-600 rounded-lg p-4">
          <h4 className="font-medium text-gray-900 dark:text-gray-100 mb-2">
            {t('mcpServers.help.title')}
          </h4>
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {t('mcpServers.help.description')}
          </p>
        </div>
      )}
    </div>
  );
};
export default McpServerList;
