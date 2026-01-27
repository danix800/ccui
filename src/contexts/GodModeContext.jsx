/*
 * GodModeContext.jsx - God Mode / Task Orchestrator Context
 *
 * Multi-Session Management and Task Orchestration System
 * ========================================================
 *
 * Purpose: Provides centralized control and monitoring for multiple Claude Code sessions,
 * enabling efficient parallel task execution and automated workflow management.
 *
 * Features:
 * - Real-time monitoring of all active sessions across projects
 * - Intelligent task distribution and load balancing
 * - Priority-based task queue management
 * - Cross-session notifications and alerts
 * - Session performance metrics and analytics
 * - Automated task routing based on session capabilities
 *
 * Architecture:
 * - Subscribes to WebSocket updates from all sessions
 * - Maintains global state of session activities
 * - Provides hooks for UI components to access orchestration features
 * - Integrates with notification system for real-time alerts
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useWebSocketContext } from './WebSocketContext';
import { api } from '../utils/api';

const GodModeContext = createContext();

// Session states enum
export const SessionState = {
  IDLE: 'idle',
  THINKING: 'thinking',
  PROCESSING: 'processing',
  WAITING_INPUT: 'waiting_input',
  ERROR: 'error',
  COMPLETED: 'completed'
};

// Task priority levels
export const TaskPriority = {
  CRITICAL: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1
};

export function GodModeProvider({ children }) {
  // Core state
  const [isGodModeActive, setIsGodModeActive] = useState(false);
  const [monitoredSessions, setMonitoredSessions] = useState(new Map()); // sessionId -> session info
  const [taskQueue, setTaskQueue] = useState([]); // Global task queue
  const [sessionMetrics, setSessionMetrics] = useState(new Map()); // sessionId -> metrics
  const [notifications, setNotifications] = useState([]);
  const [automationRules, setAutomationRules] = useState([]);

  // WebSocket integration
  const { ws, sendMessage, messages } = useWebSocketContext();

  // Refs for intervals and cleanup
  const pollingIntervalRef = useRef(null);
  const metricsIntervalRef = useRef(null);

  // Initialize God Mode
  const activateGodMode = useCallback(async () => {
    console.log('[GodMode] Activating God Mode...');
    setIsGodModeActive(true);

    // Start monitoring all active sessions
    await refreshAllSessions();

    // Start polling for updates
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
    }
    pollingIntervalRef.current = setInterval(refreshAllSessions, 2000);

    // Start metrics collection
    if (metricsIntervalRef.current) {
      clearInterval(metricsIntervalRef.current);
    }
    metricsIntervalRef.current = setInterval(collectMetrics, 5000);

    addNotification({
      type: 'success',
      message: 'God Mode activated - All sessions under centralized control',
      timestamp: Date.now()
    });
  }, []);

  // Deactivate God Mode
  const deactivateGodMode = useCallback(() => {
    console.log('[GodMode] Deactivating God Mode...');
    setIsGodModeActive(false);

    // Clear intervals
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }
    if (metricsIntervalRef.current) {
      clearInterval(metricsIntervalRef.current);
      metricsIntervalRef.current = null;
    }

    // Clear state
    setMonitoredSessions(new Map());
    setSessionMetrics(new Map());
    setTaskQueue([]);

    addNotification({
      type: 'info',
      message: 'God Mode deactivated',
      timestamp: Date.now()
    });
  }, []);

  // Refresh all sessions status
  const refreshAllSessions = useCallback(async () => {
    try {
      // Get all active sessions from the API
      const response = await api.activeSessions();
      if (response.ok) {
        const data = await response.json();

        // Update monitored sessions
        const sessionsMap = new Map();
        data.sessions.forEach(session => {
          if (session.sessionId) {
            sessionsMap.set(session.sessionId, {
              ...session,
              lastUpdate: Date.now(),
              state: determineSessionState(session.status)
            });
          }
        });

        setMonitoredSessions(sessionsMap);

        // Check for important state changes
        checkForAlerts(sessionsMap);
      }
    } catch (error) {
      console.error('[GodMode] Failed to refresh sessions:', error);
    }
  }, []);

  // Determine session state from status
  const determineSessionState = (status) => {
    switch (status) {
      case 'thinking':
      case 'processing':
        return SessionState.THINKING;
      case 'idle':
        return SessionState.IDLE;
      case 'waiting':
        return SessionState.WAITING_INPUT;
      case 'error':
        return SessionState.ERROR;
      case 'completed':
        return SessionState.COMPLETED;
      default:
        return SessionState.IDLE;
    }
  };

  // Check for alerts and important changes
  const checkForAlerts = useCallback((sessions) => {
    sessions.forEach((session, sessionId) => {
      const prevSession = monitoredSessions.get(sessionId);

      if (prevSession) {
        // Check for state transitions
        if (prevSession.state === SessionState.THINKING && session.state === SessionState.COMPLETED) {
          addNotification({
            type: 'success',
            sessionId,
            project: session.projectPath,
            message: `Session completed processing in ${session.projectPath}`,
            timestamp: Date.now()
          });
        }

        if (session.state === SessionState.ERROR && prevSession.state !== SessionState.ERROR) {
          addNotification({
            type: 'error',
            sessionId,
            project: session.projectPath,
            message: `Error detected in session for ${session.projectPath}`,
            timestamp: Date.now()
          });
        }

        // Check for long-running sessions
        const processingTime = Date.now() - session.lastActivity;
        if (session.state === SessionState.THINKING && processingTime > 60000) { // > 1 minute
          addNotification({
            type: 'warning',
            sessionId,
            project: session.projectPath,
            message: `Long-running task in ${session.projectPath} (${Math.round(processingTime / 1000)}s)`,
            timestamp: Date.now()
          });
        }
      }
    });
  }, [monitoredSessions]);

  // Collect performance metrics
  const collectMetrics = useCallback(() => {
    const metrics = new Map();

    monitoredSessions.forEach((session, sessionId) => {
      const existing = sessionMetrics.get(sessionId) || {
        totalTasks: 0,
        completedTasks: 0,
        errorCount: 0,
        avgProcessingTime: 0,
        lastActive: session.lastActivity
      };

      // Update metrics based on session state
      if (session.state === SessionState.COMPLETED) {
        existing.completedTasks++;
        existing.totalTasks++;
      }

      if (session.state === SessionState.ERROR) {
        existing.errorCount++;
      }

      existing.lastActive = session.lastActivity;
      metrics.set(sessionId, existing);
    });

    setSessionMetrics(metrics);
  }, [monitoredSessions, sessionMetrics]);

  // Add notification
  const addNotification = useCallback((notification) => {
    setNotifications(prev => {
      const updated = [...prev, notification];
      // Keep only last 100 notifications
      if (updated.length > 100) {
        return updated.slice(-100);
      }
      return updated;
    });
  }, []);

  // Clear notifications
  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  // Add task to queue
  const addTask = useCallback((task) => {
    const newTask = {
      id: `task-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      ...task,
      status: 'pending',
      createdAt: Date.now(),
      priority: task.priority || TaskPriority.NORMAL
    };

    setTaskQueue(prev => {
      const updated = [...prev, newTask];
      // Sort by priority
      return updated.sort((a, b) => b.priority - a.priority);
    });

    // Try to dispatch immediately if possible
    dispatchNextTask();

    return newTask.id;
  }, []);

  // Dispatch next task from queue
  const dispatchNextTask = useCallback(async () => {
    if (!isGodModeActive || taskQueue.length === 0) return;

    // Find an available session
    const availableSession = Array.from(monitoredSessions.entries()).find(
      ([_, session]) => session.state === SessionState.IDLE
    );

    if (!availableSession) {
      console.log('[GodMode] No available sessions for task dispatch');
      return;
    }

    const [sessionId, session] = availableSession;
    const nextTask = taskQueue[0];

    // Check if task has project preference
    if (nextTask.preferredProject && session.projectPath !== nextTask.preferredProject) {
      // Try to find a better match
      const betterSession = Array.from(monitoredSessions.entries()).find(
        ([_, s]) => s.state === SessionState.IDLE && s.projectPath === nextTask.preferredProject
      );

      if (betterSession) {
        // Dispatch to better session
        await executeTask(betterSession[0], nextTask);
        return;
      }
    }

    // Dispatch to available session
    await executeTask(sessionId, nextTask);
  }, [isGodModeActive, taskQueue, monitoredSessions]);

  // Execute task on specific session
  const executeTask = useCallback(async (sessionId, task) => {
    console.log(`[GodMode] Dispatching task ${task.id} to session ${sessionId}`);

    // Update task status
    setTaskQueue(prev => prev.map(t =>
      t.id === task.id ? { ...t, status: 'executing', sessionId } : t
    ));

    // Send task to session via WebSocket
    if (ws && ws.readyState === WebSocket.OPEN) {
      sendMessage({
        type: 'execute_task',
        sessionId,
        task: task.content,
        taskId: task.id
      });
    }

    addNotification({
      type: 'info',
      message: `Task dispatched: ${task.name || task.id}`,
      sessionId,
      timestamp: Date.now()
    });

    // Remove from queue after dispatch
    setTimeout(() => {
      setTaskQueue(prev => prev.filter(t => t.id !== task.id));
    }, 1000);
  }, [ws, sendMessage]);

  // Handle WebSocket messages
  useEffect(() => {
    if (messages.length > 0 && isGodModeActive) {
      const latestMessage = messages[messages.length - 1];

      // Handle session updates
      if (latestMessage.type === 'session_update') {
        const { sessionId, status, project } = latestMessage;

        setMonitoredSessions(prev => {
          const updated = new Map(prev);
          const existing = updated.get(sessionId) || {};
          updated.set(sessionId, {
            ...existing,
            sessionId,
            status,
            projectPath: project,
            state: determineSessionState(status),
            lastUpdate: Date.now()
          });
          return updated;
        });
      }

      // Handle task completion
      if (latestMessage.type === 'task_completed') {
        const { taskId, sessionId, result } = latestMessage;

        addNotification({
          type: 'success',
          message: `Task ${taskId} completed`,
          sessionId,
          result,
          timestamp: Date.now()
        });

        // Try to dispatch next task
        dispatchNextTask();
      }
    }
  }, [messages, isGodModeActive, dispatchNextTask]);

  // Add automation rule
  const addAutomationRule = useCallback((rule) => {
    const newRule = {
      id: `rule-${Date.now()}`,
      ...rule,
      enabled: true,
      createdAt: Date.now()
    };

    setAutomationRules(prev => [...prev, newRule]);
    return newRule.id;
  }, []);

  // Process automation rules
  useEffect(() => {
    if (!isGodModeActive) return;

    const processRules = () => {
      automationRules.forEach(rule => {
        if (!rule.enabled) return;

        // Check if rule conditions are met
        const shouldTrigger = evaluateRule(rule);

        if (shouldTrigger) {
          // Execute rule action
          executeRuleAction(rule);
        }
      });
    };

    const interval = setInterval(processRules, 5000);
    return () => clearInterval(interval);
  }, [automationRules, isGodModeActive, monitoredSessions]);

  // Evaluate automation rule
  const evaluateRule = useCallback((rule) => {
    switch (rule.trigger) {
      case 'session_idle':
        // Check if any session is idle for specified duration
        return Array.from(monitoredSessions.values()).some(session =>
          session.state === SessionState.IDLE &&
          (Date.now() - session.lastUpdate) > (rule.idleTime || 30000)
        );

      case 'error_detected':
        // Check if any session has errors
        return Array.from(monitoredSessions.values()).some(session =>
          session.state === SessionState.ERROR
        );

      case 'all_complete':
        // Check if all sessions are complete
        return monitoredSessions.size > 0 &&
          Array.from(monitoredSessions.values()).every(session =>
            session.state === SessionState.COMPLETED || session.state === SessionState.IDLE
          );

      default:
        return false;
    }
  }, [monitoredSessions]);

  // Execute rule action
  const executeRuleAction = useCallback((rule) => {
    switch (rule.action) {
      case 'notify':
        addNotification({
          type: 'automation',
          message: rule.message || 'Automation rule triggered',
          ruleId: rule.id,
          timestamp: Date.now()
        });
        break;

      case 'dispatch_task':
        if (rule.task) {
          addTask(rule.task);
        }
        break;

      case 'alert':
        // Could integrate with external notification system
        console.log('[GodMode] Alert triggered by rule:', rule.id);
        break;

      default:
        break;
    }
  }, [addTask, addNotification]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
      }
      if (metricsIntervalRef.current) {
        clearInterval(metricsIntervalRef.current);
      }
    };
  }, []);

  const value = {
    // State
    isGodModeActive,
    monitoredSessions,
    taskQueue,
    sessionMetrics,
    notifications,
    automationRules,

    // Actions
    activateGodMode,
    deactivateGodMode,
    refreshAllSessions,
    addTask,
    dispatchNextTask,
    addNotification,
    clearNotifications,
    addAutomationRule,

    // Constants
    SessionState,
    TaskPriority
  };

  return (
    <GodModeContext.Provider value={value}>
      {children}
    </GodModeContext.Provider>
  );
}

export function useGodMode() {
  const context = useContext(GodModeContext);
  if (!context) {
    throw new Error('useGodMode must be used within a GodModeProvider');
  }
  return context;
}