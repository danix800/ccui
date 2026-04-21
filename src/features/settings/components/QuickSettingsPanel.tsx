import { Settings2 } from 'lucide-react';
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import AppearanceSettings from '@/features/settings/components/AppearanceSettings';
import DraggableHandle from '@/features/settings/components/DraggableHandle';
import InputSettings from '@/features/settings/components/InputSettings';
import NotificationSettings from '@/features/settings/components/NotificationSettings';
import ToolDisplaySettings from '@/features/settings/components/ToolDisplaySettings';
import ViewSettings from '@/features/settings/components/ViewSettings';
import WhisperSettings from '@/features/settings/components/WhisperSettings';

interface QuickSettingsPanelProps {
  autoExpandTools?: boolean;
  autoScrollToBottom?: boolean;
  enableNotifications?: boolean;
  expandKnowledge?: boolean;
  isMobile?: boolean;
  isOpen: boolean;
  notificationPermission?: NotificationPermission;
  onAutoExpandChange?: (expand: boolean) => void;
  onAutoScrollChange?: (scroll: boolean) => void;
  onEnableNotificationsChange?: (enable: boolean) => void;
  onExpandKnowledgeChange?: (expand: boolean) => void;
  onRequestNotificationPermission?: () => void;
  onSendByCtrlEnterChange?: (send: boolean) => void;
  onShowRawParametersChange?: (show: boolean) => void;
  inputAutoHide?: boolean;
  onInputAutoHideChange?: (v: boolean) => void;
  onShowBashOutputChange?: (show: boolean) => void;
  onShowThinkingChange?: (show: boolean) => void;
  onToggle: (isOpen: boolean) => void;
  sendByCtrlEnter?: boolean;
  showRawParameters?: boolean;
  showBashOutput?: boolean;
  showThinking?: boolean;
}

const QuickSettingsPanel: React.FC<QuickSettingsPanelProps> = ({
  isOpen,
  onToggle,
  autoExpandTools,
  onAutoExpandChange,
  expandKnowledge,
  onExpandKnowledgeChange,
  showRawParameters,
  onShowRawParametersChange,
  showBashOutput,
  onShowBashOutputChange,
  showThinking,
  onShowThinkingChange,
  autoScrollToBottom,
  onAutoScrollChange,
  sendByCtrlEnter,
  onSendByCtrlEnterChange,
  inputAutoHide,
  onInputAutoHideChange,
  enableNotifications,
  onEnableNotificationsChange,
  notificationPermission,
  onRequestNotificationPermission,
  isMobile,
}: QuickSettingsPanelProps) => {
  const { t } = useTranslation('settings');
  const [localIsOpen, setLocalIsOpen] = useState<boolean>(isOpen);

  useEffect(() => {
    setLocalIsOpen(isOpen);
  }, [isOpen]);

  const handleToggle = async (): Promise<void> => {
    const newState = !localIsOpen;
    setLocalIsOpen(newState);
    onToggle(newState);
  };

  return (
    <>
      {/* Pull Tab - Combined drag handle and toggle button */}
      <DraggableHandle isOpen={localIsOpen} onToggle={handleToggle} isMobile={isMobile} />

      {/* Panel */}
      <div
        className={`fixed top-0 right-0 h-full w-64 bg-background border-l border-border shadow-xl transform transition-transform duration-150 ease-out z-40 ${
          localIsOpen ? 'translate-x-0' : 'translate-x-full'
        } ${isMobile ? 'h-screen' : ''}`}
      >
        <div className="h-full flex flex-col">
          {/* Header */}
          <div className="p-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Settings2 className="h-5 w-5 text-gray-600 dark:text-gray-400" />
              {t('quickSettings.title')}
            </h3>
          </div>

          {/* Settings Content */}
          <div
            className={`flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-6 bg-background ${isMobile ? 'pb-mobile-nav' : ''}`}
          >
            {/* Appearance Settings */}
            <AppearanceSettings />

            {/* Tool Display Settings */}
            <ToolDisplaySettings
              autoExpandTools={autoExpandTools}
              onAutoExpandChange={onAutoExpandChange}
              expandKnowledge={expandKnowledge}
              onExpandKnowledgeChange={onExpandKnowledgeChange}
              showRawParameters={showRawParameters}
              onShowRawParametersChange={onShowRawParametersChange}
              showBashOutput={showBashOutput}
              onShowBashOutputChange={onShowBashOutputChange}
              showThinking={showThinking}
              onShowThinkingChange={onShowThinkingChange}
            />

            {/* View Options */}
            <ViewSettings
              autoScrollToBottom={autoScrollToBottom}
              onAutoScrollChange={onAutoScrollChange}
            />

            {/* Input Settings */}
            <InputSettings
              sendByCtrlEnter={sendByCtrlEnter}
              onSendByCtrlEnterChange={onSendByCtrlEnterChange}
              inputAutoHide={inputAutoHide}
              onInputAutoHideChange={onInputAutoHideChange}
            />

            {/* Notification Settings */}
            <NotificationSettings
              enableNotifications={enableNotifications}
              onEnableNotificationsChange={onEnableNotificationsChange}
              notificationPermission={notificationPermission}
              onRequestNotificationPermission={onRequestNotificationPermission}
            />

            {/* Whisper Dictation Settings - HIDDEN */}
            <WhisperSettings />
          </div>
        </div>
      </div>

      {/* Backdrop */}
      {localIsOpen && (
        <div
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-30 transition-opacity duration-150 ease-out"
          onClick={handleToggle}
        />
      )}
    </>
  );
};

export default QuickSettingsPanel;
