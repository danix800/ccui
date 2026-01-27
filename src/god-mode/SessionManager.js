/**
 * Session Manager for AI Master
 * 管理会话的创建、监控和控制
 */

import { authenticatedFetch } from '../utils/api';
import { getWebSocketConnection } from '../utils/websocket';

export class SessionManager {
  constructor() {
    this.activeSessions = new Map(); // sessionId -> session info
    this.sessionMonitors = new Map(); // sessionId -> monitor interval
    this.wsConnection = null;
    this.messageHandlers = new Set();
  }

  /**
   * 初始化WebSocket连接
   */
  async initialize() {
    this.wsConnection = await getWebSocketConnection();

    // 监听WebSocket消息
    if (this.wsConnection) {
      this.wsConnection.onMessage((message) => {
        this.handleWebSocketMessage(message);
      });
    }
  }

  /**
   * 获取所有项目
   */
  async getProjects() {
    try {
      const response = await authenticatedFetch('/api/projects');
      if (!response.ok) throw new Error('Failed to fetch projects');
      const data = await response.json();
      return data.projects || [];
    } catch (error) {
      console.error('Error fetching projects:', error);
      return [];
    }
  }

  /**
   * 获取项目的会话列表
   */
  async getProjectSessions(projectName, limit = 20, offset = 0) {
    try {
      const response = await authenticatedFetch(
        `/api/projects/${projectName}/sessions?limit=${limit}&offset=${offset}`
      );
      if (!response.ok) throw new Error('Failed to fetch sessions');
      const data = await response.json();
      return data.sessions || [];
    } catch (error) {
      console.error('Error fetching sessions:', error);
      return [];
    }
  }

  /**
   * 获取活跃会话状态
   */
  async getActiveSessions() {
    try {
      const response = await authenticatedFetch('/api/active-sessions');
      if (!response.ok) throw new Error('Failed to fetch active sessions');
      const data = await response.json();
      return data.sessions || [];
    } catch (error) {
      console.error('Error fetching active sessions:', error);
      return [];
    }
  }

  /**
   * 在指定项目中创建新会话
   */
  async createSession(projectName, initialMessage) {
    try {
      // 发送消息到WebSocket，这会自动创建新会话
      const sessionId = `new-session-${Date.now()}`;

      this.sendCommand({
        type: 'claude-command',
        command: initialMessage,
        options: {
          projectPath: projectName,
          sessionId: null, // null表示新会话
          resume: false,
          model: 'claude-3-5-sonnet-latest',
          toolsSettings: {
            allowedTools: [],
            disallowedTools: [],
            skipPermissions: false
          }
        }
      });

      // 添加到活跃会话
      this.activeSessions.set(sessionId, {
        projectName,
        status: 'initializing',
        startTime: Date.now()
      });

      return sessionId;
    } catch (error) {
      console.error('Error creating session:', error);
      throw error;
    }
  }

  /**
   * 继续现有会话
   */
  async continueSession(projectName, sessionId, message) {
    try {
      this.sendCommand({
        type: 'claude-command',
        command: message,
        options: {
          projectPath: projectName,
          sessionId: sessionId,
          resume: true,
          model: 'claude-3-5-sonnet-latest',
          toolsSettings: {
            allowedTools: [],
            disallowedTools: [],
            skipPermissions: false
          }
        }
      });

      // 更新会话状态
      this.activeSessions.set(sessionId, {
        projectName,
        status: 'active',
        lastActivity: Date.now()
      });

      return sessionId;
    } catch (error) {
      console.error('Error continuing session:', error);
      throw error;
    }
  }

  /**
   * 发送命令到WebSocket
   */
  sendCommand(command) {
    if (!this.wsConnection) {
      throw new Error('WebSocket connection not initialized');
    }

    // 通过WebSocket发送消息
    if (this.wsConnection.send) {
      this.wsConnection.send(JSON.stringify(command));
    } else if (this.wsConnection.sendMessage) {
      this.wsConnection.sendMessage(command);
    }
  }

  /**
   * 处理WebSocket消息
   */
  handleWebSocketMessage(event) {
    try {
      // 从WebSocket事件中提取消息数据
      const messageData = event.data || event;
      const data = typeof messageData === 'string' ? JSON.parse(messageData) : messageData;

      console.log('[SessionManager] Received message:', data.type, data.sessionId);

      // 通知所有消息处理器
      this.messageHandlers.forEach(handler => {
        try {
          handler(data);
        } catch (error) {
          console.error('Error in message handler:', error);
        }
      });

      // 更新会话状态
      if (data.sessionId) {
        const session = this.activeSessions.get(data.sessionId);
        if (session) {
          session.lastActivity = Date.now();

          if (data.type === 'status') {
            session.status = data.status;
          } else if (data.type === 'claude-complete' || data.type === 'complete') {
            session.status = 'completed';
          } else if (data.type === 'error') {
            session.status = 'error';
            session.error = data.error;
          }
        }
      }
    } catch (error) {
      console.error('Error handling WebSocket message:', error);
    }
  }

  /**
   * 添加消息处理器
   */
  addMessageHandler(handler) {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  /**
   * 开始监控会话
   */
  startMonitoring(sessionId, callback) {
    if (this.sessionMonitors.has(sessionId)) {
      return; // 已经在监控
    }

    const interval = setInterval(async () => {
      const session = this.activeSessions.get(sessionId);
      if (!session) {
        this.stopMonitoring(sessionId);
        return;
      }

      // 获取最新状态
      const activeSessions = await this.getActiveSessions();
      const currentSession = activeSessions.find(s => s.id === sessionId);

      if (currentSession) {
        session.status = currentSession.status;
        session.progress = currentSession.progress;
        callback(currentSession);
      } else if (Date.now() - session.lastActivity > 60000) {
        // 超过1分钟没有活动，认为会话已结束
        session.status = 'completed';
        this.stopMonitoring(sessionId);
      }
    }, 2000); // 每2秒检查一次

    this.sessionMonitors.set(sessionId, interval);
  }

  /**
   * 停止监控会话
   */
  stopMonitoring(sessionId) {
    const interval = this.sessionMonitors.get(sessionId);
    if (interval) {
      clearInterval(interval);
      this.sessionMonitors.delete(sessionId);
    }
  }

  /**
   * 中断会话
   */
  async abortSession(sessionId) {
    try {
      this.sendCommand({
        type: 'abort-session',
        sessionId: sessionId
      });

      const session = this.activeSessions.get(sessionId);
      if (session) {
        session.status = 'aborted';
      }

      this.stopMonitoring(sessionId);
      return true;
    } catch (error) {
      console.error('Error aborting session:', error);
      return false;
    }
  }

  /**
   * 清理资源
   */
  cleanup() {
    // 停止所有监控
    this.sessionMonitors.forEach((interval, sessionId) => {
      clearInterval(interval);
    });
    this.sessionMonitors.clear();
    this.activeSessions.clear();
    this.messageHandlers.clear();
  }
}

export default SessionManager;