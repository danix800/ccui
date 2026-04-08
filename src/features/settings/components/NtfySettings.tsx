import { Bell, RefreshCw, Send, Check, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('NtfySettings');

interface NtfyEvents {
  permission_request: boolean;
  session_completed: boolean;
  session_error: boolean;
}

interface NtfyConfig {
  server_url: string;
  topic: string;
  has_token: boolean;
  events: NtfyEvents;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
type TestStatus = 'idle' | 'sending' | 'success' | 'error';

const NtfySettings: React.FC = () => {
  const { t } = useTranslation('settings');

  const [serverUrl, setServerUrl] = useState('');
  const [topic, setTopic] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [hasExistingToken, setHasExistingToken] = useState(false);
  const [events, setEvents] = useState<NtfyEvents>({
    permission_request: true,
    session_completed: true,
    session_error: true,
  });
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [testStatus, setTestStatus] = useState<TestStatus>('idle');
  const [testError, setTestError] = useState('');

  const loadConfig = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/settings/ntfy');
      if (response.ok) {
        const config: NtfyConfig = await response.json();
        setServerUrl(config.server_url || '');
        setTopic(config.topic || '');
        setHasExistingToken(config.has_token);
        setEvents(config.events);
      }
    } catch {
      log.error('failed to load ntfy config');
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const generateTopic = useCallback(() => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let result = 'ccui-';
    for (let i = 0; i < 12; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setTopic(result);
  }, []);

  const handleSave = useCallback(async () => {
    setSaveStatus('saving');
    try {
      const body: Record<string, unknown> = {
        server_url: serverUrl,
        topic,
        events,
      };
      // Only send auth_token if user typed a new one
      if (authToken) {
        body.auth_token = authToken;
      }

      const response = await authenticatedFetch('/api/settings/ntfy', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (response.ok) {
        setSaveStatus('saved');
        if (authToken) {
          setHasExistingToken(true);
          setAuthToken('');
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
  }, [serverUrl, topic, authToken, events]);

  const handleTest = useCallback(async () => {
    setTestStatus('sending');
    setTestError('');
    try {
      // Send current form values so test works even before saving
      const body: Record<string, string> = {};
      if (topic) body.topic = topic;
      if (serverUrl) body.server_url = serverUrl;
      if (authToken) body.auth_token = authToken;
      const response = await authenticatedFetch('/api/settings/ntfy/test', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (response.ok) {
        setTestStatus('success');
        setTimeout(() => setTestStatus('idle'), 3000);
      } else {
        const data = await response.json();
        setTestStatus('error');
        setTestError(data.error || 'Failed to send test notification');
        setTimeout(() => setTestStatus('idle'), 5000);
      }
    } catch {
      setTestStatus('error');
      setTestError('Network error');
      setTimeout(() => setTestStatus('idle'), 5000);
    }
  }, [topic, serverUrl, authToken]);

  const toggleEvent = useCallback((key: keyof NtfyEvents) => {
    setEvents((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const eventDescriptions: Record<keyof NtfyEvents, { label: string; description: string }> = {
    permission_request: {
      label: t('ntfy.events.permissionRequest', 'Permission Requests'),
      description: t('ntfy.events.permissionRequestDesc', 'Notify when a session needs approval'),
    },
    session_completed: {
      label: t('ntfy.events.sessionCompleted', 'Session Completed'),
      description: t('ntfy.events.sessionCompletedDesc', 'Notify when a session finishes'),
    },
    session_error: {
      label: t('ntfy.events.sessionError', 'Session Error'),
      description: t('ntfy.events.sessionErrorDesc', 'Notify when a session encounters an error'),
    },
  };

  return (
    <form onSubmit={(e) => e.preventDefault()} autoComplete="off" className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <Bell className="h-5 w-5" />
          {t('ntfy.title', 'Push Notifications (ntfy)')}
        </h3>
        <p className="text-sm text-muted-foreground mt-1">
          {t(
            'ntfy.description',
            'Receive push notifications via ntfy when sessions need attention. Works with any ntfy-compatible client.'
          )}
        </p>
      </div>

      {/* Server URL */}
      <div className="space-y-2">
        <label className="block text-sm font-medium text-foreground">
          {t('ntfy.serverUrl', 'Server URL')}
        </label>
        <input
          type="url"
          value={serverUrl}
          onChange={(e) => setServerUrl(e.target.value)}
          placeholder="https://ntfy.sh"
          className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <p className="text-xs text-muted-foreground">
          {t('ntfy.serverUrlHelp', 'Leave empty to use the default ntfy.sh server')}
        </p>
      </div>

      {/* Topic */}
      <div className="space-y-2">
        <label className="block text-sm font-medium text-foreground">
          {t('ntfy.topic', 'Topic')}
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="ccui-xxxxxxxxxxxx"
            className="flex-1 px-3 py-2 text-sm border border-border rounded-md bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={generateTopic}
            className="px-3 py-2 text-sm border border-border rounded-md bg-background hover:bg-accent text-foreground flex items-center gap-1.5 transition-colors"
            title={t('ntfy.generateTopic', 'Generate random topic')}
          >
            <RefreshCw className="h-4 w-4" />
            {t('ntfy.generate', 'Generate')}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            'ntfy.topicHelp',
            'Use a unique, hard-to-guess topic. Anyone with the topic name can read your notifications.'
          )}
        </p>
      </div>

      {/* Auth Token */}
      <div className="space-y-2">
        <label className="block text-sm font-medium text-foreground">
          {t('ntfy.authToken', 'Auth Token')}
          <span className="ml-1 text-xs text-muted-foreground font-normal">
            ({t('ntfy.optional', 'optional')})
          </span>
        </label>
        <input
          type="password"
          autoComplete="off"
          value={authToken}
          onChange={(e) => setAuthToken(e.target.value)}
          placeholder={
            hasExistingToken
              ? t('ntfy.tokenPlaceholderExisting', 'Token saved - enter new to replace')
              : t('ntfy.tokenPlaceholder', 'Bearer token for authentication')
          }
          className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <p className="text-xs text-muted-foreground">
          {t(
            'ntfy.authTokenHelp',
            'Required only for self-hosted ntfy servers with authentication'
          )}
        </p>
      </div>

      {/* Event Toggles */}
      <div className="space-y-3">
        <label className="block text-sm font-medium text-foreground">
          {t('ntfy.eventTypes', 'Notification Events')}
        </label>
        {(Object.keys(eventDescriptions) as Array<keyof NtfyEvents>).map((key) => (
          <label
            key={key}
            className="flex items-center justify-between p-3 rounded-lg bg-accent/50 hover:bg-accent transition-colors cursor-pointer"
          >
            <div>
              <span className="text-sm font-medium text-foreground">
                {eventDescriptions[key].label}
              </span>
              <p className="text-xs text-muted-foreground">{eventDescriptions[key].description}</p>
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
              {t('ntfy.saving', 'Saving...')}
            </>
          ) : saveStatus === 'saved' ? (
            <>
              <Check className="h-4 w-4" />
              {t('ntfy.saved', 'Saved')}
            </>
          ) : saveStatus === 'error' ? (
            <>
              <X className="h-4 w-4" />
              {t('ntfy.saveError', 'Save Failed')}
            </>
          ) : (
            t('ntfy.save', 'Save')
          )}
        </button>

        <button
          onClick={handleTest}
          disabled={testStatus === 'sending' || !topic}
          className="px-4 py-2 text-sm font-medium rounded-md border border-border bg-background hover:bg-accent text-foreground disabled:opacity-50 transition-colors flex items-center gap-2"
        >
          {testStatus === 'sending' ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              {t('ntfy.sendingTest', 'Sending...')}
            </>
          ) : testStatus === 'success' ? (
            <>
              <Check className="h-4 w-4 text-green-500" />
              {t('ntfy.testSent', 'Sent!')}
            </>
          ) : testStatus === 'error' ? (
            <>
              <X className="h-4 w-4 text-red-500" />
              {t('ntfy.testFailed', 'Failed')}
            </>
          ) : (
            <>
              <Send className="h-4 w-4" />
              {t('ntfy.sendTest', 'Send Test')}
            </>
          )}
        </button>
      </div>

      {testStatus === 'error' && testError && <p className="text-sm text-red-500">{testError}</p>}
    </form>
  );
};

export default NtfySettings;
