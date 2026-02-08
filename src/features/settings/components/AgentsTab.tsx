import { useTranslation } from 'react-i18next';
import AgentListItem from './AgentListItem';
import AccountContent from './AccountContent';
import PermissionsContent from './PermissionsContent';
import McpServersContent from './McpServersContent';
import type { McpServer, Permission } from '../../../types/domain';

interface AgentsTabProps {
  // MCP Server props
  mcpServers?: any[];
  // Permissions props for Claude
  skipPermissions?: any[];
  // Permissions props for Codex
  codexPermissionMode?: any;
  // Permissions props for Cursor
  cursorSkipPermissions?: any[];
  allowedTools?: any[];
  claudeAuthStatus?: any[];
  codexAuthStatus?: any[];
  codexMcpServers?: any[];
  cursorAllowedCommands?: any[];
  cursorAuthStatus?: any[];
  cursorDisallowedCommands?: any[];
  cursorMcpServers?: any[];
  disallowedTools?: any[];
  handleClaudeLogin?: any;
  handleCodexLogin?: any;
  handleCodexMcpDelete?: any;
  handleCursorLogin?: any;
  handleMcpDelete?: any;
  handleMcpTest?: any;
  handleMcpToolsDiscovery?: any;
  mcpServerTools?: any[];
  mcpTestResults?: any[];
  mcpToolsLoading?: any;
  newAllowedTool?: any;
  newCursorCommand?: any;
  newCursorDisallowedCommand?: any;
  newDisallowedTool?: any;
  openCodexMcpForm?: any;
  openMcpForm?: any;
  selectedAgent?: any;
  selectedCategory?: any;
  setAllowedTools?: any[];
  setCodexPermissionMode?: any;
  setCursorAllowedCommands?: any[];
  setCursorDisallowedCommands?: any[];
  setCursorSkipPermissions?: any[];
  setDisallowedTools?: any[];
  setNewAllowedTool?: any;
  setNewCursorCommand?: any;
  setNewCursorDisallowedCommand?: any;
  setNewDisallowedTool?: any;
  setSelectedAgent?: any;
  setSelectedCategory?: any;
  setSkipPermissions?: any[];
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
  handleCodexMcpDelete
 }) => {
  const { t } = useTranslation('settings');

  return (
    <div className="flex flex-col md:flex-row h-full min-h-[400px] md:min-h-[500px]">
      {/* Mobile: Horizontal Agent Tabs */}
      <div className="md:hidden border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
        <div className="flex">
          <AgentListItem
            agentId="claude"
            authStatus={claudeAuthStatus}
            isSelected={selectedAgent === 'claude'}
            onClick={() => setSelectedAgent('claude')}
            isMobile={true}
          />
          <AgentListItem
            agentId="cursor"
            authStatus={cursorAuthStatus}
            isSelected={selectedAgent === 'cursor'}
            onClick={() => setSelectedAgent('cursor')}
            isMobile={true}
          />
          <AgentListItem
            agentId="codex"
            authStatus={codexAuthStatus}
            isSelected={selectedAgent === 'codex'}
            onClick={() => setSelectedAgent('codex')}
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
            onClick={() => setSelectedAgent('claude')}
          />
          <AgentListItem
            agentId="cursor"
            authStatus={cursorAuthStatus}
            isSelected={selectedAgent === 'cursor'}
            onClick={() => setSelectedAgent('cursor')}
          />
          <AgentListItem
            agentId="codex"
            authStatus={codexAuthStatus}
            isSelected={selectedAgent === 'codex'}
            onClick={() => setSelectedAgent('codex')}
          />
        </div>
      </div>

      {/* Main Panel */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Category Tabs */}
        <div className="border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
          <div className="flex px-2 md:px-4 overflow-x-auto">
            <button
              onClick={() => setSelectedCategory('account')}
              className={`px-3 md:px-4 py-2 md:py-3 text-xs md:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                selectedCategory === 'account'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('tabs.account')}
            </button>
            <button
              onClick={() => setSelectedCategory('permissions')}
              className={`px-3 md:px-4 py-2 md:py-3 text-xs md:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                selectedCategory === 'permissions'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('tabs.permissions')}
            </button>
            <button
              onClick={() => setSelectedCategory('mcp')}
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
                selectedAgent === 'claude' ? claudeAuthStatus :
                selectedAgent === 'cursor' ? cursorAuthStatus :
                codexAuthStatus
              }
              onLogin={
                selectedAgent === 'claude' ? handleClaudeLogin :
                selectedAgent === 'cursor' ? handleCursorLogin :
                handleCodexLogin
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
              onAdd={() => openMcpForm()}
              onEdit={(server) => openMcpForm(server)}
              onDelete={(serverId, scope) => handleMcpDelete(serverId, scope)}
              onTest={(serverId, scope) => handleMcpTest(serverId, scope)}
              onDiscoverTools={(serverId, scope) => handleMcpToolsDiscovery(serverId, scope)}
              testResults={mcpTestResults}
              serverTools={mcpServerTools}
              toolsLoading={mcpToolsLoading}
            />
          )}

          {selectedCategory === 'mcp' && selectedAgent === 'cursor' && (
            <McpServersContent
              agent="cursor"
              servers={cursorMcpServers}
              onAdd={() => {/* TODO: Add cursor MCP form */}}
              onEdit={(server) => {/* TODO: Edit cursor MCP form */}}
              onDelete={(serverId) => {/* TODO: Delete cursor MCP */}}
            />
          )}

          {selectedCategory === 'mcp' && selectedAgent === 'codex' && (
            <McpServersContent
              agent="codex"
              servers={codexMcpServers}
              onAdd={() => openCodexMcpForm()}
              onEdit={(server) => openCodexMcpForm(server)}
              onDelete={(serverId) => handleCodexMcpDelete(serverId)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default AgentsTab;