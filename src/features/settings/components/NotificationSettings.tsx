import { Bell, Radio } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { authenticatedFetch } from '@/utils/api';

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
  const [ntfyEnabled, setNtfyEnabled] = useState(false);
  const [ntfyConfigured, setNtfyConfigured] = useState(false);
  const [dingTalkEnabled, setDingTalkEnabled] = useState(false);
  const [dingTalkConfigured, setDingTalkConfigured] = useState(false);
  const [dingTalkStreamEnabled, setDingTalkStreamEnabled] = useState(false);
  const [dingTalkStreamConfigured, setDingTalkStreamConfigured] = useState(false);

  useEffect(() => {
    authenticatedFetch('/api/settings/ntfy')
      .then((res) => {
        if (res.ok) return res.json();
        return null;
      })
      .then((data) => {
        if (data) {
          setNtfyEnabled(!!data.enabled);
          setNtfyConfigured(!!data.topic);
        }
      })
      .catch(() => {});

    authenticatedFetch('/api/settings/dingtalk')
      .then((res) => {
        if (res.ok) return res.json();
        return null;
      })
      .then((data) => {
        if (data) {
          setDingTalkEnabled(!!data.enabled);
          setDingTalkConfigured(!!data.webhook_url);
        }
      })
      .catch(() => {});

    authenticatedFetch('/api/settings/dingtalk/stream')
      .then((res) => {
        if (res.ok) return res.json();
        return null;
      })
      .then((data) => {
        if (data) {
          setDingTalkStreamEnabled(!!data.stream_enabled);
          setDingTalkStreamConfigured(!!data.app_key);
        }
      })
      .catch(() => {});
  }, []);

  const handleNtfyToggle = useCallback((enabled: boolean) => {
    setNtfyEnabled(enabled);
    authenticatedFetch('/api/settings/ntfy/enabled', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }).catch(() => {
      setNtfyEnabled(!enabled);
    });
  }, []);

  const handleDingTalkToggle = useCallback((enabled: boolean) => {
    setDingTalkEnabled(enabled);
    authenticatedFetch('/api/settings/dingtalk/enabled', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }).catch(() => {
      setDingTalkEnabled(!enabled);
    });
  }, []);

  const handleDingTalkStreamToggle = useCallback((enabled: boolean) => {
    setDingTalkStreamEnabled(enabled);
    authenticatedFetch('/api/settings/dingtalk/stream/enabled', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }).catch(() => {
      setDingTalkStreamEnabled(!enabled);
    });
  }, []);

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

      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
            <Radio className="h-4 w-4 text-gray-600 dark:text-gray-400" />
            {t('quickSettings.ntfyNotifications', 'ntfy Push')}
          </span>
          <input
            type="checkbox"
            checked={ntfyEnabled}
            disabled={!ntfyConfigured}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              handleNtfyToggle(e.target.checked)
            }
            className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600 disabled:opacity-50"
          />
        </label>
        {!ntfyConfigured && (
          <p className="text-xs text-muted-foreground mt-2">
            {t('quickSettings.ntfyNotConfigured', 'Configure in Settings → Notifications')}
          </p>
        )}
      </div>

      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
            <Radio className="h-4 w-4 text-gray-600 dark:text-gray-400" />
            {t('quickSettings.dingTalkWebhookNotifications', 'DingTalk (Webhook)')}
          </span>
          <input
            type="checkbox"
            checked={dingTalkEnabled}
            disabled={!dingTalkConfigured}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              handleDingTalkToggle(e.target.checked)
            }
            className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600 disabled:opacity-50"
          />
        </label>
        {!dingTalkConfigured && (
          <p className="text-xs text-muted-foreground mt-2">
            {t('quickSettings.dingTalkNotConfigured', 'Configure in Settings → Notifications')}
          </p>
        )}
      </div>

      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
            <Radio className="h-4 w-4 text-gray-600 dark:text-gray-400" />
            {t('quickSettings.dingTalkStreamNotifications', 'DingTalk (Stream)')}
          </span>
          <input
            type="checkbox"
            checked={dingTalkStreamEnabled}
            disabled={!dingTalkStreamConfigured}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              handleDingTalkStreamToggle(e.target.checked)
            }
            className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600 disabled:opacity-50"
          />
        </label>
        {!dingTalkStreamConfigured && (
          <p className="text-xs text-muted-foreground mt-2">
            {t('quickSettings.dingTalkNotConfigured', 'Configure in Settings → Notifications')}
          </p>
        )}
      </div>
    </div>
  );
};

export default NotificationSettings;
