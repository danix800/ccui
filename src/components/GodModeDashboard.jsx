/*
 * GodModeDashboard.jsx - God Mode Dashboard Component
 *
 * Centralized Multi-Session Monitoring and Control Interface
 * ==========================================================
 *
 * Features:
 * - Real-time session status overview
 * - Task queue management
 * - Performance metrics visualization
 * - Notification center
 * - Automation rule configuration
 */

import React, { useState, useEffect } from 'react';
import {
  Activity, AlertCircle, CheckCircle, Clock, Cpu,
  Zap, Send, PauseCircle, PlayCircle, RefreshCw,
  Bell, Settings, Grid, List, BarChart2, Terminal,
  Plus, Trash2, Edit, Eye, EyeOff, Filter, HelpCircle
} from 'lucide-react';
import { useGodMode } from '../contexts/GodModeContext';
import { useTranslation } from 'react-i18next';
import useGodModeKeyboardShortcuts, { GodModeShortcutsHelp } from '../hooks/useGodModeKeyboardShortcuts';

function GodModeDashboard({ onClose }) {
  const { t } = useTranslation();
  const {
    isGodModeActive,
    monitoredSessions,
    taskQueue,
    sessionMetrics,
    notifications,
    automationRules,
    activateGodMode,
    deactivateGodMode,
    refreshAllSessions,
    addTask,
    clearNotifications,
    addAutomationRule,
    SessionState,
    TaskPriority
  } = useGodMode();

  const [viewMode, setViewMode] = useState('grid'); // grid | list | metrics
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [selectedSession, setSelectedSession] = useState(null);
  const [filter, setFilter] = useState('all'); // all | active | idle | error
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);

  // New task form state
  const [newTask, setNewTask] = useState({
    name: '',
    content: '',
    priority: TaskPriority.NORMAL,
    preferredProject: ''
  });

  // New rule form state
  const [newRule, setNewRule] = useState({
    name: '',
    trigger: 'session_idle',
    action: 'notify',
    idleTime: 30000,
    message: '',
    task: null
  });

  // Filter sessions based on state
  const filteredSessions = Array.from(monitoredSessions.entries()).filter(([_, session]) => {
    if (filter === 'all') return true;
    if (filter === 'active') return session.state === SessionState.THINKING || session.state === SessionState.PROCESSING;
    if (filter === 'idle') return session.state === SessionState.IDLE;
    if (filter === 'error') return session.state === SessionState.ERROR;
    return true;
  });

  // Calculate statistics
  const stats = {
    total: monitoredSessions.size,
    active: Array.from(monitoredSessions.values()).filter(s =>
      s.state === SessionState.THINKING || s.state === SessionState.PROCESSING
    ).length,
    idle: Array.from(monitoredSessions.values()).filter(s => s.state === SessionState.IDLE).length,
    errors: Array.from(monitoredSessions.values()).filter(s => s.state === SessionState.ERROR).length,
    tasksInQueue: taskQueue.length
  };

  // Get session state color
  const getStateColor = (state) => {
    switch (state) {
      case SessionState.THINKING:
      case SessionState.PROCESSING:
        return 'text-blue-500';
      case SessionState.IDLE:
        return 'text-gray-500';
      case SessionState.ERROR:
        return 'text-red-500';
      case SessionState.COMPLETED:
        return 'text-green-500';
      case SessionState.WAITING_INPUT:
        return 'text-yellow-500';
      default:
        return 'text-gray-400';
    }
  };

  // Get session state icon
  const getStateIcon = (state) => {
    switch (state) {
      case SessionState.THINKING:
      case SessionState.PROCESSING:
        return <Cpu className="w-4 h-4 animate-pulse" />;
      case SessionState.IDLE:
        return <PauseCircle className="w-4 h-4" />;
      case SessionState.ERROR:
        return <AlertCircle className="w-4 h-4" />;
      case SessionState.COMPLETED:
        return <CheckCircle className="w-4 h-4" />;
      case SessionState.WAITING_INPUT:
        return <Clock className="w-4 h-4" />;
      default:
        return <Activity className="w-4 h-4" />;
    }
  };

  // Format time ago
  const formatTimeAgo = (timestamp) => {
    const seconds = Math.floor((Date.now() - timestamp) / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  };

  // Handle task submission
  const handleTaskSubmit = (e) => {
    e.preventDefault();
    if (newTask.name && newTask.content) {
      addTask(newTask);
      setNewTask({
        name: '',
        content: '',
        priority: TaskPriority.NORMAL,
        preferredProject: ''
      });
      setShowTaskModal(false);
    }
  };

  // Initialize keyboard shortcuts
  const { shortcuts, updateSessions } = useGodModeKeyboardShortcuts({
    isGodModeOpen: true,
    onToggleGodMode: () => {
      if (isGodModeActive) {
        deactivateGodMode();
      } else {
        activateGodMode();
      }
    },
    onSwitchView: setViewMode,
    onAddTask: () => setShowTaskModal(true),
    onAddRule: () => setShowRuleModal(true),
    onFilter: setFilter,
    onRefresh: refreshAllSessions,
    onSelectSession: setSelectedSession,
    onCloseModal: () => {
      if (showTaskModal) setShowTaskModal(false);
      if (showRuleModal) setShowRuleModal(false);
      if (showShortcutsHelp) setShowShortcutsHelp(false);
      if (!showTaskModal && !showRuleModal && !showShortcutsHelp) onClose();
    },
    quickTasks: [
      { name: 'Quick Test', content: 'Run all tests', priority: TaskPriority.NORMAL },
      { name: 'Quick Build', content: 'Build the project', priority: TaskPriority.HIGH },
      { name: 'Quick Deploy', content: 'Deploy to staging', priority: TaskPriority.CRITICAL }
    ]
  });

  // Update sessions for keyboard navigation
  useEffect(() => {
    updateSessions(Array.from(monitoredSessions.values()));
  }, [monitoredSessions, updateSessions]);

  // Handle rule submission
  const handleRuleSubmit = (e) => {
    e.preventDefault();
    if (newRule.name) {
      addAutomationRule(newRule);
      setNewRule({
        name: '',
        trigger: 'session_idle',
        action: 'notify',
        idleTime: 30000,
        message: '',
        task: null
      });
      setShowRuleModal(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative w-full max-w-7xl h-[90vh] mx-4 bg-white dark:bg-gray-900 rounded-xl shadow-2xl flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Zap className="w-6 h-6 text-yellow-500" />
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white">God Mode</h1>
            </div>
            <div className="flex items-center gap-2">
              {isGodModeActive ? (
                <button
                  onClick={deactivateGodMode}
                  className="flex items-center gap-2 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
                >
                  <PauseCircle className="w-4 h-4" />
                  Deactivate
                </button>
              ) : (
                <button
                  onClick={activateGodMode}
                  className="flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors"
                >
                  <PlayCircle className="w-4 h-4" />
                  Activate
                </button>
              )}
              <button
                onClick={refreshAllSessions}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                title="Refresh (R)"
              >
                <RefreshCw className="w-5 h-5" />
              </button>
              <button
                onClick={() => setShowShortcutsHelp(true)}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                title="Keyboard Shortcuts (?)"
              >
                <HelpCircle className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Stats Bar */}
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
              <span className="text-sm text-gray-600 dark:text-gray-400">Active: {stats.active}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-gray-500 rounded-full" />
              <span className="text-sm text-gray-600 dark:text-gray-400">Idle: {stats.idle}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-red-500 rounded-full" />
              <span className="text-sm text-gray-600 dark:text-gray-400">Errors: {stats.errors}</span>
            </div>
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-purple-500" />
              <span className="text-sm text-gray-600 dark:text-gray-400">Queue: {stats.tasksInQueue}</span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2">
            {/* View Mode Toggles */}
            <button
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded ${viewMode === 'grid' ? 'bg-blue-100 dark:bg-blue-900 text-blue-600' : 'text-gray-500'}`}
            >
              <Grid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`p-2 rounded ${viewMode === 'list' ? 'bg-blue-100 dark:bg-blue-900 text-blue-600' : 'text-gray-500'}`}
            >
              <List className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('metrics')}
              className={`p-2 rounded ${viewMode === 'metrics' ? 'bg-blue-100 dark:bg-blue-900 text-blue-600' : 'text-gray-500'}`}
            >
              <BarChart2 className="w-4 h-4" />
            </button>

            <div className="w-px h-6 bg-gray-300 dark:bg-gray-600 mx-2" />

            {/* Filter Buttons */}
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1 rounded text-sm ${filter === 'all' ? 'bg-gray-200 dark:bg-gray-700' : ''}`}
            >
              All ({stats.total})
            </button>
            <button
              onClick={() => setFilter('active')}
              className={`px-3 py-1 rounded text-sm ${filter === 'active' ? 'bg-blue-100 dark:bg-blue-900' : ''}`}
            >
              Active ({stats.active})
            </button>
            <button
              onClick={() => setFilter('idle')}
              className={`px-3 py-1 rounded text-sm ${filter === 'idle' ? 'bg-gray-100 dark:bg-gray-800' : ''}`}
            >
              Idle ({stats.idle})
            </button>
            <button
              onClick={() => setFilter('error')}
              className={`px-3 py-1 rounded text-sm ${filter === 'error' ? 'bg-red-100 dark:bg-red-900' : ''}`}
            >
              Errors ({stats.errors})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTaskModal(true)}
              className="flex items-center gap-2 px-3 py-1.5 bg-blue-500 text-white rounded-lg hover:bg-blue-600 text-sm"
            >
              <Plus className="w-4 h-4" />
              Add Task
            </button>
            <button
              onClick={() => setShowRuleModal(true)}
              className="flex items-center gap-2 px-3 py-1.5 bg-purple-500 text-white rounded-lg hover:bg-purple-600 text-sm"
            >
              <Settings className="w-4 h-4" />
              Add Rule
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 flex overflow-hidden">
          {/* Sessions Panel */}
          <div className="flex-1 overflow-y-auto p-4">
            {viewMode === 'grid' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredSessions.map(([sessionId, session]) => (
                  <div
                    key={sessionId}
                    className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 hover:shadow-lg transition-shadow cursor-pointer"
                    onClick={() => setSelectedSession(session)}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className={getStateColor(session.state)}>
                          {getStateIcon(session.state)}
                        </div>
                        <span className="font-medium text-sm">{session.state}</span>
                      </div>
                      <span className="text-xs text-gray-500">
                        {formatTimeAgo(session.lastUpdate || session.lastActivity)}
                      </span>
                    </div>
                    <div className="text-sm text-gray-600 dark:text-gray-400 truncate">
                      {session.projectPath}
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-500 mt-1">
                      ID: {sessionId.slice(0, 8)}...
                    </div>

                    {/* Metrics */}
                    {sessionMetrics.has(sessionId) && (
                      <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="text-gray-500">Tasks</span>
                          <div className="font-medium">{sessionMetrics.get(sessionId).totalTasks}</div>
                        </div>
                        <div>
                          <span className="text-gray-500">Complete</span>
                          <div className="font-medium text-green-500">{sessionMetrics.get(sessionId).completedTasks}</div>
                        </div>
                        <div>
                          <span className="text-gray-500">Errors</span>
                          <div className="font-medium text-red-500">{sessionMetrics.get(sessionId).errorCount}</div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {viewMode === 'list' && (
              <div className="space-y-2">
                {filteredSessions.map(([sessionId, session]) => (
                  <div
                    key={sessionId}
                    className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 hover:shadow-md transition-shadow"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className={`flex items-center gap-2 ${getStateColor(session.state)}`}>
                          {getStateIcon(session.state)}
                          <span className="font-medium">{session.state}</span>
                        </div>
                        <span className="text-sm text-gray-600 dark:text-gray-400">{session.projectPath}</span>
                        <span className="text-xs text-gray-500">ID: {sessionId}</span>
                      </div>
                      <div className="flex items-center gap-4">
                        {sessionMetrics.has(sessionId) && (
                          <>
                            <span className="text-xs">
                              Tasks: {sessionMetrics.get(sessionId).completedTasks}/{sessionMetrics.get(sessionId).totalTasks}
                            </span>
                            {sessionMetrics.get(sessionId).errorCount > 0 && (
                              <span className="text-xs text-red-500">
                                Errors: {sessionMetrics.get(sessionId).errorCount}
                              </span>
                            )}
                          </>
                        )}
                        <span className="text-xs text-gray-500">
                          {formatTimeAgo(session.lastUpdate || session.lastActivity)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {viewMode === 'metrics' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Overall Metrics */}
                <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                  <h3 className="text-lg font-semibold mb-4">Overall Performance</h3>
                  <div className="space-y-4">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-sm text-gray-600">Session Utilization</span>
                        <span className="text-sm font-medium">{Math.round((stats.active / Math.max(stats.total, 1)) * 100)}%</span>
                      </div>
                      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                        <div
                          className="bg-blue-500 h-2 rounded-full transition-all"
                          style={{ width: `${(stats.active / Math.max(stats.total, 1)) * 100}%` }}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4 mt-4">
                      <div className="text-center p-3 bg-gray-50 dark:bg-gray-700 rounded">
                        <div className="text-2xl font-bold text-blue-500">{stats.total}</div>
                        <div className="text-xs text-gray-500">Total Sessions</div>
                      </div>
                      <div className="text-center p-3 bg-gray-50 dark:bg-gray-700 rounded">
                        <div className="text-2xl font-bold text-green-500">{taskQueue.length}</div>
                        <div className="text-xs text-gray-500">Queued Tasks</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Task Distribution */}
                <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                  <h3 className="text-lg font-semibold mb-4">Task Distribution</h3>
                  <div className="space-y-3">
                    {Array.from(sessionMetrics.entries()).slice(0, 5).map(([sessionId, metrics]) => (
                      <div key={sessionId} className="flex items-center justify-between">
                        <span className="text-sm text-gray-600 truncate max-w-[150px]">
                          {monitoredSessions.get(sessionId)?.projectPath || sessionId.slice(0, 8)}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">{metrics.completedTasks}</span>
                          <div className="w-20 bg-gray-200 dark:bg-gray-700 rounded-full h-1.5">
                            <div
                              className="bg-green-500 h-1.5 rounded-full"
                              style={{ width: `${Math.min((metrics.completedTasks / Math.max(metrics.totalTasks, 1)) * 100, 100)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Side Panel - Notifications & Queue */}
          <div className="w-96 border-l border-gray-200 dark:border-gray-700 flex flex-col">
            {/* Task Queue */}
            <div className="flex-1 border-b border-gray-200 dark:border-gray-700 p-4 overflow-y-auto">
              <h3 className="font-semibold text-sm mb-3 flex items-center justify-between">
                Task Queue
                <span className="text-xs bg-purple-100 dark:bg-purple-900 text-purple-600 dark:text-purple-300 px-2 py-1 rounded">
                  {taskQueue.length}
                </span>
              </h3>
              <div className="space-y-2">
                {taskQueue.length === 0 ? (
                  <div className="text-sm text-gray-500 text-center py-4">No tasks in queue</div>
                ) : (
                  taskQueue.map(task => (
                    <div key={task.id} className="bg-gray-50 dark:bg-gray-800 rounded p-3">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium text-sm">{task.name}</span>
                        <span className={`text-xs px-2 py-0.5 rounded ${
                          task.priority === TaskPriority.CRITICAL ? 'bg-red-100 text-red-600' :
                          task.priority === TaskPriority.HIGH ? 'bg-orange-100 text-orange-600' :
                          task.priority === TaskPriority.NORMAL ? 'bg-blue-100 text-blue-600' :
                          'bg-gray-100 text-gray-600'
                        }`}>
                          P{task.priority}
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 truncate">{task.content}</div>
                      {task.preferredProject && (
                        <div className="text-xs text-gray-400 mt-1">Target: {task.preferredProject}</div>
                      )}
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-xs text-gray-400">{formatTimeAgo(task.createdAt)}</span>
                        <span className={`text-xs ${
                          task.status === 'executing' ? 'text-blue-500' :
                          task.status === 'pending' ? 'text-gray-500' :
                          'text-green-500'
                        }`}>
                          {task.status}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Notifications */}
            <div className="flex-1 p-4 overflow-y-auto">
              <h3 className="font-semibold text-sm mb-3 flex items-center justify-between">
                Notifications
                <button
                  onClick={clearNotifications}
                  className="text-xs text-gray-500 hover:text-gray-700"
                >
                  Clear
                </button>
              </h3>
              <div className="space-y-2">
                {notifications.length === 0 ? (
                  <div className="text-sm text-gray-500 text-center py-4">No notifications</div>
                ) : (
                  notifications.slice(-10).reverse().map((notification, idx) => (
                    <div key={idx} className={`rounded p-2 text-xs ${
                      notification.type === 'error' ? 'bg-red-50 dark:bg-red-900/20 text-red-600' :
                      notification.type === 'warning' ? 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-600' :
                      notification.type === 'success' ? 'bg-green-50 dark:bg-green-900/20 text-green-600' :
                      'bg-blue-50 dark:bg-blue-900/20 text-blue-600'
                    }`}>
                      <div className="flex items-start gap-2">
                        <Bell className="w-3 h-3 mt-0.5 flex-shrink-0" />
                        <div className="flex-1">
                          <div>{notification.message}</div>
                          {notification.project && (
                            <div className="text-xs opacity-75 mt-1">Project: {notification.project}</div>
                          )}
                          <div className="text-xs opacity-50 mt-1">{formatTimeAgo(notification.timestamp)}</div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Task Modal */}
        {showTaskModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
            <div className="bg-white dark:bg-gray-800 rounded-lg p-6 w-full max-w-md">
              <h2 className="text-lg font-semibold mb-4">Add New Task</h2>
              <form onSubmit={handleTaskSubmit}>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Task Name</label>
                    <input
                      type="text"
                      value={newTask.name}
                      onChange={(e) => setNewTask({ ...newTask, name: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Task Content</label>
                    <textarea
                      value={newTask.content}
                      onChange={(e) => setNewTask({ ...newTask, content: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 h-24"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Priority</label>
                    <select
                      value={newTask.priority}
                      onChange={(e) => setNewTask({ ...newTask, priority: parseInt(e.target.value) })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700"
                    >
                      <option value={TaskPriority.LOW}>Low</option>
                      <option value={TaskPriority.NORMAL}>Normal</option>
                      <option value={TaskPriority.HIGH}>High</option>
                      <option value={TaskPriority.CRITICAL}>Critical</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Preferred Project (Optional)</label>
                    <input
                      type="text"
                      value={newTask.preferredProject}
                      onChange={(e) => setNewTask({ ...newTask, preferredProject: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700"
                      placeholder="Leave empty for any available session"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 mt-6">
                  <button
                    type="button"
                    onClick={() => setShowTaskModal(false)}
                    className="px-4 py-2 text-gray-600 hover:text-gray-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600"
                  >
                    Add Task
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Rule Modal */}
        {showRuleModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
            <div className="bg-white dark:bg-gray-800 rounded-lg p-6 w-full max-w-md">
              <h2 className="text-lg font-semibold mb-4">Add Automation Rule</h2>
              <form onSubmit={handleRuleSubmit}>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Rule Name</label>
                    <input
                      type="text"
                      value={newRule.name}
                      onChange={(e) => setNewRule({ ...newRule, name: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Trigger</label>
                    <select
                      value={newRule.trigger}
                      onChange={(e) => setNewRule({ ...newRule, trigger: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700"
                    >
                      <option value="session_idle">Session Idle</option>
                      <option value="error_detected">Error Detected</option>
                      <option value="all_complete">All Sessions Complete</option>
                    </select>
                  </div>
                  {newRule.trigger === 'session_idle' && (
                    <div>
                      <label className="block text-sm font-medium mb-1">Idle Time (seconds)</label>
                      <input
                        type="number"
                        value={newRule.idleTime / 1000}
                        onChange={(e) => setNewRule({ ...newRule, idleTime: parseInt(e.target.value) * 1000 })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-sm font-medium mb-1">Action</label>
                    <select
                      value={newRule.action}
                      onChange={(e) => setNewRule({ ...newRule, action: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700"
                    >
                      <option value="notify">Send Notification</option>
                      <option value="dispatch_task">Dispatch Task</option>
                      <option value="alert">Send Alert</option>
                    </select>
                  </div>
                  {newRule.action === 'notify' && (
                    <div>
                      <label className="block text-sm font-medium mb-1">Notification Message</label>
                      <input
                        type="text"
                        value={newRule.message}
                        onChange={(e) => setNewRule({ ...newRule, message: e.target.value })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700"
                      />
                    </div>
                  )}
                </div>
                <div className="flex justify-end gap-2 mt-6">
                  <button
                    type="button"
                    onClick={() => setShowRuleModal(false)}
                    className="px-4 py-2 text-gray-600 hover:text-gray-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-purple-500 text-white rounded-lg hover:bg-purple-600"
                  >
                    Add Rule
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Keyboard Shortcuts Help */}
        <GodModeShortcutsHelp
          isOpen={showShortcutsHelp}
          onClose={() => setShowShortcutsHelp(false)}
        />
      </div>
    </div>
  );
}

export default GodModeDashboard;