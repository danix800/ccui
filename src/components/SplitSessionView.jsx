/*
 * SplitSessionView.jsx - Multi-Panel Session Container
 *
 * Allows viewing multiple chat sessions side-by-side on large screens.
 * Features:
 * - Dynamic panel creation/removal
 * - Adjustable panel widths with drag handles
 * - Independent project AND session selection per panel
 * - Responsive: collapses to single view on smaller screens
 */

import React, { useState, useCallback, useRef, useEffect, memo } from 'react';
import { useTranslation } from 'react-i18next';
import ChatInterface from './ChatInterface';
import ErrorBoundary from './ErrorBoundary';
import ClaudeLogo from './ClaudeLogo';
import CursorLogo from './CursorLogo';
import { useAuth } from '../contexts/AuthContext';

// Minimum panel width in pixels
const MIN_PANEL_WIDTH = 400;
// Maximum number of panels allowed
const MAX_PANELS = 6;

/**
 * ProjectSelector - Dropdown to select a project for a panel
 */
const ProjectSelector = memo(function ProjectSelector({
  projects,
  selectedProject,
  onProjectSelect
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [aiMasterProject, setAiMasterProject] = useState(null);
  const dropdownRef = useRef(null);
  const { authenticatedFetch } = useAuth();

  // Fetch AI Master workspace info on mount
  useEffect(() => {
    const fetchAIMaster = async () => {
      try {
        const response = await authenticatedFetch('/api/ai-master/workspace');
        if (response.ok) {
          const data = await response.json();
          if (data.workspacePath) {
            // Create AI Master project entry
            setAiMasterProject({
              name: data.workspacePath.replace(/\//g, '-').replace(/^-/, ''),
              displayName: 'AI Master',
              fullPath: data.workspacePath,
              path: data.workspacePath,
              isAIMaster: true,
              sessionMeta: { total: 0 }
            });
          }
        }
      } catch (error) {
        // AI Master not available, ignore
      }
    };
    fetchAIMaster();
  }, [authenticatedFetch]);

  // Combine AI Master with other projects, ensuring AI Master is first and not duplicated
  const allProjects = React.useMemo(() => {
    if (!aiMasterProject) return projects || [];

    // Filter out any existing AI Master from projects list
    const filteredProjects = (projects || []).filter(p => {
      const projectPath = p.path || p.fullPath || '';
      return !projectPath.includes('.claude-code-ui/ai-master');
    });

    // Add AI Master at the beginning
    return [aiMasterProject, ...filteredProjects];
  }, [projects, aiMasterProject]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 px-2 py-1 text-xs bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded transition-colors min-w-0 max-w-[140px]"
      >
        <svg className="w-3.5 h-3.5 flex-shrink-0 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
        </svg>
        <span className="truncate">
          {selectedProject?.displayName || selectedProject?.name || t('splitView.selectProject', 'Select project...')}
        </span>
        <svg className="w-3 h-3 flex-shrink-0 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="absolute top-full left-0 mt-1 w-64 max-h-80 overflow-y-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-50">
          {allProjects.length === 0 ? (
            <div className="px-3 py-4 text-sm text-gray-500 dark:text-gray-400 text-center">
              {t('splitView.noProjects', 'No projects available')}
            </div>
          ) : (
            allProjects.map(project => (
              <button
                key={project.name}
                onClick={() => {
                  onProjectSelect(project);
                  setIsOpen(false);
                }}
                className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 text-left ${
                  selectedProject?.name === project.name ? 'bg-blue-50 dark:bg-blue-900/20' : ''
                } ${project.isAIMaster ? 'border-b border-gray-200 dark:border-gray-700' : ''}`}
              >
                {project.isAIMaster ? (
                  <svg className="w-4 h-4 flex-shrink-0 text-purple-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4 flex-shrink-0 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                  </svg>
                )}
                <div className="flex-1 min-w-0">
                  <div className={`truncate font-medium ${project.isAIMaster ? 'text-purple-600 dark:text-purple-400' : ''}`}>
                    {project.displayName || project.name}
                  </div>
                  <div className="truncate text-xs text-gray-500 dark:text-gray-400">
                    {project.isAIMaster ? 'Orchestration' : `${project.sessionMeta?.total || 0} sessions`}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
});

/**
 * SessionSelector - Dropdown to select a session for a panel
 */
const SessionSelector = memo(function SessionSelector({
  selectedProject,
  selectedSession,
  onSessionSelect,
  onNewSession
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!selectedProject) {
    return (
      <div className="text-xs text-gray-400 dark:text-gray-500 px-2 py-1">
        {t('splitView.selectProjectFirst', 'Select a project first')}
      </div>
    );
  }

  const allSessions = [
    ...(selectedProject.sessions || []).map(s => ({ ...s, __provider: 'claude' })),
    ...(selectedProject.cursorSessions || []).map(s => ({ ...s, __provider: 'cursor' })),
    ...(selectedProject.codexSessions || []).map(s => ({ ...s, __provider: 'codex' }))
  ];

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 px-2 py-1 text-xs bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded transition-colors min-w-0 max-w-[160px]"
      >
        {selectedSession ? (
          <>
            <div className="w-3.5 h-3.5 flex-shrink-0">
              {selectedSession.__provider === 'cursor' ? (
                <CursorLogo className="w-3.5 h-3.5" />
              ) : (
                <ClaudeLogo className="w-3.5 h-3.5" />
              )}
            </div>
            <span className="truncate">
              {selectedSession.__provider === 'cursor'
                ? (selectedSession.name || 'Untitled')
                : (selectedSession.summary || 'New Session')}
            </span>
          </>
        ) : (
          <>
            <svg className="w-3.5 h-3.5 flex-shrink-0 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
            <span className="text-gray-500 dark:text-gray-400">
              {t('splitView.selectSession', 'Select session...')}
            </span>
          </>
        )}
        <svg className="w-3 h-3 flex-shrink-0 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="absolute top-full left-0 mt-1 w-64 max-h-80 overflow-y-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-50">
          {/* New Session Option */}
          <button
            onClick={() => {
              onNewSession?.();
              setIsOpen(false);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 border-b border-gray-200 dark:border-gray-700"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            {t('splitView.newSession', 'New Session')}
          </button>

          {/* Session List */}
          {allSessions.length === 0 ? (
            <div className="px-3 py-4 text-sm text-gray-500 dark:text-gray-400 text-center">
              {t('splitView.noSessions', 'No sessions yet')}
            </div>
          ) : (
            allSessions.map(session => (
              <button
                key={session.id}
                onClick={() => {
                  onSessionSelect(session);
                  setIsOpen(false);
                }}
                className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 ${
                  selectedSession?.id === session.id ? 'bg-blue-50 dark:bg-blue-900/20' : ''
                }`}
              >
                <div className="w-4 h-4 flex-shrink-0">
                  {session.__provider === 'cursor' ? (
                    <CursorLogo className="w-4 h-4" />
                  ) : (
                    <ClaudeLogo className="w-4 h-4" />
                  )}
                </div>
                <span className="truncate flex-1 text-left">
                  {session.__provider === 'cursor'
                    ? (session.name || 'Untitled')
                    : (session.summary || 'New Session')}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
});

/**
 * PanelHeader - Header bar for each panel with project and session selectors
 */
const PanelHeader = memo(function PanelHeader({
  panelIndex,
  projects,
  selectedProject,
  selectedSession,
  onProjectSelect,
  onSessionSelect,
  onNewSession
}) {
  return (
    <div className="flex items-center px-2 py-1.5 bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 gap-2">
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <span className="text-xs text-gray-400 dark:text-gray-500 font-medium w-4 text-center flex-shrink-0">
          {panelIndex + 1}
        </span>
        <ProjectSelector
          projects={projects}
          selectedProject={selectedProject}
          onProjectSelect={onProjectSelect}
        />
        <span className="text-gray-300 dark:text-gray-600">/</span>
        <SessionSelector
          selectedProject={selectedProject}
          selectedSession={selectedSession}
          onSessionSelect={onSessionSelect}
          onNewSession={onNewSession}
        />
      </div>
    </div>
  );
});

/**
 * SessionPanel - Individual panel containing a ChatInterface
 * Note: memo removed because it was causing issues with session selection updates
 * The panel prop changes correctly but memo's shallow comparison was preventing re-renders
 */
function SessionPanel({
  panel,
  panelIndex,
  projects,
  ws,
  sendMessage,
  messages,
  onProjectSelect,
  onSessionSelect,
  onNewSession,
  onSessionActive,
  onSessionInactive,
  onSessionProcessing,
  onSessionNotProcessing,
  processingSessions,
  onReplaceTemporarySession,
  onNavigateToSession,
  onFileOpen,
  onShowSettings,
  autoExpandTools,
  showRawParameters,
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  externalMessageUpdate,
  isFocused
}) {
  return (
    <div className="flex flex-col min-w-0 h-full bg-white dark:bg-gray-900">
      <PanelHeader
        panelIndex={panelIndex}
        projects={projects}
        selectedProject={panel.project}
        selectedSession={panel.session}
        onProjectSelect={(project) => onProjectSelect(panel.id, project)}
        onSessionSelect={(session) => onSessionSelect(panel.id, session)}
        onNewSession={() => onNewSession(panel.id)}
      />

      <div className="flex-1 min-h-0 overflow-hidden">
        <ErrorBoundary showDetails={true}>
          <ChatInterface
            selectedProject={panel.project}
            selectedSession={panel.session}
            ws={ws}
            sendMessage={sendMessage}
            messages={messages}
            onFileOpen={onFileOpen}
            onSessionActive={onSessionActive}
            onSessionInactive={onSessionInactive}
            onSessionProcessing={onSessionProcessing}
            onSessionNotProcessing={onSessionNotProcessing}
            processingSessions={processingSessions}
            onReplaceTemporarySession={onReplaceTemporarySession}
            onNavigateToSession={onNavigateToSession}
            onShowSettings={onShowSettings}
            autoExpandTools={autoExpandTools}
            showRawParameters={showRawParameters}
            showThinking={showThinking}
            autoScrollToBottom={autoScrollToBottom}
            sendByCtrlEnter={sendByCtrlEnter}
            externalMessageUpdate={externalMessageUpdate}
            // Panel-specific: identify which panel this ChatInterface belongs to
            panelId={panel.id}
            // Focus state: only focused panel should handle ESC to stop
            isFocused={isFocused}
          />
        </ErrorBoundary>
      </div>
    </div>
  );
}

/**
 * SplitSessionView - Main container for multi-panel view
 */
function SplitSessionView({
  projects, // All available projects
  selectedProject,
  selectedSession, // Primary session (used for first panel by default)
  ws,
  sendMessage,
  messages,
  onFileOpen,
  onInputFocusChange,
  onSessionActive,
  onSessionInactive,
  onSessionProcessing,
  onSessionNotProcessing,
  processingSessions,
  onReplaceTemporarySession,
  onNavigateToSession,
  onShowSettings,
  autoExpandTools,
  showRawParameters,
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  externalMessageUpdate,
  onShowAllTasks,
  // Split view specific props
  isSplitEnabled = false,
  onSplitChange,
  // External selection update props (from sidebar)
  externalProjectSelect,   // Project selected from sidebar
  externalSessionSelect,   // Session selected from sidebar
  onExternalSelectHandled  // Callback to clear the external selection after handling
}) {
  const { t } = useTranslation();
  const containerRef = useRef(null);

  // Storage key for split view state
  const SPLIT_VIEW_STORAGE_KEY = 'split-view-state';

  // Load saved state from localStorage
  const loadSavedState = () => {
    try {
      const saved = localStorage.getItem(SPLIT_VIEW_STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.warn('Failed to load split view state:', e);
    }
    return null;
  };

  // Save state to localStorage
  const saveState = (rows, cols, panelData) => {
    try {
      // Only save project name and session id (not full objects)
      const serializedPanels = panelData.map(row =>
        row.map(p => ({
          id: p.id,
          projectName: p.project?.name || null,
          sessionId: p.session?.id || null
        }))
      );
      localStorage.setItem(SPLIT_VIEW_STORAGE_KEY, JSON.stringify({
        gridRows: rows,
        gridColumns: cols,
        panels: serializedPanels,
        focusedPanelId
      }));
    } catch (e) {
      console.warn('Failed to save split view state:', e);
    }
  };

  // Initialize state from localStorage or defaults
  const savedState = loadSavedState();

  // Grid dimensions
  const [gridRows, setGridRows] = useState(() => savedState?.gridRows || 1);
  const [gridColumns, setGridColumns] = useState(() => savedState?.gridColumns || 1);

  // Panel state: 2D array [row][col] of { id, project, session }
  const [panels, setPanels] = useState(() => {
    if (savedState?.panels && projects.length > 0) {
      // Restore panels with full project/session objects
      return savedState.panels.map((row, r) =>
        row.map((p, c) => {
          const project = p.projectName ? projects.find(proj => proj.name === p.projectName) : null;
          const session = project && p.sessionId
            ? [...(project.sessions || []), ...(project.cursorSessions || []), ...(project.codexSessions || [])]
                .find(s => s.id === p.sessionId)
            : null;
          return {
            id: p.id || `panel-${r}-${c}`,
            project: project || null,
            session: session || null
          };
        })
      );
    }
    return [[{ id: 'panel-0-0', project: selectedProject, session: selectedSession }]];
  });

  // Focused panel tracking: which panel should receive sidebar selections
  const [focusedPanelId, setFocusedPanelId] = useState(() => savedState?.focusedPanelId || 'panel-0-0');

  // Track previous isSplitEnabled to detect when split view is just enabled
  const prevSplitEnabledRef = useRef(isSplitEnabled);

  // Restore panels when projects are loaded (for initial page load)
  const hasRestoredRef = useRef(false);
  useEffect(() => {
    if (hasRestoredRef.current || projects.length === 0) return;

    const saved = loadSavedState();
    if (saved?.panels) {
      hasRestoredRef.current = true;
      setPanels(saved.panels.map((row, r) =>
        row.map((p, c) => {
          const project = p.projectName ? projects.find(proj => proj.name === p.projectName) : null;
          const session = project && p.sessionId
            ? [...(project.sessions || []), ...(project.cursorSessions || []), ...(project.codexSessions || [])]
                .find(s => s.id === p.sessionId)
            : null;
          return {
            id: p.id || `panel-${r}-${c}`,
            project: project || null,
            session: session || null
          };
        })
      ));
    }
  }, [projects]);

  // Save state when grid or panels change
  useEffect(() => {
    if (isSplitEnabled) {
      saveState(gridRows, gridColumns, panels);
    }
  }, [gridRows, gridColumns, panels, focusedPanelId, isSplitEnabled]);

  // When split view is just enabled, restore saved state or use current selection
  useEffect(() => {
    const wasDisabled = !prevSplitEnabledRef.current;
    const isNowEnabled = isSplitEnabled;
    prevSplitEnabledRef.current = isSplitEnabled;

    if (wasDisabled && isNowEnabled) {
      const saved = loadSavedState();
      if (saved && saved.gridRows && saved.gridColumns && saved.panels) {
        // Restore saved grid dimensions
        setGridRows(saved.gridRows);
        setGridColumns(saved.gridColumns);
        if (saved.focusedPanelId) {
          setFocusedPanelId(saved.focusedPanelId);
        }
        // Restore panels with project/session objects
        if (projects.length > 0) {
          setPanels(saved.panels.map((row, r) =>
            row.map((p, c) => {
              const project = p.projectName ? projects.find(proj => proj.name === p.projectName) : null;
              const session = project && p.sessionId
                ? [...(project.sessions || []), ...(project.cursorSessions || []), ...(project.codexSessions || [])]
                    .find(s => s.id === p.sessionId)
                : null;
              return {
                id: p.id || `panel-${r}-${c}`,
                project: project || null,
                session: session || null
              };
            })
          ));
        }
      } else {
        // No saved state - use current selection
        setGridRows(1);
        setGridColumns(1);
        setPanels([[{ id: 'panel-0-0', project: selectedProject, session: selectedSession }]]);
      }
    }
  }, [isSplitEnabled, selectedProject, selectedSession, projects]);

  // Handle external project/session selections from sidebar
  // When split mode is enabled and user clicks in sidebar, apply to focused panel
  useEffect(() => {
    if (!isSplitEnabled) return;

    if (externalProjectSelect) {
      // Apply project selection to the focused panel
      setPanels(prev => prev.map(row =>
        row.map(p => {
          if (p.id !== focusedPanelId) return p;
          // If selecting the same project, preserve the session
          if (p.project?.name === externalProjectSelect?.name) {
            return { ...p, project: externalProjectSelect };
          }
          // Different project selected, clear the session
          return { ...p, project: externalProjectSelect, session: null };
        })
      ));
      // Defer clearing to avoid state update during render
      setTimeout(() => onExternalSelectHandled?.(), 0);
    }
  }, [externalProjectSelect, focusedPanelId, isSplitEnabled, onExternalSelectHandled]);

  useEffect(() => {
    if (!isSplitEnabled) return;

    if (externalSessionSelect) {
      // Apply session selection to the focused panel
      // Also update the project based on the session's __projectName
      const sessionProjectName = externalSessionSelect.__projectName;
      const sessionProject = sessionProjectName
        ? projects.find(p => p.name === sessionProjectName)
        : null;

      setPanels(prev => prev.map(row =>
        row.map(p => p.id === focusedPanelId
          ? { ...p, session: externalSessionSelect, project: sessionProject || p.project }
          : p)
      ));
      // Defer clearing to avoid state update during render
      setTimeout(() => onExternalSelectHandled?.(), 0);
    }
  }, [externalSessionSelect, focusedPanelId, isSplitEnabled, onExternalSelectHandled, projects]);

  // Sync grid dimensions with panels array
  useEffect(() => {
    setPanels(prev => {
      const newPanels = [];
      for (let r = 0; r < gridRows; r++) {
        const row = [];
        for (let c = 0; c < gridColumns; c++) {
          // Reuse existing panel if available, otherwise create new
          if (prev[r] && prev[r][c]) {
            row.push(prev[r][c]);
          } else {
            row.push({ id: `panel-${r}-${c}-${Date.now()}`, project: null, session: null });
          }
        }
        newPanels.push(row);
      }
      return newPanels;
    });
  }, [gridRows, gridColumns]);

  // Note: We intentionally do NOT sync first panel with selectedProject/selectedSession
  // when in single cell mode. Once split view is enabled (isSplitEnabled=true), panels
  // manage their own project/session state independently, even if there's only 1 panel.
  // This prevents the user's panel selection from being overwritten by sidebar state changes.

  // Handle panel focus
  const handlePanelFocus = useCallback((panelId) => {
    setFocusedPanelId(panelId);
  }, []);

  // Handle panel project selection
  const handleProjectSelect = useCallback((panelId, project) => {
    setPanels(prev => prev.map(row =>
      row.map(p => {
        if (p.id !== panelId) return p;
        // If selecting the same project, preserve the session
        if (p.project?.name === project?.name) {
          return { ...p, project };
        }
        // Different project selected, clear the session
        return { ...p, project, session: null };
      })
    ));
  }, []);

  // Handle panel session selection
  const handleSessionSelect = useCallback((panelId, session) => {
    setPanels(prev => prev.map(row =>
      row.map(p => p.id === panelId ? { ...p, session } : p)
    ));
  }, []);

  // Handle new session for a panel
  const handleNewSession = useCallback((panelId) => {
    setPanels(prev => prev.map(row =>
      row.map(p => p.id === panelId ? { ...p, session: null } : p)
    ));
  }, []);

  // Add a column
  const handleAddColumn = useCallback(() => {
    if (gridColumns >= 4) return;
    setGridColumns(prev => prev + 1);
    onSplitChange?.(true);
  }, [gridColumns, onSplitChange]);

  // Remove a column
  const handleRemoveColumn = useCallback(() => {
    if (gridColumns <= 1) return;
    setGridColumns(prev => prev - 1);
    if (gridColumns === 2 && gridRows === 1) {
      onSplitChange?.(false);
    }
  }, [gridColumns, gridRows, onSplitChange]);

  // Add a row
  const handleAddRow = useCallback(() => {
    if (gridRows >= 4) return;
    setGridRows(prev => prev + 1);
    onSplitChange?.(true);
  }, [gridRows, onSplitChange]);

  // Remove a row
  const handleRemoveRow = useCallback(() => {
    if (gridRows <= 1) return;
    setGridRows(prev => prev - 1);
    if (gridRows === 2 && gridColumns === 1) {
      onSplitChange?.(false);
    }
  }, [gridRows, gridColumns, onSplitChange]);

  // Remove a specific panel (converts to smaller grid if possible)
  const handleRemovePanel = useCallback((panelId) => {
    // For simplicity, just clear the panel content instead of removing
    setPanels(prev => prev.map(row =>
      row.map(p => p.id === panelId ? { ...p, project: null, session: null } : p)
    ));
  }, []);

  // Total panel count
  const totalPanels = gridRows * gridColumns;

  // If split is not enabled, render normal ChatInterface
  if (!isSplitEnabled) {
    return (
      <div className="h-full flex flex-col">
        <div className="flex-1 min-h-0">
          <ErrorBoundary showDetails={true}>
            <ChatInterface
              selectedProject={selectedProject}
              selectedSession={selectedSession}
              ws={ws}
              sendMessage={sendMessage}
              messages={messages}
              onFileOpen={onFileOpen}
              onInputFocusChange={onInputFocusChange}
              onSessionActive={onSessionActive}
              onSessionInactive={onSessionInactive}
              onSessionProcessing={onSessionProcessing}
              onSessionNotProcessing={onSessionNotProcessing}
              processingSessions={processingSessions}
              onReplaceTemporarySession={onReplaceTemporarySession}
              onNavigateToSession={onNavigateToSession}
              onShowSettings={onShowSettings}
              autoExpandTools={autoExpandTools}
              showRawParameters={showRawParameters}
              showThinking={showThinking}
              autoScrollToBottom={autoScrollToBottom}
              sendByCtrlEnter={sendByCtrlEnter}
              externalMessageUpdate={externalMessageUpdate}
              onShowAllTasks={onShowAllTasks}
            />
          </ErrorBoundary>
        </div>
      </div>
    );
  }

  // Multi-panel view with CSS Grid and row/column controls
  return (
    <div className="h-full flex flex-col">
      {/* Top Toolbar - Column controls */}
      <div className="flex items-center justify-between px-2 py-0.5 bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {gridRows}×{gridColumns}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-xs text-gray-400 dark:text-gray-500 min-w-[2.5rem] text-center">
            {gridColumns} {gridColumns === 1 ? 'col' : 'cols'}
          </span>
          {/* Remove column button - always visible */}
          <button
            onClick={handleRemoveColumn}
            disabled={gridColumns <= 1}
            className={`flex items-center justify-center w-5 h-5 text-xs rounded transition-colors ${
              gridColumns <= 1
                ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
            title={t('splitView.removeColumn', 'Remove column')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
            </svg>
          </button>
          {/* Add column button - always visible */}
          <button
            onClick={handleAddColumn}
            disabled={gridColumns >= 4}
            className={`flex items-center justify-center w-5 h-5 text-xs rounded transition-colors ${
              gridColumns >= 4
                ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                : 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20'
            }`}
            title={t('splitView.addColumn', 'Add column')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
          </button>
          {/* Separator */}
          <div className="w-px h-4 bg-gray-300 dark:bg-gray-600 mx-1" />
          {/* Exit split mode button */}
          <button
            onClick={() => onSplitChange?.(false)}
            className="flex items-center justify-center w-5 h-5 text-xs rounded transition-colors text-gray-500 dark:text-gray-400 hover:bg-red-100 dark:hover:bg-red-900/30 hover:text-red-600 dark:hover:text-red-400"
            title={t('splitView.disable', 'Exit split view')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Main content area with right sidebar for row controls */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Panels Container - CSS Grid */}
        <div
          ref={containerRef}
          className="flex-1 min-h-0 overflow-hidden"
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${gridColumns}, 1fr)`,
            gridTemplateRows: `repeat(${gridRows}, 1fr)`,
            gap: '1px',
            backgroundColor: 'rgb(229 231 235)', // gray-200 for gap color
          }}
        >
          {panels.flat().map((panel, index) => (
            <div
              key={panel.id}
              onClick={() => handlePanelFocus(panel.id)}
              className={`bg-white dark:bg-gray-900 min-h-0 overflow-hidden transition-all duration-150 border-2 ${
                focusedPanelId === panel.id
                  ? 'border-blue-500 dark:border-blue-400'
                  : 'border-transparent'
              }`}
            >
              <SessionPanel
                panel={panel}
                panelIndex={index}
                projects={projects}
                ws={ws}
                sendMessage={sendMessage}
                messages={messages}
                onProjectSelect={handleProjectSelect}
                onSessionSelect={handleSessionSelect}
                onNewSession={handleNewSession}
                onSessionActive={onSessionActive}
                onSessionInactive={onSessionInactive}
                onSessionProcessing={onSessionProcessing}
                onSessionNotProcessing={onSessionNotProcessing}
                processingSessions={processingSessions}
                onReplaceTemporarySession={onReplaceTemporarySession}
                onNavigateToSession={onNavigateToSession}
                onFileOpen={onFileOpen}
                onShowSettings={onShowSettings}
                autoExpandTools={autoExpandTools}
                showRawParameters={showRawParameters}
                showThinking={showThinking}
                autoScrollToBottom={autoScrollToBottom}
                sendByCtrlEnter={sendByCtrlEnter}
                externalMessageUpdate={externalMessageUpdate}
                isFocused={focusedPanelId === panel.id}
              />
            </div>
          ))}
        </div>

        {/* Right Sidebar - Row controls (top-aligned) */}
        <div className="flex flex-col items-center gap-1 px-0.5 py-1 bg-gray-50 dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700">
          {/* Add row button - always visible */}
          <button
            onClick={handleAddRow}
            disabled={gridRows >= 4}
            className={`flex items-center justify-center w-5 h-5 text-xs rounded transition-colors ${
              gridRows >= 4
                ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                : 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20'
            }`}
            title={t('splitView.addRow', 'Add row')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
          </button>
          {/* Remove row button - always visible */}
          <button
            onClick={handleRemoveRow}
            disabled={gridRows <= 1}
            className={`flex items-center justify-center w-5 h-5 text-xs rounded transition-colors ${
              gridRows <= 1
                ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
            title={t('splitView.removeRow', 'Remove row')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
            </svg>
          </button>
          <span className="text-xs text-gray-400 dark:text-gray-500 writing-mode-vertical mt-1">
            {gridRows} {gridRows === 1 ? 'row' : 'rows'}
          </span>
        </div>
      </div>
    </div>
  );
}

export default memo(SplitSessionView);
