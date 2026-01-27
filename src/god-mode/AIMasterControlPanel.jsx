/**
 * AI Master Controller Integration
 *
 * 集成 Master Agent 到 God Mode 系统
 * 实现 AI 自主任务编排和执行
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Brain,
  Bot,
  User,
  Zap,
  CheckCircle,
  AlertTriangle,
  PlayCircle,
  PauseCircle,
  Settings,
  Activity
} from 'lucide-react';
import { MasterAgent, DecisionLevel, MasterAgentRole } from './MasterAgentSystem';

/**
 * AI Master Control Panel - 主控面板组件
 */
export function AIMasterControlPanel({ sessions, onClose }) {
  const [masterAgent, setMasterAgent] = useState(null);
  const [agentStatus, setAgentStatus] = useState('inactive');
  const [currentPlan, setCurrentPlan] = useState(null);
  const [executionLog, setExecutionLog] = useState([]);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [agentConfig, setAgentConfig] = useState({
    provider: 'claude',
    model: 'claude-3-opus',
    role: MasterAgentRole.ORCHESTRATOR,
    decisionLevel: DecisionLevel.SUPERVISED
  });

  // 初始化 Master Agent
  const initializeMasterAgent = useCallback(async () => {
    const agent = new MasterAgent(agentConfig);

    // 设置事件监听
    agent.on('plan-created', (plan) => {
      setCurrentPlan(plan);
      addLog('info', `📋 Plan created: ${plan.summary}`);

      if (agentConfig.decisionLevel === DecisionLevel.SUPERVISED) {
        setPendingApprovals(prev => [...prev, {
          type: 'plan',
          data: plan,
          timestamp: Date.now()
        }]);
      }
    });

    agent.on('task-started', (task) => {
      addLog('info', `🚀 Starting: ${task.description}`);
    });

    agent.on('task-completed', (result) => {
      addLog('success', `✅ Completed: ${result.task.description}`);
    });

    agent.on('intervention-required', (analysis) => {
      addLog('warning', `⚠️ Intervention needed: ${analysis.issues.join(', ')}`);
      setPendingApprovals(prev => [...prev, {
        type: 'intervention',
        data: analysis,
        timestamp: Date.now()
      }]);
    });

    agent.on('error', (error) => {
      addLog('error', `❌ Error: ${error.message}`);
    });

    setMasterAgent(agent);
    setAgentStatus('ready');
    addLog('success', '🤖 Master Agent initialized');
  }, [agentConfig]);

  // 添加日志
  const addLog = (type, message) => {
    setExecutionLog(prev => [...prev, {
      type,
      message,
      timestamp: Date.now()
    }]);
  };

  // 提交目标给 AI
  const submitObjective = async (objective) => {
    if (!masterAgent) return;

    setAgentStatus('planning');
    addLog('info', `🎯 New objective: ${objective}`);

    const context = {
      availableSessions: sessions.size,
      projectContext: getCurrentProjectContext(),
      recentHistory: getRecentHistory()
    };

    try {
      const plan = await masterAgent.setObjective(objective, context);

      if (agentConfig.decisionLevel === DecisionLevel.AUTONOMOUS) {
        // 自动执行
        setAgentStatus('executing');
        await masterAgent.executePlan(plan);
      }
    } catch (error) {
      addLog('error', `Failed to process objective: ${error.message}`);
      setAgentStatus('error');
    }
  };

  // 批准计划
  const approvePlan = async (plan) => {
    setAgentStatus('executing');
    setPendingApprovals(prev => prev.filter(a => a.data !== plan));
    await masterAgent.executePlan(plan);
  };

  // 拒绝计划
  const rejectPlan = (plan, reason) => {
    setPendingApprovals(prev => prev.filter(a => a.data !== plan));
    addLog('warning', `📝 Plan rejected: ${reason}`);
    masterAgent.requestRevision(plan, reason);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-7xl h-[90vh] mx-4 bg-white dark:bg-gray-900 rounded-xl shadow-2xl flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-4">
            <Brain className="w-8 h-8 text-purple-500" />
            <h1 className="text-2xl font-bold">AI Master Controller</h1>
            <StatusBadge status={agentStatus} />
          </div>

          <div className="flex items-center gap-2">
            <DecisionLevelSelector
              level={agentConfig.decisionLevel}
              onChange={(level) => setAgentConfig({...agentConfig, decisionLevel: level})}
            />
            <button onClick={onClose} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 overflow-hidden">
          {/* Left Panel - Objective Input & Current Plan */}
          <div className="w-1/3 border-r border-gray-200 dark:border-gray-700 flex flex-col">
            <ObjectiveInput onSubmit={submitObjective} />
            <CurrentPlanView plan={currentPlan} />
          </div>

          {/* Center Panel - Execution Monitor */}
          <div className="flex-1 flex flex-col">
            <ExecutionMonitor
              agent={masterAgent}
              sessions={sessions}
              executionLog={executionLog}
            />
          </div>

          {/* Right Panel - Approvals & Insights */}
          <div className="w-1/3 border-l border-gray-200 dark:border-gray-700 flex flex-col">
            <ApprovalQueue
              approvals={pendingApprovals}
              onApprove={approvePlan}
              onReject={rejectPlan}
            />
            <AIInsights agent={masterAgent} />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Objective Input Component
 */
function ObjectiveInput({ onSubmit }) {
  const [objective, setObjective] = useState('');
  const [examples] = useState([
    "Refactor the authentication system to use JWT tokens",
    "Add comprehensive test coverage to all API endpoints",
    "Implement dark mode across the entire application",
    "Optimize database queries for better performance",
    "Create API documentation for all endpoints"
  ]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (objective.trim()) {
      onSubmit(objective);
      setObjective('');
    }
  };

  return (
    <div className="p-4 border-b border-gray-200 dark:border-gray-700">
      <h3 className="text-sm font-semibold mb-3">Set Objective</h3>

      <form onSubmit={handleSubmit}>
        <textarea
          value={objective}
          onChange={(e) => setObjective(e.target.value)}
          placeholder="Describe what you want to accomplish..."
          className="w-full p-3 border rounded-lg resize-none h-24 text-sm"
        />

        <button
          type="submit"
          className="w-full mt-2 px-4 py-2 bg-purple-500 text-white rounded-lg hover:bg-purple-600 flex items-center justify-center gap-2"
        >
          <Brain className="w-4 h-4" />
          Submit to AI Master
        </button>
      </form>

      {/* Quick Examples */}
      <div className="mt-3">
        <p className="text-xs text-gray-500 mb-2">Quick examples:</p>
        <div className="space-y-1">
          {examples.map((ex, i) => (
            <button
              key={i}
              onClick={() => setObjective(ex)}
              className="text-xs text-blue-500 hover:text-blue-600 text-left"
            >
              • {ex}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Current Plan View
 */
function CurrentPlanView({ plan }) {
  if (!plan) {
    return (
      <div className="flex-1 p-4 flex items-center justify-center text-gray-400">
        <div className="text-center">
          <Brain className="w-12 h-12 mx-auto mb-2 opacity-50" />
          <p className="text-sm">No active plan</p>
          <p className="text-xs mt-1">Submit an objective to generate a plan</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <h3 className="text-sm font-semibold mb-3">Current Plan</h3>

      <div className="bg-blue-50 dark:bg-blue-900/20 p-3 rounded-lg mb-3">
        <p className="text-sm font-medium">{plan.summary}</p>
        <p className="text-xs text-gray-500 mt-1">
          Estimated time: {plan.estimatedTotalTime}
        </p>
      </div>

      <div className="space-y-2">
        {plan.tasks.map((task, i) => (
          <TaskCard key={task.id} task={task} index={i} />
        ))}
      </div>

      {plan.risks?.length > 0 && (
        <div className="mt-4 p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg">
          <p className="text-xs font-medium text-yellow-700 dark:text-yellow-400 mb-1">
            Identified Risks:
          </p>
          <ul className="text-xs space-y-1">
            {plan.risks.map((risk, i) => (
              <li key={i}>• {risk}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Execution Monitor
 */
function ExecutionMonitor({ agent, sessions, executionLog }) {
  const [filter, setFilter] = useState('all');

  const filteredLogs = executionLog.filter(log => {
    if (filter === 'all') return true;
    return log.type === filter;
  });

  return (
    <div className="flex-1 flex flex-col">
      <div className="p-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Execution Monitor</h3>

          <div className="flex items-center gap-2">
            {['all', 'info', 'success', 'warning', 'error'].map(type => (
              <button
                key={type}
                onClick={() => setFilter(type)}
                className={`px-2 py-1 text-xs rounded ${
                  filter === type
                    ? 'bg-blue-100 dark:bg-blue-900 text-blue-600'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 font-mono text-xs">
        {filteredLogs.map((log, i) => (
          <LogEntry key={i} log={log} />
        ))}

        {filteredLogs.length === 0 && (
          <div className="text-center text-gray-400 py-8">
            <Activity className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p>No logs to display</p>
          </div>
        )}
      </div>

      {/* Session Status Bar */}
      <div className="p-3 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-500">Active Sessions:</span>
          <div className="flex items-center gap-4">
            <span>Total: {sessions.size}</span>
            <span className="text-green-500">Idle: {countIdleSessions(sessions)}</span>
            <span className="text-blue-500">Busy: {countBusySessions(sessions)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Approval Queue
 */
function ApprovalQueue({ approvals, onApprove, onReject }) {
  if (approvals.length === 0) {
    return (
      <div className="p-4 border-b border-gray-200 dark:border-gray-700">
        <h3 className="text-sm font-semibold mb-3">Pending Approvals</h3>
        <div className="text-center py-8 text-gray-400">
          <CheckCircle className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p className="text-sm">No pending approvals</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex-1 overflow-y-auto">
      <h3 className="text-sm font-semibold mb-3">
        Pending Approvals ({approvals.length})
      </h3>

      <div className="space-y-3">
        {approvals.map((approval, i) => (
          <ApprovalCard
            key={i}
            approval={approval}
            onApprove={onApprove}
            onReject={onReject}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * AI Insights Panel
 */
function AIInsights({ agent }) {
  const [insights, setInsights] = useState(null);
  const [loading, setLoading] = useState(false);

  const requestInsights = async () => {
    if (!agent) return;

    setLoading(true);
    try {
      const report = await agent.generateReport();
      setInsights(report);
    } catch (error) {
      console.error('Failed to get insights:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-4 flex-1 overflow-y-auto">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold">AI Insights</h3>
        <button
          onClick={requestInsights}
          className="text-xs text-blue-500 hover:text-blue-600"
        >
          Refresh
        </button>
      </div>

      {loading && (
        <div className="text-center py-8">
          <Activity className="w-6 h-6 animate-spin mx-auto" />
          <p className="text-xs mt-2">Analyzing...</p>
        </div>
      )}

      {insights && (
        <div className="space-y-3">
          <InsightCard
            title="Performance"
            content={insights.performance}
            type="success"
          />
          <InsightCard
            title="Recommendations"
            content={insights.recommendations}
            type="info"
          />
          <InsightCard
            title="Learnings"
            content={insights.learnings}
            type="warning"
          />
        </div>
      )}
    </div>
  );
}

// Helper Components

function StatusBadge({ status }) {
  const config = {
    inactive: { color: 'gray', icon: PauseCircle, text: 'Inactive' },
    ready: { color: 'green', icon: CheckCircle, text: 'Ready' },
    planning: { color: 'blue', icon: Brain, text: 'Planning' },
    executing: { color: 'purple', icon: Zap, text: 'Executing' },
    error: { color: 'red', icon: AlertTriangle, text: 'Error' }
  };

  const { color, icon: Icon, text } = config[status] || config.inactive;

  return (
    <div className={`flex items-center gap-1 px-2 py-1 rounded-full bg-${color}-100 dark:bg-${color}-900/20`}>
      <Icon className={`w-3 h-3 text-${color}-500`} />
      <span className={`text-xs text-${color}-600 dark:text-${color}-400`}>{text}</span>
    </div>
  );
}

function DecisionLevelSelector({ level, onChange }) {
  return (
    <select
      value={level}
      onChange={(e) => onChange(e.target.value)}
      className="px-3 py-1 text-sm border rounded-lg"
    >
      <option value={DecisionLevel.MANUAL}>Manual Control</option>
      <option value={DecisionLevel.SUPERVISED}>Supervised</option>
      <option value={DecisionLevel.AUTONOMOUS}>Autonomous</option>
    </select>
  );
}

function TaskCard({ task, index }) {
  const priorityColors = {
    critical: 'red',
    high: 'orange',
    normal: 'blue',
    low: 'gray'
  };

  return (
    <div className="p-3 border rounded-lg">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500">#{index + 1}</span>
            <span className="text-sm font-medium">{task.description}</span>
          </div>
          {task.subtasks?.length > 0 && (
            <ul className="mt-1 ml-4 text-xs text-gray-500">
              {task.subtasks.map((sub, i) => (
                <li key={i}>• {sub}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={`text-xs px-2 py-0.5 rounded bg-${priorityColors[task.priority]}-100 text-${priorityColors[task.priority]}-600`}>
            {task.priority}
          </span>
          <span className="text-xs text-gray-500">{task.estimatedTime}</span>
        </div>
      </div>
    </div>
  );
}

function LogEntry({ log }) {
  const typeColors = {
    info: 'text-blue-500',
    success: 'text-green-500',
    warning: 'text-yellow-500',
    error: 'text-red-500'
  };

  return (
    <div className={`py-1 ${typeColors[log.type] || 'text-gray-500'}`}>
      <span className="text-gray-400">[{new Date(log.timestamp).toLocaleTimeString()}]</span>
      {' '}
      <span>{log.message}</span>
    </div>
  );
}

// Utility functions
function getCurrentProjectContext() {
  return {
    projectPath: window.location.pathname,
    recentFiles: [],
    configuration: {}
  };
}

function getRecentHistory() {
  return [];
}

function countIdleSessions(sessions) {
  return Array.from(sessions.values()).filter(s => s.state === 'idle').length;
}

function countBusySessions(sessions) {
  return Array.from(sessions.values()).filter(s => s.state === 'thinking' || s.state === 'processing').length;
}

export default AIMasterControlPanel;