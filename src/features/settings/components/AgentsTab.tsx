import { useTranslation } from 'react-i18next';

import AccountContent from '@/features/settings/components/AccountContent';
import AgentListItem from '@/features/settings/components/AgentListItem';
import McpServersContent from '@/features/settings/components/McpServersContent';
import PermissionsContent from '@/features/settings/components/PermissionsContent';

import type { McpServersContentProps } from '@/features/settings/components/McpServersContent';
import type { MCPServerSettings } from '@shared/models';

interface AuthStatus {
  authenticated: boolean;
  email?: string | null;
  loading: boolean;
  error?: string | null;
}

interface AgentsTabProps {
  // MCP Server props
  mcpServers?: MCPServerSettings[];
  // Permissions props for Claude
  skipPermissions?: boolean;
  // Permissions props for Codex
  codexPermissionMode?: string;
  // Permissions props for Cursor
  cursorSkipPermissions?: boolean;
  allowedTools?: string[];
  claudeAuthStatus?: AuthStatus;
  codexAuthStatus?: AuthStatus;
  codexMcpServers?: MCPServerSettings[];
  cursorAllowedCommands?: string[];
  cursorAuthStatus?: AuthStatus;
  cursorDisallowedCommands?: string[];
  cursorMcpServers?: MCPServerSettings[];
  disallowedTools?: string[];
  handleClaudeLogin?: () => void;
  handleCodexLogin?: () => void;
  handleCodexMcpDelete?: (serverName: string) => void;
  handleCursorLogin?: () => void;
  handleMcpDelete?: (serverId: string | number, scope: string) => void;
  handleMcpTest?: (serverId: string | number, scope: string) => void;
  handleMcpToolsDiscovery?: (serverId: string | number, scope: string) => void;
  mcpServerTools?: unknown;
  mcpTestResults?: unknown;
  mcpToolsLoading?: Record<string, boolean>;
  newAllowedTool?: string;
  newCursorCommand?: string;
  newCursorDisallowedCommand?: string;
  newDisallowedTool?: string;
  openCodexMcpForm?: (server?: MCPServerSettings) => void;
  openMcpForm?: (server?: MCPServerSettings) => void;
  selectedAgent?: string;
  selectedCategory?: string;
  setAllowedTools?: (tools: string[]) => void;
  setCodexPermissionMode?: (mode: string) => void;
  setCursorAllowedCommands?: (commands: string[]) => void;
  setCursorDisallowedCommands?: (commands: string[]) => void;
  setCursorSkipPermissions?: (skip: boolean) => void;
  setDisallowedTools?: (tools: string[]) => void;
  setNewAllowedTool?: (tool: string) => void;
  setNewCursorCommand?: (command: string) => void;
  setNewCursorDisallowedCommand?: (command: string) => void;
  setNewDisallowedTool?: (tool: string) => void;
  setSelectedAgent?: (agent: string) => void;
  setSelectedCategory?: (category: string) => void;
  setSkipPermissions?: (skip: boolean) => void;
}

const AgentsTab: React.FC<AgentsTabProps> = ({
  selectedAgent,
  setSelectedAgent,
  selectedCategory,
  setSelectedCategory,
  claudeAuthStatus,
  cursorAuthStatus,
  codexAuthStatus,
  handleClaudeLogin,
  handleCursorLogin,
  handleCodexLogin,
  // Permissions props for Claude
  skipPermissions,
  setSkipPermissions,
  allowedTools,
  setAllowedTools,
  disallowedTools,
  setDisallowedTools,
  newAllowedTool,
  setNewAllowedTool,
  newDisallowedTool,
  setNewDisallowedTool,
  // Permissions props for Cursor
  cursorSkipPermissions,
  setCursorSkipPermissions,
  cursorAllowedCommands,
  setCursorAllowedCommands,
  cursorDisallowedCommands,
  setCursorDisallowedCommands,
  newCursorCommand,
  setNewCursorCommand,
  newCursorDisallowedCommand,
  setNewCursorDisallowedCommand,
  // Permissions props for Codex
  codexPermissionMode,
  setCodexPermissionMode,
  // MCP Server props
  mcpServers,
  openMcpForm,
  handleMcpDelete,
  handleMcpTest,
  handleMcpToolsDiscovery,
  mcpTestResults,
  mcpServerTools,
  mcpToolsLoading,
  cursorMcpServers,
  codexMcpServers,
  openCodexMcpForm,
  handleCodexMcpDelete,
}) => {
  const { t } = useTranslation('settings');

  type McpTestResults = NonNullable<McpServersContentProps['testResults']>;
  type McpServerTools = NonNullable<McpServersContentProps['serverTools']>;

  const isMcpTestResults = (value: unknown): value is McpTestResults =>
    typeof value === 'object' && value !== null;
  const isMcpServerTools = (value: unknown): value is McpServerTools =>
    typeof value === 'object' && value !== null;

  return (
    <div className="flex flex-col md:flex-row h-full min-h-[400px] md:min-h-[500px]">
      {/* Mobile: Horizontal Agent Tabs */}
      <div className="md:hidden border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
        <div className="flex">
          <AgentListItem
            agentId="claude"
            authStatus={claudeAuthStatus}
            isSelected={selectedAgent === 'claude'}
            onClick={() => setSelectedAgent?.('claude')}
            isMobile={true}
          />
          <AgentListItem
            agentId="cursor"
            authStatus={cursorAuthStatus}
            isSelected={selectedAgent === 'cursor'}
            onClick={() => setSelectedAgent?.('cursor')}
            isMobile={true}
          />
          <AgentListItem
            agentId="codex"
            authStatus={codexAuthStatus}
            isSelected={selectedAgent === 'codex'}
            onClick={() => setSelectedAgent?.('codex')}
            isMobile={true}
          />
        </div>
      </div>

      {/* Desktop: Sidebar - Agent List */}
      <div className="hidden md:block w-48 border-r border-gray-200 dark:border-gray-700 flex-shrink-0">
        <div className="p-2">
          <AgentListItem
            agentId="claude"
            authStatus={claudeAuthStatus}
            isSelected={selectedAgent === 'claude'}
            onClick={() => setSelectedAgent?.('claude')}
          />
          <AgentListItem
            agentId="cursor"
            authStatus={cursorAuthStatus}
            isSelected={selectedAgent === 'cursor'}
            onClick={() => setSelectedAgent?.('cursor')}
          />
          <AgentListItem
            agentId="codex"
            authStatus={codexAuthStatus}
            isSelected={selectedAgent === 'codex'}
            onClick={() => setSelectedAgent?.('codex')}
          />
        </div>
      </div>

      {/* Main Panel */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Category Tabs */}
        <div className="border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
          <div className="flex px-2 md:px-4 overflow-x-auto">
            <button
              onClick={() => setSelectedCategory?.('account')}
              className={`px-3 md:px-4 py-2 md:py-3 text-xs md:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                selectedCategory === 'account'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('tabs.account')}
            </button>
            <button
              onClick={() => setSelectedCategory?.('permissions')}
              className={`px-3 md:px-4 py-2 md:py-3 text-xs md:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                selectedCategory === 'permissions'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('tabs.permissions')}
            </button>
            <button
              onClick={() => setSelectedCategory?.('mcp')}
              className={`px-3 md:px-4 py-2 md:py-3 text-xs md:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                selectedCategory === 'mcp'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('tabs.mcpServers')}
            </button>
          </div>
        </div>

        {/* Category Content */}
        <div className="flex-1 overflow-y-auto p-3 md:p-4">
          {/* Account Category */}
          {selectedCategory === 'account' && (
            <AccountContent
              agent={selectedAgent}
              authStatus={
                selectedAgent === 'claude'
                  ? claudeAuthStatus
                  : selectedAgent === 'cursor'
                    ? cursorAuthStatus
                    : codexAuthStatus
              }
              onLogin={
                selectedAgent === 'claude'
                  ? handleClaudeLogin
                  : selectedAgent === 'cursor'
                    ? handleCursorLogin
                    : handleCodexLogin
              }
            />
          )}

          {/* Permissions Category */}
          {selectedCategory === 'permissions' && selectedAgent === 'claude' && (
            <PermissionsContent
              agent="claude"
              skipPermissions={skipPermissions}
              setSkipPermissions={setSkipPermissions}
              allowedTools={allowedTools}
              setAllowedTools={setAllowedTools}
              disallowedTools={disallowedTools}
              setDisallowedTools={setDisallowedTools}
              newAllowedTool={newAllowedTool}
              setNewAllowedTool={setNewAllowedTool}
              newDisallowedTool={newDisallowedTool}
              setNewDisallowedTool={setNewDisallowedTool}
            />
          )}

          {selectedCategory === 'permissions' && selectedAgent === 'cursor' && (
            <PermissionsContent
              agent="cursor"
              skipPermissions={cursorSkipPermissions}
              setSkipPermissions={setCursorSkipPermissions}
              allowedCommands={cursorAllowedCommands}
              setAllowedCommands={setCursorAllowedCommands}
              disallowedCommands={cursorDisallowedCommands}
              setDisallowedCommands={setCursorDisallowedCommands}
              newAllowedCommand={newCursorCommand}
              setNewAllowedCommand={setNewCursorCommand}
              newDisallowedCommand={newCursorDisallowedCommand}
              setNewDisallowedCommand={setNewCursorDisallowedCommand}
            />
          )}

          {selectedCategory === 'permissions' && selectedAgent === 'codex' && (
            <PermissionsContent
              agent="codex"
              permissionMode={codexPermissionMode}
              setPermissionMode={setCodexPermissionMode}
            />
          )}

          {/* MCP Servers Category */}
          {selectedCategory === 'mcp' && selectedAgent === 'claude' && (
            <McpServersContent
              agent="claude"
              servers={mcpServers}
              onAdd={() => openMcpForm?.()}
              onEdit={(server: MCPServerSettings) => openMcpForm?.(server)}
              onDelete={(serverId: string | number | undefined, scope?: string) =>
                serverId !== undefined && handleMcpDelete?.(serverId, scope ?? '')
              }
              onTest={(serverId: string | number, scope: string) =>
                handleMcpTest?.(serverId, scope)
              }
              onDiscoverTools={(serverId: string | number, scope: string) =>
                handleMcpToolsDiscovery?.(serverId, scope)
              }
              testResults={isMcpTestResults(mcpTestResults) ? mcpTestResults : undefined}
              serverTools={isMcpServerTools(mcpServerTools) ? mcpServerTools : undefined}
              toolsLoading={mcpToolsLoading}
            />
          )}

          {selectedCategory === 'mcp' && selectedAgent === 'cursor' && (
            <McpServersContent
              agent="cursor"
              servers={cursorMcpServers}
              onAdd={() => {
                /* TODO: Add cursor MCP form */
              }}
              onEdit={() => {
                /* TODO: Edit cursor MCP form */
              }}
              onDelete={() => {
                /* TODO: Delete cursor MCP */
              }}
            />
          )}

          {selectedCategory === 'mcp' && selectedAgent === 'codex' && (
            <McpServersContent
              agent="codex"
              servers={codexMcpServers}
              onAdd={() => openCodexMcpForm?.()}
              onEdit={(server: MCPServerSettings) => openCodexMcpForm?.(server)}
              onDelete={(serverId: string | number | undefined) =>
                serverId !== undefined && handleCodexMcpDelete?.(String(serverId))
              }
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default AgentsTab;
