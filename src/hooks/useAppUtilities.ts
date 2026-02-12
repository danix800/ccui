/**
 * Application utility hooks consolidation
 * Contains: useDocumentTitle, useDeviceDetection, useBrowserNotification, useVersionCheck, useLoadingProgress
 */

import { useState, useEffect, useRef, useCallback } from 'react';

import { version } from '../../package.json';

import type { Session } from '../types/components';

// Session status constants (matching backend)
const SESSION_STATUS = {
  RUNNING: 'running',
  WAITING_INPUT: 'waiting_input',
  COMPLETED: 'completed',
  FAILED: 'failed',
  IDLE: 'idle',
} as const;

// Type definitions
interface LoadingProgress {
  phase?: string;
  [key: string]: unknown;
}

interface SessionStatusInfo {
  status?: string;
  lastUserInput?: string;
  [key: string]: unknown;
}

interface ReleaseInfo {
  title: string;
  body: string;
  htmlUrl: string;
  publishedAt: string;
}

interface TaskInfo {
  sessionId: string;
  input: string;
}

interface UseDocumentTitleParams {
  selectedSession: Session | null;
  sessionStatuses: Record<string, SessionStatusInfo> | null;
}

interface UseBrowserNotificationParams {
  selectedSession: Session | null;
  sessionStatuses: Record<string, SessionStatusInfo> | null;
  enabled?: boolean;
}

// ============================================================
// useLoadingProgress
// ============================================================

/**
 * Custom hook for managing loading progress state with automatic cleanup
 * Handles progress updates and automatically clears progress after completion
 */
export const useLoadingProgress = () => {
  const [loadingProgress, setLoadingProgress] = useState<LoadingProgress | null>(null);
  const loadingProgressTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const setLoadingProgressWithTimeout = useCallback((progress: LoadingProgress | null) => {
    if (loadingProgressTimeoutRef.current) {
      clearTimeout(loadingProgressTimeoutRef.current);
      loadingProgressTimeoutRef.current = null;
    }

    setLoadingProgress(progress);

    if (progress?.phase === 'complete') {
      loadingProgressTimeoutRef.current = setTimeout(() => {
        setLoadingProgress(null);
        loadingProgressTimeoutRef.current = null;
      }, 500);
    }
  }, []);

  const clearLoadingProgress = useCallback(() => {
    if (loadingProgressTimeoutRef.current) {
      clearTimeout(loadingProgressTimeoutRef.current);
      loadingProgressTimeoutRef.current = null;
    }
    setLoadingProgress(null);
  }, []);

  const isLoading = loadingProgress && loadingProgress.phase !== 'complete';

  useEffect(() => {
    return () => {
      if (loadingProgressTimeoutRef.current) {
        clearTimeout(loadingProgressTimeoutRef.current);
        loadingProgressTimeoutRef.current = null;
      }
    };
  }, []);

  return {
    loadingProgress,
    setLoadingProgressWithTimeout,
    clearLoadingProgress,
    isLoading,
  };
};

// ============================================================
// useDeviceDetection
// ============================================================

/**
 * Hook for detecting device and environment characteristics
 * Handles PWA detection and mobile device detection
 */
export function useDeviceDetection() {
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [isPWA, setIsPWA] = useState<boolean>(false);

  useEffect(() => {
    const checkPWA = () => {
      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone ||
        document.referrer.includes('android-app://');
      setIsPWA(isStandalone);
      // Add passive listener to prevent warning
      document.addEventListener('touchstart', () => {}, { passive: true });

      if (isStandalone) {
        document.documentElement.classList.add('pwa-mode');
        document.body.classList.add('pwa-mode');
      } else {
        document.documentElement.classList.remove('pwa-mode');
        document.body.classList.remove('pwa-mode');
      }
    };

    checkPWA();
    window.matchMedia('(display-mode: standalone)').addEventListener('change', checkPWA);

    return () => {
      window.matchMedia('(display-mode: standalone)').removeEventListener('change', checkPWA);
    };
  }, []);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);

    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  return {
    isMobile,
    isPWA,
  };
}

// ============================================================
// useVersionCheck
// ============================================================

export const useVersionCheck = (owner: string, repo: string) => {
  const [updateAvailable, setUpdateAvailable] = useState<boolean>(false);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [releaseInfo, setReleaseInfo] = useState<ReleaseInfo | null>(null);

  useEffect(() => {
    const checkVersion = async () => {
      try {
        const response = await fetch(
          `https://api.github.com/repos/${owner}/${repo}/releases/latest`
        );
        const data = await response.json();

        if (data.tag_name) {
          const latest = data.tag_name.replace(/^v/, '');
          setLatestVersion(latest);
          setUpdateAvailable(version !== latest);

          setReleaseInfo({
            title: data.name || data.tag_name,
            body: data.body || '',
            htmlUrl: data.html_url || `https://github.com/${owner}/${repo}/releases/latest`,
            publishedAt: data.published_at,
          });
        } else {
          setUpdateAvailable(false);
          setLatestVersion(null);
          setReleaseInfo(null);
        }
      } catch (error) {
        console.error('Version check failed:', error);
        setUpdateAvailable(false);
        setLatestVersion(null);
        setReleaseInfo(null);
      }
    };

    checkVersion();
    const interval = setInterval(checkVersion, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [owner, repo]);

  return { updateAvailable, latestVersion, currentVersion: version, releaseInfo };
};

// ============================================================
// useDocumentTitle
// ============================================================

const statusIndicators: Record<string, string | null> = {
  [SESSION_STATUS.RUNNING]: '🔵',
  [SESSION_STATUS.WAITING_INPUT]: '🟠',
  [SESSION_STATUS.COMPLETED]: '🟢',
  [SESSION_STATUS.FAILED]: '🔴',
  [SESSION_STATUS.IDLE]: null,
};

/**
 * Custom hook to manage browser document title based on global session states.
 */
function useDocumentTitle({ selectedSession, sessionStatuses }: UseDocumentTitleParams) {
  const [rotatingIndex, setRotatingIndex] = useState<number>(0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const baseTitle = 'Claude Code UI';

    const sessionName = selectedSession
      ? selectedSession.__provider === 'cursor'
        ? selectedSession.name || 'Untitled Session'
        : selectedSession.summary || 'New Session'
      : null;

    const activeStatuses: Record<string, number> = {};
    const statusWithInputs: Record<string, TaskInfo[]> = {};
    if (sessionStatuses) {
      Object.entries(sessionStatuses).forEach(([sessionId, sessionInfo]) => {
        const status = sessionInfo?.status;
        if (status && status !== SESSION_STATUS.IDLE) {
          if (!activeStatuses[status]) {
            activeStatuses[status] = 0;
            statusWithInputs[status] = [];
          }
          activeStatuses[status]++;
          if (sessionInfo?.lastUserInput) {
            statusWithInputs[status].push({
              sessionId,
              input: sessionInfo.lastUserInput,
            });
          }
        }
      });
    }

    if (activeStatuses[SESSION_STATUS.WAITING_INPUT]) {
      const waitingTask = statusWithInputs[SESSION_STATUS.WAITING_INPUT]?.[0];
      let title;
      if (waitingTask?.input) {
        const truncatedInput =
          waitingTask.input.length > 30
            ? waitingTask.input.substring(0, 30) + '...'
            : waitingTask.input;
        title = `🟠 等待输入: ${truncatedInput} - ${baseTitle}`;
      } else {
        title = sessionName ? `🟠 ${sessionName} - ${baseTitle}` : `🟠 ${baseTitle}`;
      }
      document.title = title;

      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    const otherStatuses: string[] = [];
    const otherTasks: (TaskInfo | undefined)[] = [];

    if (activeStatuses[SESSION_STATUS.FAILED]) {
      otherStatuses.push(SESSION_STATUS.FAILED);
      otherTasks.push(statusWithInputs[SESSION_STATUS.FAILED]?.[0]);
    }
    if (activeStatuses[SESSION_STATUS.COMPLETED]) {
      otherStatuses.push(SESSION_STATUS.COMPLETED);
      otherTasks.push(statusWithInputs[SESSION_STATUS.COMPLETED]?.[0]);
    }
    if (activeStatuses[SESSION_STATUS.RUNNING]) {
      otherStatuses.push(SESSION_STATUS.RUNNING);
      otherTasks.push(statusWithInputs[SESSION_STATUS.RUNNING]?.[0]);
    }

    if (otherStatuses.length > 0) {
      if (otherStatuses.length > 1 && !intervalRef.current) {
        intervalRef.current = setInterval(() => {
          setRotatingIndex((prev) => (prev + 1) % otherStatuses.length);
        }, 3000);
      }

      const currentIndex = rotatingIndex % otherStatuses.length;
      const currentStatus = otherStatuses[currentIndex];
      const currentTask = otherTasks[currentIndex];
      const indicator = statusIndicators[currentStatus];

      let title;
      if (currentTask?.input) {
        const truncatedInput =
          currentTask.input.length > 30
            ? currentTask.input.substring(0, 30) + '...'
            : currentTask.input;

        let statusText = '';
        if (currentStatus === SESSION_STATUS.RUNNING) {
          statusText = '执行中';
        } else if (currentStatus === SESSION_STATUS.COMPLETED) {
          statusText = '已完成';
        } else if (currentStatus === SESSION_STATUS.FAILED) {
          statusText = '失败';
        }

        title = `${indicator} ${statusText}: ${truncatedInput} - ${baseTitle}`;
      } else {
        title = sessionName
          ? `${indicator} ${sessionName} - ${baseTitle}`
          : `${indicator} ${baseTitle}`;
      }
      document.title = title;
    } else {
      document.title = sessionName ? `${sessionName} - ${baseTitle}` : baseTitle;

      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      document.title = baseTitle;
    };
  }, [selectedSession, sessionStatuses, rotatingIndex]);
}

export default useDocumentTitle;

// ============================================================
// useBrowserNotification
// ============================================================

interface NotificationConfigItem {
  title: string;
  body: string;
  icon: string;
  requiresBackground: boolean;
}

const NOTIFICATION_CONFIG: {
  triggers: Record<string, NotificationConfigItem>;
  cooldownMs: number;
} = {
  triggers: {
    [SESSION_STATUS.WAITING_INPUT]: {
      title: '需要您的输入',
      body: '会话正在等待您的回复',
      icon: '🟠',
      requiresBackground: false,
    },
    [SESSION_STATUS.COMPLETED]: {
      title: '会话已完成',
      body: '任务执行完成',
      icon: '🟢',
      requiresBackground: false,
    },
    [SESSION_STATUS.FAILED]: {
      title: '会话失败',
      body: '任务执行失败，需要您的关注',
      icon: '🔴',
      requiresBackground: false,
    },
  },
  cooldownMs: 5000,
};

/**
 * Custom hook to manage browser notifications based on session state changes.
 */
export function useBrowserNotification({
  selectedSession,
  sessionStatuses,
  enabled = true,
}: UseBrowserNotificationParams) {
  const [permission, setPermission] = useState<NotificationPermission>(
    Notification?.permission || 'default'
  );
  const previousStatusesRef = useRef<Record<string, string | undefined>>({});
  const lastNotificationTimeRef = useRef<Record<string, number>>({});
  const isBackgroundRef = useRef<boolean>(false);

  useEffect(() => {
    const handleVisibilityChange = () => {
      isBackgroundRef.current = document.hidden;
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    handleVisibilityChange();

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const requestPermission = async () => {
      if (!enabled || !('Notification' in window)) {
        return;
      }

      if (Notification.permission === 'default') {
        try {
          const result = await Notification.requestPermission();
          setPermission(result);
        } catch (error) {
          console.error('Failed to request notification permission:', error);
        }
      } else {
        setPermission(Notification.permission);
      }
    };

    requestPermission();
  }, [enabled]);

  useEffect(() => {
    if (!enabled || permission !== 'granted' || !sessionStatuses) {
      return;
    }

    const newPreviousStatuses: Record<string, string | undefined> = {};

    Object.entries(sessionStatuses).forEach(([sessionId, sessionInfo]) => {
      const currentStatus = sessionInfo?.status;
      const previousStatus = previousStatusesRef.current[sessionId];

      newPreviousStatuses[sessionId] = currentStatus;

      if (!currentStatus || currentStatus === previousStatus) {
        return;
      }

      if (currentStatus === SESSION_STATUS.IDLE) {
        return;
      }

      const notificationConfig = NOTIFICATION_CONFIG.triggers[currentStatus];
      if (!notificationConfig) {
        return;
      }

      if (notificationConfig.requiresBackground && !isBackgroundRef.current) {
        return;
      }

      const lastNotificationTime = lastNotificationTimeRef.current[sessionId] || 0;
      const now = Date.now();
      if (now - lastNotificationTime < NOTIFICATION_CONFIG.cooldownMs) {
        return;
      }

      const isCurrentSession =
        selectedSession?.id === sessionId ||
        (selectedSession as Session & { sessionId?: string })?.sessionId === sessionId;
      const sessionName =
        isCurrentSession && selectedSession
          ? selectedSession.__provider === 'cursor'
            ? selectedSession.name || 'Untitled Session'
            : selectedSession.summary || 'New Session'
          : `Session ${sessionId.slice(0, 8)}`;

      const lastUserInput = sessionInfo?.lastUserInput;
      const truncatedInput = lastUserInput
        ? lastUserInput.length > 100
          ? lastUserInput.substring(0, 100) + '...'
          : lastUserInput
        : null;

      let notificationBody = notificationConfig.body;
      if (truncatedInput) {
        notificationBody = `任务: "${truncatedInput}"\n状态: ${notificationConfig.body}`;
      } else {
        notificationBody = `${sessionName}: ${notificationConfig.body}`;
      }

      try {
        const notification = new Notification(
          `${notificationConfig.icon} ${notificationConfig.title}`,
          {
            body: notificationBody,
            icon: '/icon-192x192.png',
            badge: '/icon-192x192.png',
            tag: `session-${sessionId}`,
            requireInteraction:
              currentStatus === SESSION_STATUS.WAITING_INPUT ||
              currentStatus === SESSION_STATUS.FAILED,
            silent: false,
          }
        );

        notification.onclick = () => {
          window.focus();
          notification.close();
        };

        if (
          currentStatus !== SESSION_STATUS.WAITING_INPUT &&
          currentStatus !== SESSION_STATUS.FAILED
        ) {
          setTimeout(() => notification.close(), 10000);
        }

        lastNotificationTimeRef.current[sessionId] = now;
      } catch (error) {
        console.error('[Notification] Failed to show notification:', error);
      }
    });

    previousStatusesRef.current = newPreviousStatuses;
  }, [sessionStatuses, selectedSession, enabled, permission]);

  return {
    permission,
    isSupported: 'Notification' in window,
    requestPermission: async () => {
      if ('Notification' in window && Notification.permission === 'default') {
        const result = await Notification.requestPermission();
        setPermission(result);
        return result;
      }
      return permission;
    },
  };
}
