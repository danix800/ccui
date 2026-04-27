import React, { useCallback, useEffect, useRef, useState } from 'react';

import LoginModal from '@/components/LoginModal';
import GitSettings from '@/features/git/components/GitSettings';
import AgentsTab from '@/features/settings/components/AgentsTab';
import AppearanceTab from '@/features/settings/components/AppearanceTab';
import CodexMcpServerFormModal from '@/features/settings/components/CodexMcpServerFormModal';
import CredentialsSettings from '@/features/settings/components/CredentialsSettings';
import DingTalkSettings from '@/features/settings/components/DingTalkSettings';
import KeyboardShortcutsSettings from '@/features/settings/components/KeyboardShortcutsSettings';
import KnowledgeTab from '@/features/settings/components/KnowledgeTab';
import McpServerFormModal from '@/features/settings/components/McpServerFormModal';
import NtfySettings from '@/features/settings/components/NtfySettings';
import SettingsHeader from '@/features/settings/components/SettingsHeader';
import TabNavigation from '@/features/settings/components/TabNavigation';
import TTSTab from '@/features/settings/components/TTSTab';
import TasksSettings from '@/features/taskmaster/components/TasksSettings';
import { useAuthStatus } from '@/hooks/useAuthStatus';
import { useCodeEditorSettings } from '@/hooks/useCodeEditor';
import { useMcpServers, useCodexMcp, useCursorMcp } from '@/hooks/useMcpServers';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { MCPServerSettings as DomainMcpServer, ProjectViewModel } from '@shared/models';

const log = createLogger('Settings');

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

  // Editor connection mode (proxy vs direct)
  const [editorConnectionMode, setEditorConnectionModeState] = useState(
    () => localStorage.getItem('editorConnectionMode') || 'proxy'
  );
  const setEditorConnectionMode = (mode: string) => {
    setEditorConnectionModeState(mode);
    localStorage.setItem('editorConnectionMode', mode);
    window.dispatchEvent(new CustomEvent('editorConnectionModeChanged', { detail: mode }));
  };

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

  // Debounced backend sync: coalesces rapid localStorage writes into a single POST
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncProviderSettingsToBackend = useCallback(() => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      try {
        const claude = JSON.parse(localStorage.getItem('claude-settings') || '{}');
        const cursor = JSON.parse(localStorage.getItem('cursor-tools-settings') || '{}');
        const codex = JSON.parse(localStorage.getItem('codex-settings') || '{}');
        authenticatedFetch('/api/settings/provider-settings', {
          method: 'POST',
          body: JSON.stringify({ settings: { claude, cursor, codex } }),
        }).catch((err) => {
          log.warn('failed to sync provider settings to backend', { err });
        });
      } catch (_e) {
        // Ignore JSON parse errors during sync
      }
    }, 1000);
  }, []);

  // Instant-persist helpers: update localStorage immediately on every change
  const persistClaudeSettings = useCallback(
    (
      patch: Partial<{
        allowedTools: string[];
        disallowedTools: string[];
        skipPermissions: boolean;
        projectSortOrder: string;
      }>
    ) => {
      try {
        const raw = localStorage.getItem('claude-settings');
        const current = raw ? JSON.parse(raw) : {};
        localStorage.setItem(
          'claude-settings',
          JSON.stringify({ ...current, ...patch, lastUpdated: new Date().toISOString() })
        );
        syncProviderSettingsToBackend();
      } catch (_e) {
        log.error('failed to persist claude settings', { err: _e });
      }
    },
    [syncProviderSettingsToBackend]
  );

  const persistCursorSettings = useCallback(
    (
      patch: Partial<{
        allowedCommands: string[];
        disallowedCommands: string[];
        skipPermissions: boolean;
      }>
    ) => {
      try {
        const raw = localStorage.getItem('cursor-tools-settings');
        const current = raw ? JSON.parse(raw) : {};
        localStorage.setItem(
          'cursor-tools-settings',
          JSON.stringify({ ...current, ...patch, lastUpdated: new Date().toISOString() })
        );
        syncProviderSettingsToBackend();
      } catch (_e) {
        log.error('failed to persist cursor settings', { err: _e });
      }
    },
    [syncProviderSettingsToBackend]
  );

  const persistCodexSettings = useCallback(
    (patch: Partial<{ permissionMode: string }>) => {
      try {
        const raw = localStorage.getItem('codex-settings');
        const current = raw ? JSON.parse(raw) : {};
        localStorage.setItem(
          'codex-settings',
          JSON.stringify({ ...current, ...patch, lastUpdated: new Date().toISOString() })
        );
        syncProviderSettingsToBackend();
      } catch (_e) {
        log.error('failed to persist codex settings', { err: _e });
      }
    },
    [syncProviderSettingsToBackend]
  );

  // Auto-persist wrapper setters for Claude
  const updateAllowedTools = useCallback(
    (tools: string[]) => {
      setAllowedTools(tools);
      persistClaudeSettings({ allowedTools: tools });
    },
    [persistClaudeSettings]
  );
  const updateDisallowedTools = useCallback(
    (tools: string[]) => {
      setDisallowedTools(tools);
      persistClaudeSettings({ disallowedTools: tools });
    },
    [persistClaudeSettings]
  );
  const updateSkipPermissions = useCallback(
    (skip: boolean) => {
      setSkipPermissions(skip);
      persistClaudeSettings({ skipPermissions: skip });
    },
    [persistClaudeSettings]
  );
  const updateProjectSortOrder = useCallback(
    (order: string) => {
      setProjectSortOrder(order);
      persistClaudeSettings({ projectSortOrder: order });
    },
    [persistClaudeSettings]
  );

  // Auto-persist wrapper setters for Cursor
  const updateCursorAllowedCommands = useCallback(
    (cmds: string[]) => {
      setCursorAllowedCommands(cmds);
      persistCursorSettings({ allowedCommands: cmds });
    },
    [persistCursorSettings]
  );
  const updateCursorDisallowedCommands = useCallback(
    (cmds: string[]) => {
      setCursorDisallowedCommands(cmds);
      persistCursorSettings({ disallowedCommands: cmds });
    },
    [persistCursorSettings]
  );
  const updateCursorSkipPermissions = useCallback(
    (skip: boolean) => {
      setCursorSkipPermissions(skip);
      persistCursorSettings({ skipPermissions: skip });
    },
    [persistCursorSettings]
  );

  // Auto-persist wrapper setter for Codex
  const updateCodexPermissionMode = useCallback(
    (mode: string) => {
      setCodexPermissionMode(mode as 'strict' | 'normal' | 'bypass_all');
      persistCodexSettings({ permissionMode: mode });
    },
    [persistCodexSettings]
  );

  // MCP handlers (pass no-op for legacy setSaveStatus parameter)
  const noop = () => {};
  const handleMcpSubmit = (e: React.FormEvent) => mcpSubmit(e, noop as never);
  const handleMcpDelete = (serverId: string | number, scope: string) =>
    mcpDelete(String(serverId), scope, noop as never);
  const handleCodexMcpSubmit = (e: React.FormEvent) => codexMcpSubmit(e, noop as never);
  const handleCodexMcpDelete = (serverName: string) => codexMcpDelete(serverName, noop as never);
  const handleLoginComplete = (exitCode: number) => authLoginComplete(exitCode, noop);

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
      log.error('failed to load tool settings', { err: _error });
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
                setProjectSortOrder={updateProjectSortOrder}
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
                editorConnectionMode={editorConnectionMode}
                setEditorConnectionMode={setEditorConnectionMode}
              />
            )}

            {/* TTS Tab */}
            {activeTab === 'tts' && <TTSTab />}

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
                setSkipPermissions={updateSkipPermissions}
                allowedTools={allowedTools}
                setAllowedTools={updateAllowedTools}
                disallowedTools={disallowedTools}
                setDisallowedTools={updateDisallowedTools}
                newAllowedTool={newAllowedTool}
                setNewAllowedTool={setNewAllowedTool}
                newDisallowedTool={newDisallowedTool}
                setNewDisallowedTool={setNewDisallowedTool}
                cursorSkipPermissions={cursorSkipPermissions}
                setCursorSkipPermissions={updateCursorSkipPermissions}
                cursorAllowedCommands={cursorAllowedCommands}
                setCursorAllowedCommands={updateCursorAllowedCommands}
                cursorDisallowedCommands={cursorDisallowedCommands}
                setCursorDisallowedCommands={updateCursorDisallowedCommands}
                newCursorCommand={newCursorCommand}
                setNewCursorCommand={setNewCursorCommand}
                newCursorDisallowedCommand={newCursorDisallowedCommand}
                setNewCursorDisallowedCommand={setNewCursorDisallowedCommand}
                codexPermissionMode={codexPermissionMode}
                setCodexPermissionMode={updateCodexPermissionMode}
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

            {/* Knowledge Tab */}
            {activeTab === 'knowledge' && <KnowledgeTab />}

            {/* API & Tokens Tab */}
            {activeTab === 'api' && (
              <div className="space-y-6 md:space-y-8">
                <CredentialsSettings />
              </div>
            )}

            {/* Notifications Tab */}
            {activeTab === 'notifications' && (
              <div className="space-y-6 md:space-y-8">
                <NtfySettings />
                <hr className="border-border" />
                <DingTalkSettings />
              </div>
            )}

            {/* Keyboard Shortcuts Tab */}
            {activeTab === 'shortcuts' && <KeyboardShortcutsSettings />}
          </div>
        </div>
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
