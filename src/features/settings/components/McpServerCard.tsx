import { Edit3, Trash2, Terminal, Globe, Zap, Server } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';

// McpServer interface for this component
interface McpServer {
  id?: string | number;
  name: string;
  type?: string;
  scope?: string;
  config?: {
    command?: string;
    url?: string;
    args?: string[];
    env?: Record<string, string>;
  };
  [key: string]: unknown;
}

interface ServerConfig {
  command?: string;
  url?: string;
  args?: string[];
  env?: Record<string, string>;
}

interface Tool {
  name: string;
  [key: string]: unknown;
}

interface TestResult {
  success: boolean;
  message: string;
}

interface ServerTool {
  tools: Tool[];
}

interface McpServerCardProps {
  agent?: string;
  codex?: unknown;
  cursor?: unknown;
  onDelete?: (serverId: string | number | undefined, scope?: string) => void;
  onEdit?: (server: McpServer) => void;
  server?: McpServer;
  serverTools?: Record<string | number, ServerTool>;
  testResults?: Record<string | number, TestResult>;
}

const getTransportIcon = (type: string | undefined): React.ReactElement => {
  switch (type) {
    case 'stdio':
      return <Terminal className="w-4 h-4" />;
    case 'sse':
      return <Zap className="w-4 h-4" />;
    case 'http':
      return <Globe className="w-4 h-4" />;
    default:
      return <Server className="w-4 h-4" />;
  }
};

const McpServerCard: React.FC<McpServerCardProps> = ({
  server,
  onEdit,
  onDelete,
  testResults,
  serverTools,
  agent = 'claude', // claude, cursor, codex
}) => {
  const { t } = useTranslation('settings');

  if (!server) return null;

  // Get server identifier for different agents
  const serverId = agent === 'claude' ? server.id : server.name;

  return (
    <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            {agent === 'claude' ? getTransportIcon(server.type) : <Terminal className="w-4 h-4" />}
            <span className="font-medium text-foreground">{server.name}</span>

            {/* Type badge for Claude (has multiple types) */}
            {agent === 'claude' && (
              <Badge variant="outline" className="text-xs">
                {server.type}
              </Badge>
            )}

            {/* Stdio badge for Cursor/Codex (only stdio) */}
            {(agent === 'cursor' || agent === 'codex') && (
              <Badge variant="outline" className="text-xs">
                stdio
              </Badge>
            )}

            {/* Scope badge only for Claude */}
            {agent === 'claude' && server.scope && (
              <Badge variant="outline" className="text-xs">
                {server.scope === 'local'
                  ? t('mcpServers.scope.local')
                  : server.scope === 'user'
                    ? t('mcpServers.scope.user')
                    : server.scope}
              </Badge>
            )}
          </div>

          <div className="text-sm text-muted-foreground space-y-1">
            {/* Command config */}
            {server.config?.command && (
              <div>
                {t('mcpServers.config.command')}:{' '}
                <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded text-xs">
                  {server.config.command}
                </code>
              </div>
            )}

            {/* URL config (Claude only) */}
            {agent === 'claude' &&
              (server.type === 'sse' || server.type === 'http') &&
              server.config?.url && (
                <div>
                  {t('mcpServers.config.url')}:{' '}
                  <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded text-xs">
                    {server.config.url}
                  </code>
                </div>
              )}

            {/* Args config */}
            {server.config?.args && server.config.args.length > 0 && (
              <div>
                {t('mcpServers.config.args')}:{' '}
                <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded text-xs">
                  {server.config.args.join(' ')}
                </code>
              </div>
            )}

            {/* Environment config (Codex only) */}
            {agent === 'codex' &&
              server.config?.env &&
              Object.keys(server.config.env).length > 0 && (
                <div>
                  {t('mcpServers.config.environment')}:{' '}
                  <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded text-xs">
                    {Object.entries(server.config.env)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(', ')}
                  </code>
                </div>
              )}
          </div>

          {/* Test Results (Claude only) */}
          {agent === 'claude' && serverId && testResults?.[serverId] && (
            <div
              className={`mt-2 p-2 rounded text-xs ${
                testResults[serverId].success
                  ? 'bg-green-50 dark:bg-green-900/20 text-green-800 dark:text-green-200'
                  : 'bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-200'
              }`}
            >
              <div className="font-medium">{testResults[serverId].message}</div>
            </div>
          )}

          {/* Tools Discovery Results (Claude only) */}
          {agent === 'claude' &&
            serverId &&
            serverTools?.[serverId] &&
            serverTools[serverId].tools?.length > 0 && (
              <div className="mt-2 p-2 rounded text-xs bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-200">
                <div className="font-medium">
                  {t('mcpServers.tools.title')}{' '}
                  {t('mcpServers.tools.count', { count: serverTools[serverId].tools.length })}
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {serverTools[serverId].tools.slice(0, 5).map((tool: Tool, i: number) => (
                    <code key={i} className="bg-blue-100 dark:bg-blue-800 px-1 rounded">
                      {tool.name}
                    </code>
                  ))}
                  {serverTools[serverId].tools.length > 5 && (
                    <span className="text-xs opacity-75">
                      {t('mcpServers.tools.more', {
                        count: serverTools[serverId].tools.length - 5,
                      })}
                    </span>
                  )}
                </div>
              </div>
            )}
        </div>

        <div className="flex items-center gap-2 ml-4">
          <Button
            onClick={() => onEdit?.(server)}
            variant="ghost"
            size="sm"
            className="text-gray-600 hover:text-gray-700"
            title={t('mcpServers.actions.edit')}
          >
            <Edit3 className="w-4 h-4" />
          </Button>
          <Button
            onClick={() => onDelete?.(serverId, agent === 'claude' ? server.scope : undefined)}
            variant="ghost"
            size="sm"
            className="text-red-600 hover:text-red-700"
            title={t('mcpServers.actions.delete')}
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};
export default McpServerCard;
