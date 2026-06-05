import { Bell, Check, RefreshCw, Send, Wifi, WifiOff, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('DingTalkSettings');

interface DingTalkEvents {
  permission_request: boolean;
  session_completed: boolean;
  session_error: boolean;
}

interface DingTalkStreamEvents {
  session_completed: boolean;
  session_error: boolean;
  permission_request: boolean;
  permission_card: boolean;
}

interface DingTalkConfig {
  enabled: boolean;
  webhook_url: string;
  has_secret: boolean;
  events: DingTalkEvents;
}

interface StreamConfig {
  app_key: string;
  has_app_secret: boolean;
  stream_enabled: boolean;
  connected: boolean;
  card_template_id: string;
  events: DingTalkStreamEvents;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
type TestStatus = 'idle' | 'sending' | 'success' | 'error';

const DingTalkSettings: React.FC = () => {
  const { t } = useTranslation('settings');

  // Webhook settings state
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEnabled, setWebhookEnabled] = useState(false);
  const [secret, setSecret] = useState('');
  const [hasExistingSecret, setHasExistingSecret] = useState(false);
  const [events, setEvents] = useState<DingTalkEvents>({
    permission_request: true,
    session_completed: true,
    session_error: true,
  });
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [testStatus, setTestStatus] = useState<TestStatus>('idle');
  const [testError, setTestError] = useState('');

  // Stream settings state
  const [appKey, setAppKey] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [hasExistingAppSecret, setHasExistingAppSecret] = useState(false);
  const [cardTemplateId, setCardTemplateId] = useState('');
  const [streamEnabled, setStreamEnabled] = useState(false);
  const [streamConnected, setStreamConnected] = useState(false);
  const [streamEvents, setStreamEvents] = useState<DingTalkStreamEvents>({
    session_completed: true,
    session_error: true,
    permission_request: false,
    permission_card: true,
  });
  const [streamSaveStatus, setStreamSaveStatus] = useState<SaveStatus>('idle');
  const [streamTestStatus, setStreamTestStatus] = useState<TestStatus>('idle');
  const [streamTestError, setStreamTestError] = useState('');

  const loadConfig = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/settings/dingtalk');
      if (response.ok) {
        const config: DingTalkConfig = await response.json();
        setWebhookUrl(config.webhook_url || '');
        setWebhookEnabled(config.enabled);
        setHasExistingSecret(config.has_secret);
        setEvents(config.events);
      }
    } catch {
      log.error('failed to load DingTalk config');
    }
  }, []);

  const loadStreamConfig = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/settings/dingtalk/stream');
      if (response.ok) {
        const config: StreamConfig = await response.json();
        setAppKey(config.app_key || '');
        setHasExistingAppSecret(config.has_app_secret);
        setCardTemplateId(config.card_template_id || '');
        setStreamEnabled(config.stream_enabled);
        setStreamConnected(config.connected);
        if (config.events) {
          setStreamEvents(config.events);
        }
      }
    } catch {
      log.error('Failed to load DingTalk Stream config');
    }
  }, []);

  useEffect(() => {
    loadConfig();
    loadStreamConfig();
  }, [loadConfig, loadStreamConfig]);

  const handleSave = useCallback(async () => {
    setSaveStatus('saving');
    try {
      const body: Record<string, unknown> = {
        webhook_url: webhookUrl,
        events,
      };
      // Only send secret if user typed a new one
      if (secret) {
        body.secret = secret;
      }

      const response = await authenticatedFetch('/api/settings/dingtalk', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (response.ok) {
        setSaveStatus('saved');
        if (secret) {
          setHasExistingSecret(true);
          setSecret('');
        }
        setTimeout(() => setSaveStatus('idle'), 2000);
      } else {
        setSaveStatus('error');
        setTimeout(() => setSaveStatus('idle'), 3000);
      }
    } catch {
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
    }
  }, [webhookUrl, secret, events]);

  const handleTest = useCallback(async () => {
    setTestStatus('sending');
    setTestError('');
    try {
      // Send current form values so test works even before saving
      const body: Record<string, string> = { webhook_url: webhookUrl };
      if (secret) {
        body.secret = secret;
      }
      const response = await authenticatedFetch('/api/settings/dingtalk/test', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (response.ok) {
        setTestStatus('success');
        setTimeout(() => setTestStatus('idle'), 3000);
      } else {
        const data = await response.json();
        setTestStatus('error');
        setTestError((data as { error?: string }).error || 'Failed to send test notification');
        setTimeout(() => setTestStatus('idle'), 5000);
      }
    } catch {
      setTestStatus('error');
      setTestError('Network error');
      setTimeout(() => setTestStatus('idle'), 5000);
    }
  }, [webhookUrl, secret]);

  const toggleEvent = useCallback((key: keyof DingTalkEvents) => {
    setEvents((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const toggleStreamEvent = useCallback((key: keyof DingTalkStreamEvents) => {
    setStreamEvents((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleWebhookToggle = useCallback(async () => {
    const newEnabled = !webhookEnabled;
    try {
      const response = await authenticatedFetch('/api/settings/dingtalk/enabled', {
        method: 'PATCH',
        body: JSON.stringify({ enabled: newEnabled }),
      });

      if (response.ok) {
        setWebhookEnabled(newEnabled);
      }
    } catch {
      log.error('Failed to toggle webhook');
    }
  }, [webhookEnabled]);

  // Stream handlers
  const handleStreamSave = useCallback(async () => {
    setStreamSaveStatus('saving');
    try {
      const body: Record<string, unknown> = {
        app_key: appKey,
        card_template_id: cardTemplateId || null,
        events: streamEvents,
      };
      if (appSecret) {
        body.app_secret = appSecret;
      }

      const response = await authenticatedFetch('/api/settings/dingtalk/stream', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (response.ok) {
        setStreamSaveStatus('saved');
        if (appSecret) {
          setHasExistingAppSecret(true);
          setAppSecret('');
        }
        setTimeout(() => setStreamSaveStatus('idle'), 2000);
      } else {
        setStreamSaveStatus('error');
        setTimeout(() => setStreamSaveStatus('idle'), 3000);
      }
    } catch {
      setStreamSaveStatus('error');
      setTimeout(() => setStreamSaveStatus('idle'), 3000);
    }
  }, [appKey, appSecret, cardTemplateId, streamEvents]);

  const handleStreamToggle = useCallback(async () => {
    const newEnabled = !streamEnabled;
    try {
      const response = await authenticatedFetch('/api/settings/dingtalk/stream/enabled', {
        method: 'PATCH',
        body: JSON.stringify({ enabled: newEnabled }),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          enabled: boolean;
          connected: boolean;
        };
        setStreamEnabled(data.enabled);
        setStreamConnected(data.connected);
      }
    } catch {
      log.error('Failed to toggle stream');
    }
  }, [streamEnabled]);

  const handleStreamTest = useCallback(async () => {
    setStreamTestStatus('sending');
    setStreamTestError('');
    try {
      const body: Record<string, string> = {};
      if (appKey) body.app_key = appKey;
      if (appSecret) body.app_secret = appSecret;

      const response = await authenticatedFetch('/api/settings/dingtalk/stream/test', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (response.ok) {
        setStreamTestStatus('success');
        setStreamConnected(true);
        setTimeout(() => setStreamTestStatus('idle'), 3000);
      } else {
        const data = await response.json();
        setStreamTestStatus('error');
        setStreamTestError((data as { error?: string }).error || 'Stream connection failed');
        setTimeout(() => setStreamTestStatus('idle'), 5000);
      }
    } catch {
      setStreamTestStatus('error');
      setStreamTestError('Network error');
      setTimeout(() => setStreamTestStatus('idle'), 5000);
    }
  }, [appKey, appSecret]);

  const eventDescriptions: Record<keyof DingTalkEvents, { label: string; description: string }> = {
    permission_request: {
      label: t('dingtalk.events.permissionRequest', 'Permission Requests'),
      description: t(
        'dingtalk.events.permissionRequestDesc',
        'Notify when a session needs approval'
      ),
    },
    session_completed: {
      label: t('dingtalk.events.sessionCompleted', 'Session Completed'),
      description: t('dingtalk.events.sessionCompletedDesc', 'Notify when a session finishes'),
    },
    session_error: {
      label: t('dingtalk.events.sessionError', 'Session Error'),
      description: t(
        'dingtalk.events.sessionErrorDesc',
        'Notify when a session encounters an error'
      ),
    },
  };

  const streamEventDescriptions: Record<
    keyof DingTalkStreamEvents,
    { label: string; description: string }
  > = {
    session_completed: {
      label: t('dingtalk.stream.events.sessionCompleted', '任务完成'),
      description: t('dingtalk.stream.events.sessionCompletedDesc', '会话完成时推送 markdown 通知'),
    },
    session_error: {
      label: t('dingtalk.stream.events.sessionError', '任务出错'),
      description: t('dingtalk.stream.events.sessionErrorDesc', '会话出错时推送 markdown 通知'),
    },
    permission_request: {
      label: t('dingtalk.stream.events.permissionRequest', '权限请求（文本）'),
      description: t(
        'dingtalk.stream.events.permissionRequestDesc',
        '权限请求时推送 markdown 文本通知'
      ),
    },
    permission_card: {
      label: t('dingtalk.stream.events.permissionCard', '权限请求（交互卡片）'),
      description: t('dingtalk.stream.events.permissionCardDesc', '权限请求时推送可点击的交互卡片'),
    },
  };

  return (
    <div className="space-y-6">
      <form onSubmit={(e) => e.preventDefault()} autoComplete="off">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <Bell className="h-5 w-5" />
              {t('dingtalk.title', 'DingTalk Group Robot (Webhook)')}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {t(
                'dingtalk.description',
                'Receive notifications in DingTalk group chats via a custom robot webhook.'
              )}
            </p>
          </div>

          {/* Webhook Enable Toggle */}
          <button
            onClick={handleWebhookToggle}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
              webhookEnabled ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'
            }`}
            role="switch"
            aria-checked={webhookEnabled}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                webhookEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Webhook URL */}
        <div className="space-y-2">
          <label className="block text-sm font-medium text-foreground">
            {t('dingtalk.webhookUrl', 'Webhook URL')}
          </label>
          <input
            type="url"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://oapi.dingtalk.com/robot/send?access_token=..."
            className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-muted-foreground">
            {t(
              'dingtalk.webhookUrlHelp',
              'The webhook URL from your DingTalk group robot settings'
            )}
          </p>
        </div>

        {/* Secret */}
        <div className="space-y-2">
          <label className="block text-sm font-medium text-foreground">
            {t('dingtalk.secret', 'Sign Secret')}
            <span className="ml-1 text-xs text-muted-foreground font-normal">
              ({t('dingtalk.optional', 'optional')})
            </span>
          </label>
          <input
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder={
              hasExistingSecret
                ? t('dingtalk.secretPlaceholderExisting', 'Secret saved - enter new to replace')
                : t('dingtalk.secretPlaceholder', 'Sign secret for webhook security')
            }
            className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-muted-foreground">
            {t('dingtalk.secretHelp', 'Required if your robot has signature verification enabled')}
          </p>
        </div>

        {/* Event Toggles */}
        <div className="space-y-3">
          <label className="block text-sm font-medium text-foreground">
            {t('dingtalk.eventTypes', 'Notification Events')}
          </label>
          {(Object.keys(eventDescriptions) as Array<keyof DingTalkEvents>).map((key) => (
            <label
              key={key}
              className="flex items-center justify-between p-3 rounded-lg bg-accent/50 hover:bg-accent transition-colors cursor-pointer"
            >
              <div>
                <span className="text-sm font-medium text-foreground">
                  {eventDescriptions[key].label}
                </span>
                <p className="text-xs text-muted-foreground">
                  {eventDescriptions[key].description}
                </p>
              </div>
              <input
                type="checkbox"
                checked={events[key]}
                onChange={() => toggleEvent(key)}
                className="h-4 w-4 rounded border-border text-blue-600 focus:ring-blue-500 focus:ring-2"
              />
            </label>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 pt-2">
          <button
            onClick={handleSave}
            disabled={saveStatus === 'saving'}
            className="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 transition-colors flex items-center gap-2"
          >
            {saveStatus === 'saving' ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                {t('dingtalk.saving', 'Saving...')}
              </>
            ) : saveStatus === 'saved' ? (
              <>
                <Check className="h-4 w-4" />
                {t('dingtalk.saved', 'Saved')}
              </>
            ) : saveStatus === 'error' ? (
              <>
                <X className="h-4 w-4" />
                {t('dingtalk.saveError', 'Save Failed')}
              </>
            ) : (
              t('dingtalk.save', 'Save')
            )}
          </button>

          <button
            onClick={handleTest}
            disabled={testStatus === 'sending' || !webhookUrl}
            className="px-4 py-2 text-sm font-medium rounded-md border border-border bg-background hover:bg-accent text-foreground disabled:opacity-50 transition-colors flex items-center gap-2"
          >
            {testStatus === 'sending' ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                {t('dingtalk.sendingTest', 'Sending...')}
              </>
            ) : testStatus === 'success' ? (
              <>
                <Check className="h-4 w-4 text-green-500" />
                {t('dingtalk.testSent', 'Sent!')}
              </>
            ) : testStatus === 'error' ? (
              <>
                <X className="h-4 w-4 text-red-500" />
                {t('dingtalk.testFailed', 'Failed')}
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                {t('dingtalk.sendTest', 'Send Test')}
              </>
            )}
          </button>
        </div>

        {testStatus === 'error' && testError && <p className="text-sm text-red-500">{testError}</p>}
      </form>

      {/* ─── Stream Bidirectional Interaction ─── */}
      <form
        onSubmit={(e) => e.preventDefault()}
        autoComplete="off"
        className="border-t border-border pt-6 mt-6"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
              {streamConnected ? (
                <Wifi className="h-5 w-5 text-green-500" />
              ) : (
                <WifiOff className="h-5 w-5 text-muted-foreground" />
              )}
              {t('dingtalk.stream.title', 'DingTalk Group Robot (Stream)')}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {t(
                'dingtalk.stream.description',
                'Approve permissions and answer questions directly in DingTalk via Stream mode.'
              )}
            </p>
          </div>

          {/* Stream Enable Toggle */}
          <button
            onClick={handleStreamToggle}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              streamEnabled ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'
            }`}
            role="switch"
            aria-checked={streamEnabled}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                streamEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Connection Status */}
        <div className="flex items-center gap-2 mt-3">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              streamConnected ? 'bg-green-500' : 'bg-red-400'
            }`}
          />
          <span className="text-xs text-muted-foreground">
            {streamConnected
              ? t('dingtalk.stream.connected', 'Connected')
              : t('dingtalk.stream.disconnected', 'Disconnected')}
          </span>
        </div>

        {/* AppKey */}
        <div className="space-y-2 mt-4">
          <label className="block text-sm font-medium text-foreground">AppKey</label>
          <input
            type="text"
            value={appKey}
            onChange={(e) => setAppKey(e.target.value)}
            placeholder={t('dingtalk.stream.appKeyPlaceholder', 'Enterprise app AppKey')}
            className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {/* AppSecret */}
        <div className="space-y-2 mt-3">
          <label className="block text-sm font-medium text-foreground">AppSecret</label>
          <input
            type="password"
            autoComplete="off"
            value={appSecret}
            onChange={(e) => setAppSecret(e.target.value)}
            placeholder={
              hasExistingAppSecret
                ? t('dingtalk.stream.appSecretExisting', 'Secret saved - enter new to replace')
                : t('dingtalk.stream.appSecretPlaceholder', 'Enterprise app AppSecret')
            }
            className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-muted-foreground">
            {t(
              'dingtalk.stream.credentialHelp',
              'Get these from the DingTalk developer console for your enterprise app.'
            )}
          </p>
        </div>

        {/* Card Template ID */}
        <div className="space-y-2 mt-3">
          <label className="block text-sm font-medium text-foreground">
            {t('dingtalk.stream.cardTemplateId', 'Card Template ID')}
            <span className="ml-1 text-xs text-muted-foreground font-normal">
              ({t('dingtalk.optional', 'optional')})
            </span>
          </label>
          <input
            type="text"
            value={cardTemplateId}
            onChange={(e) => setCardTemplateId(e.target.value)}
            placeholder={t(
              'dingtalk.stream.cardTemplateIdPlaceholder',
              'Interactive card template ID from DingTalk card platform'
            )}
            className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-muted-foreground">
            {t(
              'dingtalk.stream.cardTemplateIdHelp',
              'Create a card template in the DingTalk card platform, then paste its ID here for interactive notifications.'
            )}
          </p>
        </div>

        {/* Stream Notification Events */}
        <div className="space-y-3 mt-4">
          <label className="block text-sm font-medium text-foreground">
            {t('dingtalk.stream.eventsTitle', '通知事件类型')}
          </label>
          {(Object.keys(streamEventDescriptions) as Array<keyof DingTalkStreamEvents>).map(
            (key) => (
              <label
                key={key}
                className="flex items-center justify-between p-3 rounded-lg bg-accent/50 hover:bg-accent transition-colors cursor-pointer"
              >
                <div>
                  <span className="text-sm font-medium text-foreground">
                    {streamEventDescriptions[key].label}
                  </span>
                  <p className="text-xs text-muted-foreground">
                    {streamEventDescriptions[key].description}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={streamEvents[key]}
                  onChange={() => toggleStreamEvent(key)}
                  className="h-4 w-4 rounded border-border text-blue-600 focus:ring-blue-500 focus:ring-2"
                />
              </label>
            )
          )}
          {streamEvents.permission_request && streamEvents.permission_card && (
            <p className="text-xs text-muted-foreground">
              {t(
                'dingtalk.stream.permissionDualNote',
                '你将同时收到一条 markdown 文本和一张交互卡片（两条独立消息）。'
              )}
            </p>
          )}
        </div>

        {/* Stream Action Buttons */}
        <div className="flex items-center gap-3 pt-3">
          <button
            onClick={handleStreamSave}
            disabled={streamSaveStatus === 'saving'}
            className="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 transition-colors flex items-center gap-2"
          >
            {streamSaveStatus === 'saving' ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                {t('dingtalk.saving', 'Saving...')}
              </>
            ) : streamSaveStatus === 'saved' ? (
              <>
                <Check className="h-4 w-4" />
                {t('dingtalk.saved', 'Saved')}
              </>
            ) : streamSaveStatus === 'error' ? (
              <>
                <X className="h-4 w-4" />
                {t('dingtalk.saveError', 'Save Failed')}
              </>
            ) : (
              t('dingtalk.save', 'Save')
            )}
          </button>

          <button
            onClick={handleStreamTest}
            disabled={streamTestStatus === 'sending' || (!appKey && !hasExistingAppSecret)}
            className="px-4 py-2 text-sm font-medium rounded-md border border-border bg-background hover:bg-accent text-foreground disabled:opacity-50 transition-colors flex items-center gap-2"
          >
            {streamTestStatus === 'sending' ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                {t('dingtalk.stream.testing', 'Testing...')}
              </>
            ) : streamTestStatus === 'success' ? (
              <>
                <Check className="h-4 w-4 text-green-500" />
                {t('dingtalk.stream.testSuccess', 'Connected!')}
              </>
            ) : streamTestStatus === 'error' ? (
              <>
                <X className="h-4 w-4 text-red-500" />
                {t('dingtalk.stream.testFailed', 'Failed')}
              </>
            ) : (
              <>
                <Wifi className="h-4 w-4" />
                {t('dingtalk.stream.testConnection', 'Test Connection')}
              </>
            )}
          </button>
        </div>

        {streamTestStatus === 'error' && streamTestError && (
          <p className="text-sm text-red-500 mt-2">{streamTestError}</p>
        )}
      </form>
    </div>
  );
};

export default DingTalkSettings;
