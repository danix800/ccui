import React, { useState, useEffect } from 'react';
import { Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DraggableHandle from './settings/DraggableHandle';
import AppearanceSettings from './settings/AppearanceSettings';
import ToolDisplaySettings from './settings/ToolDisplaySettings';
import ViewSettings from './settings/ViewSettings';
import InputSettings from './settings/InputSettings';
import NotificationSettings from './settings/NotificationSettings';
import WhisperSettings from './settings/WhisperSettings';

const QuickSettingsPanel = ({
  isOpen,
  onToggle,
  autoExpandTools,
  onAutoExpandChange,
  showRawParameters,
  onShowRawParametersChange,
  showThinking,
  onShowThinkingChange,
  autoScrollToBottom,
  onAutoScrollChange,
  sendByCtrlEnter,
  onSendByCtrlEnterChange,
  enableNotifications,
  onEnableNotificationsChange,
  notificationPermission,
  onRequestNotificationPermission,
  isMobile
}) => {
  const { t } = useTranslation('settings');
  const [localIsOpen, setLocalIsOpen] = useState(isOpen);

  useEffect(() => {
    setLocalIsOpen(isOpen);
  }, [isOpen]);

  const handleToggle = () => {
    const newState = !localIsOpen;
    setLocalIsOpen(newState);
    onToggle(newState);
  };

  return (
    <>
      {/* Pull Tab - Combined drag handle and toggle button */}
      <DraggableHandle
        isOpen={localIsOpen}
        onToggle={handleToggle}
        isMobile={isMobile}
      />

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
          <div className={`flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-6 bg-background ${isMobile ? 'pb-mobile-nav' : ''}`}>
            {/* Appearance Settings */}
            <AppearanceSettings />

            {/* Tool Display Settings */}
            <ToolDisplaySettings
              autoExpandTools={autoExpandTools}
              onAutoExpandChange={onAutoExpandChange}
              showRawParameters={showRawParameters}
              onShowRawParametersChange={onShowRawParametersChange}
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