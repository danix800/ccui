/**
 * Hook for organizing QuickSettingsPanel component props
 * Groups settings-related props and callbacks for the quick settings panel
 */
export function useQuickSettingsPanelProps({
  showQuickSettings,
  setShowQuickSettings,
  autoExpandTools,
  setAutoExpandTools,
  showRawParameters,
  setShowRawParameters,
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
  isMobile
}) {
  const quickSettingsPanelProps = {
    isOpen: showQuickSettings,
    onToggle: setShowQuickSettings,
    autoExpandTools,
    onAutoExpandChange: setAutoExpandTools,
    showRawParameters,
    onShowRawParametersChange: setShowRawParameters,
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
    isMobile
  };

  return { quickSettingsPanelProps };
}