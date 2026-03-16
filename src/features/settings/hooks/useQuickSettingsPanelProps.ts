/**
 * Hook for organizing QuickSettingsPanel component props
 * Groups settings-related props and callbacks for the quick settings panel
 */

interface UseQuickSettingsPanelPropsParams {
  showQuickSettings: boolean;
  setShowQuickSettings: (show: boolean) => void;
  autoExpandTools: boolean;
  setAutoExpandTools: (expand: boolean) => void;
  showRawParameters: boolean;
  setShowRawParameters: (show: boolean) => void;
  showBashOutput: boolean;
  setShowBashOutput: (show: boolean) => void;
  showThinking: boolean;
  setShowThinking: (show: boolean) => void;
  autoScrollToBottom: boolean;
  setAutoScrollToBottom: (scroll: boolean) => void;
  sendByCtrlEnter: boolean;
  setSendByCtrlEnter: (send: boolean) => void;
  enableNotifications: boolean;
  setEnableNotifications: (enable: boolean) => void;
  notificationPermission: NotificationPermission | null;
  requestPermission: () => void;
  isMobile: boolean;
}

interface QuickSettingsPanelProps {
  isOpen: boolean;
  onToggle: (show: boolean) => void;
  autoExpandTools: boolean;
  onAutoExpandChange: (expand: boolean) => void;
  showRawParameters: boolean;
  onShowRawParametersChange: (show: boolean) => void;
  showBashOutput: boolean;
  onShowBashOutputChange: (show: boolean) => void;
  showThinking: boolean;
  onShowThinkingChange: (show: boolean) => void;
  autoScrollToBottom: boolean;
  onAutoScrollChange: (scroll: boolean) => void;
  sendByCtrlEnter: boolean;
  onSendByCtrlEnterChange: (send: boolean) => void;
  enableNotifications: boolean;
  onEnableNotificationsChange: (enable: boolean) => void;
  notificationPermission: NotificationPermission | null;
  onRequestNotificationPermission: () => void;
  isMobile: boolean;
}

interface UseQuickSettingsPanelPropsReturn {
  quickSettingsPanelProps: QuickSettingsPanelProps;
}

export function useQuickSettingsPanelProps({
  showQuickSettings,
  setShowQuickSettings,
  autoExpandTools,
  setAutoExpandTools,
  showRawParameters,
  setShowRawParameters,
  showBashOutput,
  setShowBashOutput,
  showThinking,
  setShowThinking,
  autoScrollToBottom,
  setAutoScrollToBottom,
  sendByCtrlEnter,
  setSendByCtrlEnter,
  enableNotifications,
  setEnableNotifications,
  notificationPermission,
  requestPermission,
  isMobile,
}: UseQuickSettingsPanelPropsParams): UseQuickSettingsPanelPropsReturn {
  const quickSettingsPanelProps: QuickSettingsPanelProps = {
    isOpen: showQuickSettings,
    onToggle: setShowQuickSettings,
    autoExpandTools,
    onAutoExpandChange: setAutoExpandTools,
    showRawParameters,
    onShowRawParametersChange: setShowRawParameters,
    showBashOutput,
    onShowBashOutputChange: setShowBashOutput,
    showThinking,
    onShowThinkingChange: setShowThinking,
    autoScrollToBottom,
    onAutoScrollChange: setAutoScrollToBottom,
    sendByCtrlEnter,
    onSendByCtrlEnterChange: setSendByCtrlEnter,
    enableNotifications,
    onEnableNotificationsChange: setEnableNotifications,
    notificationPermission,
    onRequestNotificationPermission: requestPermission,
    isMobile,
  };

  return { quickSettingsPanelProps };
}
