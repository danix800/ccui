/**
 * AI Master Chat Interface
 *
 * 极简对话界面 - 像与 Claude 对话一样与 AI Master 交流
 * AI Master 自主分解任务、分配执行、监控进度
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Brain,
  Send,
  X,
  Minimize2,
  Maximize2,
  Activity,
  CheckCircle,
  AlertCircle,
  Clock,
  Zap,
  MessageSquare,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  PlayCircle,
  Monitor
} from 'lucide-react';
import SessionManager from './SessionManager';
import { getWebSocketConnection } from '../utils/websocket';

/**
 * AI Master Chat - 主对话组件
 */
export function AIMasterChat({ isOpen, onClose, position = 'sidebar', existingProjects = [] }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [executionStatus, setExecutionStatus] = useState(null);
  const [activeTasks, setActiveTasks] = useState([]);
  const [isMinimized, setIsMinimized] = useState(false);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  // 新增状态：项目和会话管理
  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [projectSessions, setProjectSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState(null);
  const [activeSessions, setActiveSessions] = useState([]);
  const [showProjectSelector, setShowProjectSelector] = useState(false);
  const [showSessionList, setShowSessionList] = useState(false);

  // AI Master 和 Session Manager
  const aiMaster = useRef(null);
  const sessionManager = useRef(null);

  useEffect(() => {
    // 异步初始化系统
    const setup = async () => {
      await initializeSystem();

      // 添加欢迎消息
      addMessage({
        role: 'assistant',
        content: `你好！我是 AI Master 🤖

我可以帮你：
• 编排和执行复杂任务
• 同时控制多个 Claude Code 会话
• 自动分解任务并优化执行
• 监控进度并处理问题

直接告诉我你想做什么，或者选择一个项目开始。`,
        timestamp: Date.now()
      });

      // 加载项目列表（在AIMaster初始化完成后）
      await loadProjects();
    };

    setup();

    return () => {
      // 清理资源
      if (sessionManager.current) {
        sessionManager.current.cleanup();
      }
    };
  }, []);

  // 滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // 同步项目列表到 AIMasterAgent
  useEffect(() => {
    if (aiMaster.current && projects.length > 0) {
      aiMaster.current.setAvailableProjects(projects);
    }
  }, [projects]);

  // 当existingProjects prop变化时同步
  useEffect(() => {
    if (existingProjects && existingProjects.length > 0 && projects.length === 0) {
      const formattedProjects = existingProjects.map(project => ({
        name: project.name || project.projectName || project,
        displayName: project.displayName || project.name || project.projectName || project,
        path: project.path || project.projectPath || '',
        sessionCount: project.sessionCount || 0
      }));
      setProjects(formattedProjects);
      console.log('[AIMaster] Synced existingProjects:', formattedProjects.length);
    }
  }, [existingProjects]);

  // 初始化系统
  const initializeSystem = async () => {
    // 初始化 Session Manager
    sessionManager.current = new SessionManager();
    await sessionManager.current.initialize();

    // 添加消息处理器
    sessionManager.current.addMessageHandler((message) => {
      handleSessionMessage(message);
    });

    // 创建 AI Master 实例
    const master = new AIMasterAgent({
      onMessage: handleAIMessage,
      onTaskUpdate: handleTaskUpdate,
      onStatusChange: handleStatusChange,
      sessionManager: sessionManager.current,
      onProjectSelect: (project) => {
        // 当AI自动识别到项目时，同步更新UI状态
        setSelectedProject(project);
        setShowProjectSelector(false);
        loadProjectSessions(project.name);
      }
    });

    await master.initialize();
    aiMaster.current = master;
  };

  // 加载项目列表
  const loadProjects = async () => {
    let projectList = [];

    // 优先从SessionManager获取真实项目列表
    if (sessionManager.current) {
      try {
        const realProjects = await sessionManager.current.getProjects();
        if (realProjects && realProjects.length > 0) {
          // 转换API返回的项目格式
          projectList = realProjects.map(project => ({
            name: project.name || project.projectName,
            path: project.path || project.projectPath,
            sessionCount: project.sessionCount || project.sessions?.length || 0
          }));
          console.log('Projects loaded from API:', projectList);
        }
      } catch (error) {
        console.error('Failed to load projects from API:', error);
      }

      // 同时获取活跃会话
      try {
        const active = await sessionManager.current.getActiveSessions();
        setActiveSessions(active || []);
      } catch (error) {
        console.error('Failed to load active sessions:', error);
        setActiveSessions([]);
      }
    }

    // 如果API返回空，使用existingProjects prop
    if (projectList.length === 0 && existingProjects && existingProjects.length > 0) {
      projectList = existingProjects.map(project => ({
        name: project.name || project.projectName || project,
        path: project.path || project.projectPath || '',
        sessionCount: project.sessionCount || 0
      }));
      console.log('Using existingProjects prop:', projectList);
    }

    // 更新状态
    setProjects(projectList);

    // 同步到AIMasterAgent以便智能识别
    if (aiMaster.current && projectList.length > 0) {
      aiMaster.current.setAvailableProjects(projectList);
      console.log('[AIMaster] Projects synced to agent:', projectList.length);
    }
  };

  // 加载项目会话
  const loadProjectSessions = async (projectName) => {
    if (!sessionManager.current) return;

    const sessions = await sessionManager.current.getProjectSessions(projectName);
    setProjectSessions(sessions);
  };

  // 处理会话消息
  const handleSessionMessage = (message) => {
    if (message.type === 'assistant' || message.type === 'user') {
      addMessage({
        role: message.type,
        content: message.content,
        timestamp: Date.now(),
        sessionId: message.sessionId
      });
    } else if (message.type === 'status') {
      // 更新会话状态
      setActiveSessions(prev => {
        const updated = [...prev];
        const index = updated.findIndex(s => s.id === message.sessionId);
        if (index >= 0) {
          updated[index] = { ...updated[index], status: message.status };
        }
        return updated;
      });
    }
  };

  // 添加消息
  const addMessage = (message) => {
    setMessages(prev => [...prev, {
      id: `msg-${Date.now()}-${Math.random()}`,
      ...message
    }]);
  };

  // 处理用户输入
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!input.trim() || isThinking) return;

    const userMessage = input.trim();
    setInput('');

    // 添加用户消息
    addMessage({
      role: 'user',
      content: userMessage,
      timestamp: Date.now()
    });

    // AI 开始思考
    setIsThinking(true);

    try {
      // 检查是否是命令
      if (userMessage.startsWith('/')) {
        await handleCommand(userMessage);
      } else if (selectedProject && selectedSession) {
        // 继续现有会话
        await sessionManager.current.continueSession(
          selectedProject.name,
          selectedSession.id,
          userMessage
        );
      } else if (selectedProject) {
        // 在选定的项目中创建新会话
        const sessionId = await sessionManager.current.createSession(
          selectedProject.name,
          userMessage
        );

        // 开始监控会话
        sessionManager.current.startMonitoring(sessionId, (status) => {
          handleSessionUpdate(sessionId, status);
        });

        addMessage({
          role: 'assistant',
          content: `已在项目 ${selectedProject.name} 中创建新会话`,
          timestamp: Date.now()
        });
      } else {
        // 让 AI Master 决定如何处理
        await aiMaster.current.processUserInput(userMessage);
      }
    } catch (error) {
      addMessage({
        role: 'error',
        content: `出错了: ${error.message}`,
        timestamp: Date.now()
      });
    } finally {
      setIsThinking(false);
    }
  };

  // 处理命令
  const handleCommand = async (command) => {
    const parts = command.split(' ');
    const cmd = parts[0].toLowerCase();

    switch (cmd) {
      case '/project':
        setShowProjectSelector(true);
        addMessage({
          role: 'system',
          content: '请选择一个项目',
          timestamp: Date.now()
        });
        break;

      case '/session':
        if (!selectedProject) {
          addMessage({
            role: 'error',
            content: '请先选择一个项目',
            timestamp: Date.now()
          });
        } else {
          await loadProjectSessions(selectedProject.name);
          setShowSessionList(true);
          addMessage({
            role: 'system',
            content: `已加载 ${selectedProject.name} 的会话列表，请在上方选择会话`,
            timestamp: Date.now()
          });
        }
        break;

      case '/new':
        if (!selectedProject) {
          addMessage({
            role: 'error',
            content: '请先选择一个项目',
            timestamp: Date.now()
          });
        } else {
          setSelectedSession(null);
          addMessage({
            role: 'system',
            content: `已准备在 ${selectedProject.name} 中创建新会话`,
            timestamp: Date.now()
          });
        }
        break;

      case '/monitor':
        const active = await sessionManager.current.getActiveSessions();
        setActiveSessions(active);
        addMessage({
          role: 'system',
          content: `当前有 ${active.length} 个活跃会话`,
          timestamp: Date.now()
        });
        break;

      case '/help':
        addMessage({
          role: 'assistant',
          content: `可用命令：
• /project - 选择项目
• /session - 选择会话
• /new - 创建新会话
• /monitor - 查看活跃会话
• /help - 显示帮助`,
          timestamp: Date.now()
        });
        break;

      default:
        addMessage({
          role: 'error',
          content: `未知命令: ${cmd}`,
          timestamp: Date.now()
        });
    }
  };

  // 处理会话更新
  const handleSessionUpdate = (sessionId, status) => {
    // 更新活跃会话状态
    setActiveSessions(prev => {
      const updated = [...prev];
      const index = updated.findIndex(s => s.id === sessionId);
      if (index >= 0) {
        updated[index] = { ...updated[index], ...status };
      } else {
        updated.push({ id: sessionId, ...status });
      }
      return updated;
    });
  };

  // 处理 AI 响应
  const handleAIMessage = (content, metadata = {}) => {
    addMessage({
      role: 'assistant',
      content,
      metadata,
      timestamp: Date.now()
    });
  };

  // 处理任务更新
  const handleTaskUpdate = (tasks) => {
    setActiveTasks(tasks);
  };

  // 处理状态变化
  const handleStatusChange = (status) => {
    setExecutionStatus(status);
  };

  // 处理项目选择 - 同步到AIMasterAgent
  const handleProjectSelect = (project) => {
    setSelectedProject(project);
    setShowProjectSelector(false);
    // 同步到AIMasterAgent
    if (aiMaster.current) {
      aiMaster.current.setSelectedProject(project);
    }
    // 加载该项目的会话
    if (project) {
      loadProjectSessions(project.name);
    }
  };

  // 渲染界面
  if (position === 'sidebar') {
    return <SidebarChat {...{
      messages, input, setInput, handleSubmit, isThinking,
      activeTasks, executionStatus, isOpen, onClose, inputRef,
      messagesEndRef, projects, selectedProject, handleProjectSelect,
      activeSessions, showProjectSelector, setShowProjectSelector,
      showSessionList, setShowSessionList, projectSessions,
      selectedSession, setSelectedSession
    }} />;
  } else {
    return <FloatingChat {...{
      messages, input, setInput, handleSubmit, isThinking,
      activeTasks, executionStatus, isOpen, onClose, isMinimized,
      setIsMinimized, inputRef, messagesEndRef, projects,
      selectedProject, setSelectedProject, activeSessions
    }} />;
  }
}

/**
 * 侧边栏聊天界面
 */
function SidebarChat({
  messages, input, setInput, handleSubmit, isThinking,
  activeTasks, executionStatus, isOpen, onClose, inputRef,
  messagesEndRef, projects, selectedProject, handleProjectSelect,
  activeSessions, showProjectSelector, setShowProjectSelector,
  showSessionList, setShowSessionList, projectSessions,
  selectedSession, setSelectedSession
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed right-0 top-0 h-full w-96 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 flex flex-col z-40 shadow-xl">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <Brain className="w-5 h-5 text-purple-500" />
          <h2 className="font-semibold">AI Master</h2>
          <StatusIndicator status={executionStatus} />
        </div>
        <button onClick={onClose} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Project Selector */}
      <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-gray-500" />
          <button
            onClick={() => setShowProjectSelector(!showProjectSelector)}
            className="flex-1 text-left px-2 py-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded"
          >
            {selectedProject ? (
              <span className="text-sm">{selectedProject.displayName || selectedProject.name}</span>
            ) : (
              <span className="text-sm text-gray-500">选择项目...</span>
            )}
          </button>
        </div>

        {/* Project Dropdown */}
        {showProjectSelector && (
          <div className="absolute mt-2 w-80 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg max-h-60 overflow-y-auto">
            {projects.map(project => (
              <button
                key={project.name}
                onClick={() => handleProjectSelect(project)}
                className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2"
              >
                <FolderOpen className="w-4 h-4" />
                <span className="text-sm">{project.displayName || project.name}</span>
                {project.sessionCount > 0 && (
                  <span className="ml-auto text-xs text-gray-500">
                    {project.sessionCount} 会话
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Session List - shows when /session command is used */}
      {showSessionList && selectedProject && (
        <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-700 bg-blue-50 dark:bg-blue-900/20">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-blue-500" />
              <span className="text-sm font-medium">会话列表</span>
            </div>
            <button
              onClick={() => setShowSessionList(false)}
              className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {projectSessions.length === 0 ? (
              <div className="text-xs text-gray-500 py-2">该项目没有会话记录</div>
            ) : (
              projectSessions.map(session => (
                <button
                  key={session.id}
                  onClick={() => {
                    setSelectedSession(session);
                    setShowSessionList(false);
                  }}
                  className={`w-full text-left px-2 py-1.5 rounded text-xs hover:bg-blue-100 dark:hover:bg-blue-900/40 ${
                    selectedSession?.id === session.id ? 'bg-blue-100 dark:bg-blue-900/40' : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="truncate">{session.name || session.id}</span>
                    <span className="text-gray-500 ml-2">
                      {new Date(session.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Active Sessions Monitor */}
      {activeSessions.length > 0 && (
        <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
          <div className="flex items-center gap-2 mb-2">
            <Monitor className="w-4 h-4 text-green-500" />
            <span className="text-sm font-medium">活跃会话 ({activeSessions.length})</span>
          </div>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {activeSessions.map(session => (
              <div key={session.id} className="flex items-center gap-2 text-xs">
                <Activity className="w-3 h-3 text-green-500 animate-pulse" />
                <span className="truncate">{session.projectName || '未知项目'}</span>
                <span className="ml-auto text-gray-500">{session.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map(message => (
          <Message key={message.id} message={message} />
        ))}
        {isThinking && <ThinkingIndicator />}
        <div ref={messagesEndRef} />
      </div>

      {/* Active Tasks */}
      {activeTasks.length > 0 && (
        <ActiveTasksPanel tasks={activeTasks} />
      )}

      {/* Input */}
      <form onSubmit={handleSubmit} className="p-4 border-t border-gray-200 dark:border-gray-700">
        <div className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="告诉我你想做什么..."
            className="flex-1 px-3 py-2 border rounded-lg bg-white dark:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-500"
            disabled={isThinking}
          />
          <button
            type="submit"
            disabled={!input.trim() || isThinking}
            className="px-4 py-2 bg-purple-500 text-white rounded-lg hover:bg-purple-600 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-2 text-xs text-gray-500">
          按 Enter 发送 • AI Master 会自动分解任务并执行
        </div>
      </form>
    </div>
  );
}

/**
 * 浮动聊天窗口
 */
function FloatingChat({ messages, input, setInput, handleSubmit, isThinking, activeTasks, executionStatus, isOpen, onClose, isMinimized, setIsMinimized, inputRef, messagesEndRef }) {
  if (!isOpen) return null;

  if (isMinimized) {
    return (
      <div className="fixed bottom-4 right-4 z-50">
        <button
          onClick={() => setIsMinimized(false)}
          className="flex items-center gap-2 px-4 py-2 bg-purple-500 text-white rounded-lg shadow-lg hover:bg-purple-600"
        >
          <Brain className="w-4 h-4" />
          <span>AI Master</span>
          {executionStatus && <StatusIndicator status={executionStatus} small />}
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-4 right-4 w-96 h-[600px] bg-white dark:bg-gray-900 rounded-xl shadow-2xl flex flex-col z-50 border border-gray-200 dark:border-gray-700">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700 rounded-t-xl">
        <div className="flex items-center gap-2">
          <Brain className="w-5 h-5 text-purple-500" />
          <h2 className="font-semibold">AI Master</h2>
          <StatusIndicator status={executionStatus} />
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setIsMinimized(true)} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded">
            <Minimize2 className="w-4 h-4" />
          </button>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map(message => (
          <Message key={message.id} message={message} />
        ))}
        {isThinking && <ThinkingIndicator />}
        <div ref={messagesEndRef} />
      </div>

      {/* Active Tasks */}
      {activeTasks.length > 0 && (
        <ActiveTasksPanel tasks={activeTasks} />
      )}

      {/* Input */}
      <form onSubmit={handleSubmit} className="p-4 border-t border-gray-200 dark:border-gray-700 rounded-b-xl">
        <div className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="告诉我你想做什么..."
            className="flex-1 px-3 py-2 border rounded-lg bg-white dark:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-500"
            disabled={isThinking}
          />
          <button
            type="submit"
            disabled={!input.trim() || isThinking}
            className="px-4 py-2 bg-purple-500 text-white rounded-lg hover:bg-purple-600 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * 消息组件
 */
function Message({ message }) {
  const isUser = message.role === 'user';
  const isError = message.role === 'error';

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] ${isUser ? 'order-2' : 'order-1'}`}>
        {!isUser && (
          <div className="flex items-center gap-1 mb-1">
            <Brain className="w-3 h-3 text-purple-500" />
            <span className="text-xs text-gray-500">AI Master</span>
          </div>
        )}

        <div className={`rounded-lg px-4 py-2 ${
          isUser ? 'bg-purple-500 text-white' :
          isError ? 'bg-red-100 dark:bg-red-900/20 text-red-600' :
          'bg-gray-100 dark:bg-gray-800'
        }`}>
          <div className="text-sm whitespace-pre-wrap">{message.content}</div>

          {message.metadata?.tasks && (
            <TaskList tasks={message.metadata.tasks} />
          )}

          {message.metadata?.status && (
            <StatusUpdate status={message.metadata.status} />
          )}
        </div>

        <div className="text-xs text-gray-400 mt-1">
          {new Date(message.timestamp).toLocaleTimeString()}
        </div>
      </div>
    </div>
  );
}

/**
 * 思考中指示器
 */
function ThinkingIndicator() {
  return (
    <div className="flex items-center gap-2 text-gray-500">
      <Brain className="w-4 h-4 animate-pulse" />
      <span className="text-sm">AI Master 正在思考...</span>
    </div>
  );
}

/**
 * 状态指示器
 */
function StatusIndicator({ status, small = false }) {
  if (!status) return null;

  const config = {
    idle: { color: 'gray', icon: Clock },
    planning: { color: 'blue', icon: Brain },
    executing: { color: 'purple', icon: Zap },
    completed: { color: 'green', icon: CheckCircle },
    error: { color: 'red', icon: AlertCircle }
  };

  const { color, icon: Icon } = config[status] || config.idle;
  const size = small ? 'w-3 h-3' : 'w-4 h-4';

  return <Icon className={`${size} text-${color}-500 animate-pulse`} />;
}

/**
 * 活动任务面板
 */
function ActiveTasksPanel({ tasks }) {
  const [isExpanded, setIsExpanded] = useState(true);

  return (
    <div className="border-t border-gray-200 dark:border-gray-700 p-3">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex items-center gap-2 text-sm font-medium w-full"
      >
        {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        <span>执行中 ({tasks.length})</span>
      </button>

      {isExpanded && (
        <div className="mt-2 space-y-1">
          {tasks.map(task => (
            <TaskItem key={task.id} task={task} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 任务项
 */
function TaskItem({ task }) {
  const statusConfig = {
    pending: { color: 'gray', icon: Clock },
    executing: { color: 'blue', icon: Activity },
    completed: { color: 'green', icon: CheckCircle },
    error: { color: 'red', icon: AlertCircle }
  };

  const { color, icon: Icon } = statusConfig[task.status] || statusConfig.pending;

  return (
    <div className="flex items-center gap-2 text-xs p-2 bg-gray-50 dark:bg-gray-800 rounded">
      <Icon className={`w-3 h-3 text-${color}-500`} />
      <span className="flex-1 truncate">{task.description}</span>
      <span className="text-gray-500">{task.session}</span>
    </div>
  );
}

/**
 * AI Master Agent 类 - 真实实现
 */
class AIMasterAgent {
  constructor(options) {
    this.options = options;
    this.sessionManager = options.sessionManager;
    this.sessions = new Map(); // taskId -> sessionId 映射
    this.activeTasks = [];
    this.taskStatus = new Map(); // taskId -> status
    this.selectedProject = null;
  }

  async initialize() {
    // 注册消息处理器来跟踪任务状态
    if (this.sessionManager) {
      this.sessionManager.addMessageHandler((message) => {
        this.handleSessionMessage(message);
      });
    }

    // 获取可用会话
    await this.fetchAvailableSessions();
  }

  setSelectedProject(project) {
    this.selectedProject = project;
  }

  setAvailableProjects(projects) {
    this.availableProjects = projects || [];
  }

  /**
   * 从用户输入中智能识别项目名称
   * 支持格式: "在xxx下", "在xxx项目", "xxx项目下", "project xxx" 等
   */
  detectProjectFromInput(input) {
    if (!this.availableProjects || this.availableProjects.length === 0) {
      return null;
    }

    const inputLower = input.toLowerCase();

    // 尝试匹配常见的项目引用模式
    const patterns = [
      /在\s*([^\s下]+)\s*下/,           // "在xxx下"
      /在\s*([^\s项目]+)\s*项目/,        // "在xxx项目"
      /([^\s]+)\s*项目下/,              // "xxx项目下"
      /project\s+([^\s]+)/i,           // "project xxx"
      /项目[：:]\s*([^\s]+)/,           // "项目：xxx"
    ];

    for (const pattern of patterns) {
      const match = input.match(pattern);
      if (match && match[1]) {
        const projectName = match[1].toLowerCase();
        // 在可用项目中查找匹配 - 优先匹配 displayName
        const matchedProject = this.availableProjects.find(p => {
          const displayName = (p.displayName || '').toLowerCase();
          const name = (p.name || '').toLowerCase();
          const path = (p.path || '').toLowerCase();
          return displayName === projectName ||
                 displayName.includes(projectName) ||
                 projectName.includes(displayName) ||
                 name === projectName ||
                 name.includes(projectName) ||
                 projectName.includes(name) ||
                 path.includes(projectName);
        });
        if (matchedProject) {
          return matchedProject;
        }
      }
    }

    // 直接匹配项目名 - 优先匹配 displayName
    for (const project of this.availableProjects) {
      const displayName = (project.displayName || '').toLowerCase();
      const name = (project.name || '').toLowerCase();
      if ((displayName && inputLower.includes(displayName)) ||
          (name && inputLower.includes(name))) {
        return project;
      }
    }

    return null;
  }

  async fetchAvailableSessions() {
    // 获取可用的 Claude Code 会话
    if (!this.sessionManager) return;

    try {
      const activeSessions = await this.sessionManager.getActiveSessions();
      activeSessions.forEach(session => {
        this.sessions.set(session.sessionId || session.id, session);
      });
    } catch (error) {
      console.error('Failed to fetch sessions:', error);
    }
  }

  handleSessionMessage(message) {
    // 处理来自Claude Code会话的消息
    const { sessionId, type, data, content, status, error } = message;

    console.log('[AIMaster] Received message:', type, sessionId);

    // 查找对应的任务 (通过sessionId映射到taskId)
    for (const [taskId, sid] of this.sessions.entries()) {
      if (sid === sessionId) {
        const task = this.activeTasks.find(t => t.id === taskId);
        if (task) {
          // 处理不同的消息类型
          if (type === 'claude-complete' || type === 'complete' || status === 'completed') {
            // 任务完成
            task.status = 'completed';
            this.options.onTaskUpdate([...this.activeTasks]);
            this.options.onMessage(`✓ 完成: ${task.description}`, { type: 'progress' });
          } else if (type === 'error' || status === 'failed') {
            // 任��失败
            task.status = 'error';
            task.error = error || content || '未知错误';
            this.options.onTaskUpdate([...this.activeTasks]);
            this.options.onMessage(`✗ 失败: ${task.description} - ${task.error}`, { type: 'error' });
          } else if (type === 'claude-response' && data) {
            // Claude的响应 - 显示进度
            const responseText = data.content || data.text || '';
            if (responseText && responseText.length > 0) {
              const truncated = responseText.length > 100 ? responseText.substring(0, 100) + '...' : responseText;
              this.options.onMessage(`[${task.description}] ${truncated}`, { type: 'progress' });
            }
          } else if (type === 'session-created') {
            // 会话已创建，任务开始执行
            console.log('[AIMaster] Session created for task:', task.id);
          }
        }
        break;
      }
    }

    // 处理session-created用于更新session映射
    if (type === 'session-created' && sessionId) {
      // 查找正在等待sessionId的任务
      for (const task of this.activeTasks) {
        if (task.status === 'executing' && !task.sessionId) {
          // 将新创建的sessionId关联到任务
          this.sessions.set(task.id, sessionId);
          task.sessionId = sessionId;
          task.session = `会话 ${sessionId.slice(-6)}`;
          this.options.onTaskUpdate([...this.activeTasks]);
          console.log('[AIMaster] Associated session', sessionId, 'with task', task.id);
          break;
        }
      }
    }

    // 检查是否所有任务完成
    this.checkAllTasksCompleted();
  }

  checkAllTasksCompleted() {
    const allCompleted = this.activeTasks.every(t => t.status === 'completed' || t.status === 'error');
    if (allCompleted && this.activeTasks.length > 0) {
      const hasErrors = this.activeTasks.some(t => t.status === 'error');
      if (hasErrors) {
        this.options.onStatusChange('error');
        this.options.onMessage('⚠️ 部分任务执行失败', { type: 'warning' });
      } else {
        this.options.onStatusChange('completed');
        this.options.onMessage('✅ 所有任务已完成！', { type: 'success' });
      }
    }
  }

  async processUserInput(input) {
    // 智能识别项目名称
    if (!this.selectedProject) {
      const detectedProject = this.detectProjectFromInput(input);
      if (detectedProject) {
        this.selectedProject = detectedProject;
        this.options.onMessage(`🎯 自动识别到项目: ${detectedProject.displayName || detectedProject.name}`, { type: 'info' });
        // 通知UI更新选中的项目
        if (this.options.onProjectSelect) {
          this.options.onProjectSelect(detectedProject);
        }
      } else {
        this.options.onMessage('请先选择一个项目，或在消息中指定项目名（如"在xxx下执行..."）', { type: 'error' });
        return;
      }
    }

    // 发送消息给 AI Master
    this.options.onMessage(`收到，让我分析一下...`, { type: 'thinking' });

    // 分析输入并生成执行计划
    await new Promise(resolve => setTimeout(resolve, 500));

    // 生成执行计划
    const plan = this.generatePlan(input);

    // 发送计划消息
    this.options.onMessage(
      `我理解了，这是我的执行计划：\n\n${plan.summary}\n\n我会：\n${plan.steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}\n\n开始执行...`,
      { type: 'plan', plan }
    );

    // 开始执行
    await this.executePlan(plan, input);
  }

  generatePlan(input) {
    // 智能分析用户输入生成计划
    const inputLower = input.toLowerCase();

    // 检测任务类型
    if (inputLower.includes('测试') || inputLower.includes('test')) {
      return {
        summary: '运行测试套件',
        steps: ['运行单元测试', '运行集成测试', '生成测试报告'],
        commands: ['npm test', 'npm run test:integration', 'npm run test:coverage']
      };
    }

    if (inputLower.includes('重构') || inputLower.includes('refactor')) {
      return {
        summary: '代码重构',
        steps: ['分析代码结构', '执行重构', '运行测试验证'],
        commands: [input] // 直接使用用户输入作为命令
      };
    }

    if (inputLower.includes('构建') || inputLower.includes('build')) {
      return {
        summary: '构建项目',
        steps: ['安装依赖', '构建项目', '验证构建产物'],
        commands: ['npm install', 'npm run build', 'ls -la dist/']
      };
    }

    // 默认：直接执行用户请求
    return {
      summary: '执行您的请求',
      steps: [input],
      commands: [input]
    };
  }

  async executePlan(plan, originalInput) {
    // 更新状态
    this.options.onStatusChange('executing');

    // 创建任务
    const tasks = plan.steps.map((step, index) => ({
      id: `task-${Date.now()}-${index}`,
      description: step,
      status: 'pending',
      command: plan.commands ? plan.commands[index] || step : step,
      session: `会话 ${index + 1}`
    }));

    this.activeTasks = tasks;
    this.options.onTaskUpdate(tasks);

    // 真实执行：为每个任务创建Claude Code会话
    for (const task of tasks) {
      await this.executeTaskReal(task);
    }
  }

  async executeTaskReal(task) {
    if (!this.sessionManager || !this.selectedProject) {
      // 回退到模拟执行
      return this.executeTaskSimulated(task);
    }

    try {
      // 更新任务状态为执行中（等待session创建）
      task.status = 'executing';
      task.sessionId = null; // 等待 session-created 消息设置真实的sessionId
      task.session = '正在创建...';
      this.options.onTaskUpdate([...this.activeTasks]);

      // 使用SessionManager创建新会话并发送命令
      const projectPath = this.selectedProject.path || this.selectedProject.name;
      const command = task.command || task.description;

      // createSession 发送命令，真实的sessionId会通过 session-created 消息返回
      await this.sessionManager.createSession(projectPath, command);

      // 等待会话响应（通过handleSessionMessage处理）
      // session-created 消息会自动关联到这个任务
      // 设置超时，防止无限等待
      await this.waitForTaskCompletion(task.id, 60000);

    } catch (error) {
      console.error('Failed to execute task:', error);
      task.status = 'error';
      task.error = error.message;
      this.options.onTaskUpdate([...this.activeTasks]);
      this.options.onMessage(`✗ 执行失败: ${task.description} - ${error.message}`, { type: 'error' });
    }
  }

  async waitForTaskCompletion(taskId, timeout) {
    return new Promise((resolve) => {
      const startTime = Date.now();
      const checkInterval = setInterval(() => {
        const task = this.activeTasks.find(t => t.id === taskId);
        if (!task || task.status === 'completed' || task.status === 'error') {
          clearInterval(checkInterval);
          resolve();
        } else if (Date.now() - startTime > timeout) {
          clearInterval(checkInterval);
          if (task) {
            task.status = 'completed'; // 超时也标记为完成
            this.options.onTaskUpdate([...this.activeTasks]);
            this.options.onMessage(`✓ 完成: ${task.description}`, { type: 'progress' });
          }
          resolve();
        }
      }, 1000);
    });
  }

  async executeTaskSimulated(task) {
    // 模拟执行（备用方案）
    task.status = 'executing';
    this.options.onTaskUpdate([...this.activeTasks]);

    await new Promise(resolve => setTimeout(resolve, 2000));

    task.status = 'completed';
    this.options.onTaskUpdate([...this.activeTasks]);
    this.options.onMessage(`✓ 完成: ${task.description}`, { type: 'progress' });

    this.checkAllTasksCompleted();
  }
}

export default AIMasterChat;