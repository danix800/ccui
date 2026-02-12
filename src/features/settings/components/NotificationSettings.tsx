import { Bell } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';
interface NotificationSettingsProps {
  enableNotifications?: boolean;
  notificationPermission?: NotificationPermission;
  onEnableNotificationsChange?: (enable: boolean) => void;
  onRequestNotificationPermission?: () => void;
}

const NotificationSettings: React.FC<NotificationSettingsProps> = ({
  enableNotifications,
  onEnableNotificationsChange,
  notificationPermission,
  onRequestNotificationPermission,
}: NotificationSettingsProps) => {
  const { t } = useTranslation('settings');

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
        {t('quickSettings.sections.notifications')}
      </h4>

      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
            <Bell className="h-4 w-4 text-gray-600 dark:text-gray-400" />
            {t('quickSettings.browserNotifications')}
          </span>
          <input
            type="checkbox"
            checked={enableNotifications}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              onEnableNotificationsChange?.(e.target.checked);
              // Request permission when enabled for the first time
              if (
                e.target.checked &&
                notificationPermission === 'default' &&
                onRequestNotificationPermission
              ) {
                onRequestNotificationPermission();
              }
            }}
            className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600"
          />
        </label>
        {notificationPermission === 'denied' && (
          <p className="text-xs text-red-500 dark:text-red-400 mt-2">
            {t('quickSettings.notificationsDenied')}
          </p>
        )}
        {notificationPermission === 'default' && enableNotifications && (
          <button
            onClick={onRequestNotificationPermission}
            className="text-xs text-blue-500 dark:text-blue-400 mt-2 underline hover:text-blue-600 dark:hover:text-blue-300"
          >
            {t('quickSettings.requestPermission')}
          </button>
        )}
      </div>
    </div>
  );
};

export default NotificationSettings;
