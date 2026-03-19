import React, { useCallback, useEffect, useState } from 'react';

import LoginModal from '@/components/LoginModal';
import GitSettings from '@/features/git/components/GitSettings';
import AgentsTab from '@/features/settings/components/AgentsTab';
import AppearanceTab from '@/features/settings/components/AppearanceTab';
import CodexMcpServerFormModal from '@/features/settings/components/CodexMcpServerFormModal';
import CredentialsSettings from '@/features/settings/components/CredentialsSettings';
import KeyboardShortcutsSettings from '@/features/settings/components/KeyboardShortcutsSettings';
import McpServerFormModal from '@/features/settings/components/McpServerFormModal';
import SettingsFooter from '@/features/settings/components/SettingsFooter';
import SettingsHeader from '@/features/settings/components/SettingsHeader';
import TabNavigation from '@/features/settings/components/TabNavigation';
import { useSettingsPersistence } from '@/features/settings/hooks/useSettings';
import TasksSettings from '@/features/taskmaster/components/TasksSettings';
import { useAuthStatus } from '@/hooks/useAuthStatus';
import { useCodeEditorSettings } from '@/hooks/useCodeEditor';
import { useMcpServers, useCodexMcp, useCursorMcp } from '@/hooks/useMcpServers';

import type { MCPServerSettings as DomainMcpServer, ProjectViewModel } from '@shared/models';

interface SettingsProps {
  initialTab?: string;
  isOpen?: boolean;
  onClose?: () => void;
  projects?: ProjectViewModel[];
}

const Settings: React.FC<SettingsProps> = ({
  isOpen,
  onClose,
  projects = [],
  initialTab = 'agents',
}) => {
  // Claude permission settings
  const [allowedTools, setAllowedTools] = useState<string[]>([]);
  const [disallowedTools, setDisallowedTools] = useState<string[]>([]);
  const [newAllowedTool, setNewAllowedTool] = useState<string>('');
  const [newDisallowedTool, setNewDisallowedTool] = useState<string>('');
  const [skipPermissions, setSkipPermissions] = useState<boolean>(false);

  // Save state
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveStatus, setSaveStatus] = useState<'success' | 'error' | null>(null);

  // UI state
  const [projectSortOrder, setProjectSortOrder] = useState<string>('name');
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [selectedAgent, setSelectedAgent] = useState<string>('claude');
  const [selectedCategory, setSelectedCategory] = useState<string>('account');

  // Code Editor settings (using existing hook)
  const {
    isDarkMode: codeEditorThemeIsDark,
    setIsDarkMode: setCodeEditorThemeIsDark,
    wordWrap: codeEditorWordWrap,
    setWordWrap: setCodeEditorWordWrap,
    minimapEnabled: codeEditorShowMinimap,
    setMinimapEnabled: setCodeEditorShowMinimap,
    showLineNumbers: codeEditorLineNumbers,
    setShowLineNumbers: setCodeEditorLineNumbers,
    fontSize: codeEditorFontSize,
    setFontSize: setCodeEditorFontSize,
  } = useCodeEditorSettings();

  // Convert boolean dark mode to theme string for compatibility
  const codeEditorTheme = codeEditorThemeIsDark ? 'dark' : 'light';
  const setCodeEditorTheme = (theme: string) => setCodeEditorThemeIsDark(theme === 'dark');

  // Cursor-specific states
  const [cursorAllowedCommands, setCursorAllowedCommands] = useState<string[]>([]);
  const [cursorDisallowedCommands, setCursorDisallowedCommands] = useState<string[]>([]);
  const [cursorSkipPermissions, setCursorSkipPermissions] = useState<boolean>(false);
  const [newCursorCommand, setNewCursorCommand] = useState<string>('');
  const [newCursorDisallowedCommand, setNewCursorDisallowedCommand] = useState<string>('');

  // Codex permission mode
  const [codexPermissionMode, setCodexPermissionMode] = useState<
    'strict' | 'normal' | 'bypass_all'
  >('normal');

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
    handleMcpToolsDiscovery,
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
    handleCodexMcpDelete: codexMcpDelete,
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
    closeLoginModal,
  } = useAuthStatus(projects.map((p) => ({ name: p.name, path: p.path || '' })));

  // Use settings persistence hook
  const { saveSettings: persistSettings } = useSettingsPersistence();

  // Wrapper handlers that pass setSaveStatus
  const handleMcpSubmit = (e: React.FormEvent) => mcpSubmit(e, setSaveStatus);
  const handleMcpDelete = (serverId: string | number, scope: string) =>
    mcpDelete(String(serverId), scope, setSaveStatus);
  const handleCodexMcpSubmit = (e: React.FormEvent) => codexMcpSubmit(e, setSaveStatus);
  const handleCodexMcpDelete = (serverName: string) => codexMcpDelete(serverName, setSaveStatus);
  const handleLoginComplete = (exitCode: number) =>
    authLoginComplete(exitCode, (status: string) =>
      setSaveStatus(status as 'success' | 'error' | null)
    );

  const loadSettings = useCallback(async () => {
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
        setCodexPermissionMode(codexSettings.permissionMode || 'normal');
      } else {
        setCodexPermissionMode('normal');
      }

      // Load MCP servers from API
      await fetchMcpServers();
      await fetchCursorMcpServers();
      await fetchCodexMcpServers();
    } catch (_error) {
      console.error('Error loading tool settings:', _error);
      setAllowedTools([]);
      setDisallowedTools([]);
      setSkipPermissions(false);
      setProjectSortOrder('name');
    }
  }, [fetchCodexMcpServers, fetchCursorMcpServers, fetchMcpServers]);

  useEffect(() => {
    if (isOpen) {
      loadSettings();
      checkAllAuthStatus();
      setActiveTab(initialTab);
    }
  }, [checkAllAuthStatus, initialTab, isOpen, loadSettings]);

  const saveSettings = () => {
    setIsSaving(true);
    setSaveStatus(null);

    try {
      // Prepare settings data
      const claudeData = {
        allowedTools,
        disallowedTools,
        skipPermissions,
      };

      const cursorData = {
        allowedCommands: cursorAllowedCommands,
        disallowedCommands: cursorDisallowedCommands,
        skipPermissions: cursorSkipPermissions,
      };

      const codexData = {
        permissionMode: codexPermissionMode,
      };

      // Use the persistence hook
      const success = persistSettings(claudeData, cursorData, codexData);

      if (success) {
        setSaveStatus('success');
        setTimeout(() => {
          onClose?.();
        }, 1000);
      } else {
        setSaveStatus('error');
      }
    } catch (_error) {
      console.error('Error saving tool settings:', _error);
      setSaveStatus('error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClose = () => {
    onClose?.();
  };

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop fixed inset-0 flex items-center justify-center z-[9999] md:p-4 bg-background/95"
      onClick={handleClose}
    >
      <div
        className="bg-background border border-border md:rounded-lg shadow-xl w-full md:max-w-4xl h-full md:h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <SettingsHeader onClose={handleClose} />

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
                codeEditorFontSize={parseInt(codeEditorFontSize, 10) || 14}
                setCodeEditorFontSize={(size: number) => setCodeEditorFontSize(String(size))}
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
                setCodexPermissionMode={setCodexPermissionMode as (mode: string) => void}
                mcpServers={mcpServers as never}
                openMcpForm={openMcpForm as (server?: DomainMcpServer) => void}
                handleMcpDelete={handleMcpDelete}
                handleMcpTest={handleMcpTest as (serverId: string | number, scope: string) => void}
                handleMcpToolsDiscovery={
                  handleMcpToolsDiscovery as (serverId: string | number, scope: string) => void
                }
                mcpTestResults={mcpTestResults}
                mcpServerTools={mcpServerTools as Record<string, unknown[]>}
                mcpToolsLoading={mcpToolsLoading}
                cursorMcpServers={cursorMcpServers as never}
                codexMcpServers={codexMcpServers as never}
                openCodexMcpForm={openCodexMcpForm as (server?: DomainMcpServer) => void}
                handleCodexMcpDelete={handleCodexMcpDelete}
              />
            )}

            {/* MCP Server Form Modal */}
            <McpServerFormModal
              showMcpForm={showMcpForm}
              editingMcpServer={editingMcpServer as DomainMcpServer | null}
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
              editingCodexMcpServer={editingCodexMcpServer as DomainMcpServer | null}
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

            {/* Keyboard Shortcuts Tab */}
            {activeTab === 'shortcuts' && <KeyboardShortcutsSettings />}
          </div>
        </div>

        <SettingsFooter
          saveStatus={saveStatus}
          isSaving={isSaving}
          onClose={handleClose}
          saveSettings={saveSettings}
        />
      </div>

      {/* Login Modal */}
      <LoginModal
        key={loginProvider}
        isOpen={showLoginModal}
        onClose={closeLoginModal}
        provider={loginProvider as 'claude' | 'cursor' | 'codex'}
        project={selectedProject as ProjectViewModel | undefined}
        onComplete={handleLoginComplete}
        isAuthenticated={
          loginProvider === 'claude'
            ? claudeAuthStatus.authenticated
            : loginProvider === 'cursor'
              ? cursorAuthStatus.authenticated
              : loginProvider === 'codex'
                ? codexAuthStatus.authenticated
                : false
        }
      />
    </div>
  );
};

export default Settings;
