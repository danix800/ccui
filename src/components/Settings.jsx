import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import CredentialsSettings from './CredentialsSettings';
import GitSettings from './GitSettings';
import TasksSettings from './TasksSettings';
import LoginModal from './LoginModal';

// Settings components
import AppearanceTab from './settings/AppearanceTab';
import McpServerFormModal from './settings/McpServerFormModal';
import CodexMcpServerFormModal from './settings/CodexMcpServerFormModal';
import SettingsHeader from './settings/SettingsHeader';
import TabNavigation from './settings/TabNavigation';
import SettingsFooter from './settings/SettingsFooter';
import AgentsTab from './settings/AgentsTab';

// Custom hooks
import { useMcpServers } from '../hooks/useMcpServers';
import { useCodexMcp } from '../hooks/useCodexMcp';
import { useCursorMcp } from '../hooks/useCursorMcp';
import { useAuthStatus } from '../hooks/useAuthStatus';

function Settings({ isOpen, onClose, projects = [], initialTab = 'agents' }) {
  const { t } = useTranslation('settings');

  // Claude permission settings
  const [allowedTools, setAllowedTools] = useState([]);
  const [disallowedTools, setDisallowedTools] = useState([]);
  const [newAllowedTool, setNewAllowedTool] = useState('');
  const [newDisallowedTool, setNewDisallowedTool] = useState('');
  const [skipPermissions, setSkipPermissions] = useState(false);

  // Save state
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);

  // UI state
  const [projectSortOrder, setProjectSortOrder] = useState('name');
  const [activeTab, setActiveTab] = useState(initialTab);
  const [selectedAgent, setSelectedAgent] = useState('claude');
  const [selectedCategory, setSelectedCategory] = useState('account');

  // Code Editor settings
  const [codeEditorTheme, setCodeEditorTheme] = useState(() =>
    localStorage.getItem('codeEditorTheme') || 'dark'
  );
  const [codeEditorWordWrap, setCodeEditorWordWrap] = useState(() =>
    localStorage.getItem('codeEditorWordWrap') === 'true'
  );
  const [codeEditorShowMinimap, setCodeEditorShowMinimap] = useState(() =>
    localStorage.getItem('codeEditorShowMinimap') !== 'false'
  );
  const [codeEditorLineNumbers, setCodeEditorLineNumbers] = useState(() =>
    localStorage.getItem('codeEditorLineNumbers') !== 'false'
  );
  const [codeEditorFontSize, setCodeEditorFontSize] = useState(() =>
    localStorage.getItem('codeEditorFontSize') || '14'
  );

  // Cursor-specific states
  const [cursorAllowedCommands, setCursorAllowedCommands] = useState([]);
  const [cursorDisallowedCommands, setCursorDisallowedCommands] = useState([]);
  const [cursorSkipPermissions, setCursorSkipPermissions] = useState(false);
  const [newCursorCommand, setNewCursorCommand] = useState('');
  const [newCursorDisallowedCommand, setNewCursorDisallowedCommand] = useState('');

  // Codex permission mode
  const [codexPermissionMode, setCodexPermissionMode] = useState('default');

  // Use custom hooks
  const {
    mcpServers,
    showMcpForm,
    editingMcpServer,
    mcpFormData,
    mcpLoading,
    mcpTestResults,
    mcpServerTools,
    mcpToolsLoading,
    jsonValidationError,
    setMcpFormData,
    setJsonValidationError,
    fetchMcpServers,
    openMcpForm,
    resetMcpForm,
    handleMcpSubmit: mcpSubmit,
    handleMcpDelete: mcpDelete,
    handleMcpTest,
    handleMcpToolsDiscovery
  } = useMcpServers();

  const {
    codexMcpServers,
    showCodexMcpForm,
    codexMcpFormData,
    editingCodexMcpServer,
    codexMcpLoading,
    setCodexMcpFormData,
    fetchCodexMcpServers,
    openCodexMcpForm,
    resetCodexMcpForm,
    handleCodexMcpSubmit: codexMcpSubmit,
    handleCodexMcpDelete: codexMcpDelete
  } = useCodexMcp();

  const { cursorMcpServers, fetchCursorMcpServers } = useCursorMcp();

  const {
    claudeAuthStatus,
    cursorAuthStatus,
    codexAuthStatus,
    showLoginModal,
    loginProvider,
    selectedProject,
    checkAllAuthStatus,
    handleClaudeLogin,
    handleCursorLogin,
    handleCodexLogin,
    handleLoginComplete: authLoginComplete,
    closeLoginModal
  } = useAuthStatus(projects);

  // Use settings persistence hook
  const { saveSettings: persistSettings } = useSettingsPersistence();

  // Wrapper handlers that pass setSaveStatus
  const handleMcpSubmit = (e) => mcpSubmit(e, setSaveStatus);
  const handleMcpDelete = (serverId, scope) => mcpDelete(serverId, scope, setSaveStatus);
  const handleCodexMcpSubmit = (e) => codexMcpSubmit(e, setSaveStatus);
  const handleCodexMcpDelete = (serverName) => codexMcpDelete(serverName, setSaveStatus);
  const handleLoginComplete = (exitCode) => authLoginComplete(exitCode, setSaveStatus);

  useEffect(() => {
    if (isOpen) {
      loadSettings();
      checkAllAuthStatus();
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab, checkAllAuthStatus]);

  // Persist code editor settings to localStorage
  useEffect(() => {
    localStorage.setItem('codeEditorTheme', codeEditorTheme);
    localStorage.setItem('codeEditorWordWrap', codeEditorWordWrap.toString());
    localStorage.setItem('codeEditorShowMinimap', codeEditorShowMinimap.toString());
    localStorage.setItem('codeEditorLineNumbers', codeEditorLineNumbers.toString());
    localStorage.setItem('codeEditorFontSize', codeEditorFontSize);
    window.dispatchEvent(new Event('codeEditorSettingsChanged'));
  }, [codeEditorTheme, codeEditorWordWrap, codeEditorShowMinimap, codeEditorLineNumbers, codeEditorFontSize]);

  const loadSettings = async () => {
    try {
      // Load Claude settings from localStorage
      const savedSettings = localStorage.getItem('claude-settings');

      if (savedSettings) {
        const settings = JSON.parse(savedSettings);
        setAllowedTools(settings.allowedTools || []);
        setDisallowedTools(settings.disallowedTools || []);
        setSkipPermissions(settings.skipPermissions || false);
        setProjectSortOrder(settings.projectSortOrder || 'name');
      } else {
        setAllowedTools([]);
        setDisallowedTools([]);
        setSkipPermissions(false);
        setProjectSortOrder('name');
      }

      // Load Cursor settings from localStorage
      const savedCursorSettings = localStorage.getItem('cursor-tools-settings');

      if (savedCursorSettings) {
        const cursorSettings = JSON.parse(savedCursorSettings);
        setCursorAllowedCommands(cursorSettings.allowedCommands || []);
        setCursorDisallowedCommands(cursorSettings.disallowedCommands || []);
        setCursorSkipPermissions(cursorSettings.skipPermissions || false);
      } else {
        setCursorAllowedCommands([]);
        setCursorDisallowedCommands([]);
        setCursorSkipPermissions(false);
      }

      // Load Codex settings from localStorage
      const savedCodexSettings = localStorage.getItem('codex-settings');

      if (savedCodexSettings) {
        const codexSettings = JSON.parse(savedCodexSettings);
        setCodexPermissionMode(codexSettings.permissionMode || 'default');
      } else {
        setCodexPermissionMode('default');
      }

      // Load MCP servers from API
      await fetchMcpServers();
      await fetchCursorMcpServers();
      await fetchCodexMcpServers();
    } catch (error) {
      console.error('Error loading tool settings:', error);
      setAllowedTools([]);
      setDisallowedTools([]);
      setSkipPermissions(false);
      setProjectSortOrder('name');
    }
  };

  const saveSettings = () => {
    setIsSaving(true);
    setSaveStatus(null);

    try {
      // Save Claude settings
      const claudeSettings = {
        allowedTools,
        disallowedTools,
        skipPermissions,
        projectSortOrder,
        lastUpdated: new Date().toISOString()
      };

      // Save Cursor settings
      const cursorSettings = {
        allowedCommands: cursorAllowedCommands,
        disallowedCommands: cursorDisallowedCommands,
        skipPermissions: cursorSkipPermissions,
        lastUpdated: new Date().toISOString()
      };

      // Save Codex settings
      const codexSettings = {
        permissionMode: codexPermissionMode,
        lastUpdated: new Date().toISOString()
      };

      // Save to localStorage
      localStorage.setItem('claude-settings', JSON.stringify(claudeSettings));
      localStorage.setItem('cursor-tools-settings', JSON.stringify(cursorSettings));
      localStorage.setItem('codex-settings', JSON.stringify(codexSettings));

      setSaveStatus('success');

      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (error) {
      console.error('Error saving tool settings:', error);
      setSaveStatus('error');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop fixed inset-0 flex items-center justify-center z-[9999] md:p-4 bg-background/95">
      <div className="bg-background border border-border md:rounded-lg shadow-xl w-full md:max-w-4xl h-full md:h-[90vh] flex flex-col">
        <SettingsHeader onClose={onClose} />

        <div className="flex-1 overflow-y-auto">
          <TabNavigation activeTab={activeTab} setActiveTab={setActiveTab} />
          <div className="p-4 md:p-6 space-y-6 md:space-y-8 pb-safe-area-inset-bottom">

            {/* Appearance Tab */}
            {activeTab === 'appearance' && (
              <AppearanceTab
                projectSortOrder={projectSortOrder}
                setProjectSortOrder={setProjectSortOrder}
                codeEditorTheme={codeEditorTheme}
                setCodeEditorTheme={setCodeEditorTheme}
                codeEditorWordWrap={codeEditorWordWrap}
                setCodeEditorWordWrap={setCodeEditorWordWrap}
                codeEditorShowMinimap={codeEditorShowMinimap}
                setCodeEditorShowMinimap={setCodeEditorShowMinimap}
                codeEditorLineNumbers={codeEditorLineNumbers}
                setCodeEditorLineNumbers={setCodeEditorLineNumbers}
                codeEditorFontSize={codeEditorFontSize}
                setCodeEditorFontSize={setCodeEditorFontSize}
              />
            )}

            {/* Git Tab */}
            {activeTab === 'git' && <GitSettings />}

            {/* Agents Tab */}
            {activeTab === 'agents' && (
              <AgentsTab
                selectedAgent={selectedAgent}
                setSelectedAgent={setSelectedAgent}
                selectedCategory={selectedCategory}
                setSelectedCategory={setSelectedCategory}
                claudeAuthStatus={claudeAuthStatus}
                cursorAuthStatus={cursorAuthStatus}
                codexAuthStatus={codexAuthStatus}
                handleClaudeLogin={handleClaudeLogin}
                handleCursorLogin={handleCursorLogin}
                handleCodexLogin={handleCodexLogin}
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
                cursorSkipPermissions={cursorSkipPermissions}
                setCursorSkipPermissions={setCursorSkipPermissions}
                cursorAllowedCommands={cursorAllowedCommands}
                setCursorAllowedCommands={setCursorAllowedCommands}
                cursorDisallowedCommands={cursorDisallowedCommands}
                setCursorDisallowedCommands={setCursorDisallowedCommands}
                newCursorCommand={newCursorCommand}
                setNewCursorCommand={setNewCursorCommand}
                newCursorDisallowedCommand={newCursorDisallowedCommand}
                setNewCursorDisallowedCommand={setNewCursorDisallowedCommand}
                codexPermissionMode={codexPermissionMode}
                setCodexPermissionMode={setCodexPermissionMode}
                mcpServers={mcpServers}
                openMcpForm={openMcpForm}
                handleMcpDelete={handleMcpDelete}
                handleMcpTest={handleMcpTest}
                handleMcpToolsDiscovery={handleMcpToolsDiscovery}
                mcpTestResults={mcpTestResults}
                mcpServerTools={mcpServerTools}
                mcpToolsLoading={mcpToolsLoading}
                cursorMcpServers={cursorMcpServers}
                codexMcpServers={codexMcpServers}
                openCodexMcpForm={openCodexMcpForm}
                handleCodexMcpDelete={handleCodexMcpDelete}
              />
            )}

            {/* MCP Server Form Modal */}
            <McpServerFormModal
              showMcpForm={showMcpForm}
              editingMcpServer={editingMcpServer}
              mcpFormData={mcpFormData}
              setMcpFormData={setMcpFormData}
              mcpLoading={mcpLoading}
              handleMcpSubmit={handleMcpSubmit}
              resetMcpForm={resetMcpForm}
              jsonValidationError={jsonValidationError}
              setJsonValidationError={setJsonValidationError}
              projects={projects}
            />

            {/* Codex MCP Server Form Modal */}
            <CodexMcpServerFormModal
              showCodexMcpForm={showCodexMcpForm}
              editingCodexMcpServer={editingCodexMcpServer}
              codexMcpFormData={codexMcpFormData}
              setCodexMcpFormData={setCodexMcpFormData}
              codexMcpLoading={codexMcpLoading}
              handleCodexMcpSubmit={handleCodexMcpSubmit}
              resetCodexMcpForm={resetCodexMcpForm}
            />

            {/* Tasks Tab */}
            {activeTab === 'tasks' && (
              <div className="space-y-6 md:space-y-8">
                <TasksSettings />
              </div>
            )}

            {/* API & Tokens Tab */}
            {activeTab === 'api' && (
              <div className="space-y-6 md:space-y-8">
                <CredentialsSettings />
              </div>
            )}
          </div>
        </div>

        <SettingsFooter
          saveStatus={saveStatus}
          isSaving={isSaving}
          onClose={onClose}
          saveSettings={saveSettings}
        />
      </div>

      {/* Login Modal */}
      <LoginModal
        key={loginProvider}
        isOpen={showLoginModal}
        onClose={closeLoginModal}
        provider={loginProvider}
        project={selectedProject}
        onComplete={handleLoginComplete}
        isAuthenticated={
          loginProvider === 'claude' ? claudeAuthStatus.authenticated :
          loginProvider === 'cursor' ? cursorAuthStatus.authenticated :
          loginProvider === 'codex' ? codexAuthStatus.authenticated :
          false
        }
      />
    </div>
  );
}

export default Settings;
