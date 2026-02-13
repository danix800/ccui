import { Key, Copy, Check, Github } from 'lucide-react';
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/button';
import { authenticatedFetch } from '../../../utils/api';

import { KeyManagementSection } from './KeyManagementSection';

import type { APIKey } from '../../../../shared/models';
import type { UserCredentialViewModel } from '../../../../shared/models/core/settings.js';

function ApiKeysSettings() {
  const { t } = useTranslation('settings');
  const [apiKeys, setApiKeys] = useState<APIKey[]>([]);
  const [githubTokens, setGithubTokens] = useState<UserCredentialViewModel[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<APIKey | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | number | null>(null);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);

      // Fetch API keys
      const apiKeysRes = await authenticatedFetch('/api/settings/api-keys');
      const apiKeysData = await apiKeysRes.json();
      setApiKeys(apiKeysData.apiKeys || []);

      // Fetch GitHub tokens
      const githubRes = await authenticatedFetch('/api/settings/credentials?type=github_token');
      const githubData = await githubRes.json();
      setGithubTokens(githubData.credentials || []);
    } catch (error) {
      console.error('Error fetching settings:', error);
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string, id: string | number) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  if (loading) {
    return <div className="text-muted-foreground">{t('apiKeys.loading')}</div>;
  }

  // Configuration objects for each key management section
  const apiKeyConfig = {
    keyType: 'api-keys' as const,
    addButtonText: t('apiKeys.newButton'),
    deleteConfirmMessage: t('apiKeys.confirmDelete'),
    createdText: t('apiKeys.list.created'),
    lastUsedText: t('apiKeys.list.lastUsed'),
    activeText: t('apiKeys.status.active'),
    inactiveText: t('apiKeys.status.inactive'),
    getDisplayName: (key: { key_name: string }) => key.key_name,
    getDisplayValue: (key: { api_key: string }) => key.api_key,
    onKeyCreated: (result: { apiKey: APIKey }) => setNewlyCreatedKey(result.apiKey),
    form: {
      namePlaceholder: t('apiKeys.form.placeholder'),
      submitText: t('apiKeys.form.createButton'),
      cancelText: t('apiKeys.form.cancelButton'),
      loadingText: t('apiKeys.form.creating', { defaultValue: 'Creating...' }),
      requiresValue: false,
    },
  };

  const githubTokenConfig = {
    keyType: 'credentials' as const,
    credentialType: 'github_token',
    addButtonText: t('apiKeys.github.addButton'),
    deleteConfirmMessage: t('apiKeys.github.confirmDelete'),
    createdText: t('apiKeys.github.added'),
    activeText: t('apiKeys.status.active'),
    inactiveText: t('apiKeys.status.inactive'),
    getDisplayName: (token: { credential_name: string }) => token.credential_name,
    form: {
      namePlaceholder: t('apiKeys.github.form.namePlaceholder'),
      valuePlaceholder: t('apiKeys.github.form.tokenPlaceholder'),
      submitText: t('apiKeys.github.form.addButton'),
      cancelText: t('apiKeys.github.form.cancelButton'),
      loadingText: t('apiKeys.github.form.adding', { defaultValue: 'Adding...' }),
      requiresValue: true,
    },
  };

  return (
    <div className="space-y-8">
      {/* New API Key Alert */}
      {newlyCreatedKey && (
        <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-lg">
          <h4 className="font-semibold text-yellow-500 mb-2">{t('apiKeys.newKey.alertTitle')}</h4>
          <p className="text-sm text-muted-foreground mb-3">{t('apiKeys.newKey.alertMessage')}</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 bg-background/50 rounded font-mono text-sm break-all">
              {newlyCreatedKey.api_key as string}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => copyToClipboard(newlyCreatedKey.api_key as string, 'new')}
            >
              {copiedKey === 'new' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="mt-3"
            onClick={() => setNewlyCreatedKey(null)}
          >
            {t('apiKeys.newKey.iveSavedIt')}
          </Button>
        </div>
      )}

      {/* API Keys Section */}
      <KeyManagementSection
        title={t('apiKeys.title')}
        description={t('apiKeys.description')}
        icon={Key}
        items={
          apiKeys as unknown as {
            id: string | number;
            is_active: boolean;
            created_at: string;
            last_used?: string;
          }[]
        }
        emptyMessage={t('apiKeys.empty')}
        config={
          apiKeyConfig as unknown as {
            keyType: 'api-keys' | 'credentials';
            addButtonText: string;
            deleteConfirmMessage: string;
            createdText: string;
            lastUsedText?: string;
            activeText: string;
            inactiveText: string;
            getDisplayName: (item: {
              id: string | number;
              is_active: boolean;
              created_at: string;
              last_used?: string;
            }) => string;
            getDisplayValue?: (item: {
              id: string | number;
              is_active: boolean;
              created_at: string;
              last_used?: string;
            }) => string | null;
            form: unknown;
          }
        }
        onRefresh={fetchData}
        t={t}
      />

      {/* GitHub Tokens Section */}
      <KeyManagementSection
        title={t('apiKeys.github.title')}
        description={t('apiKeys.github.description')}
        icon={Github}
        items={
          githubTokens as unknown as {
            id: string | number;
            is_active: boolean;
            created_at: string;
            last_used?: string;
          }[]
        }
        emptyMessage={t('apiKeys.github.empty')}
        config={
          githubTokenConfig as unknown as {
            keyType: 'api-keys' | 'credentials';
            addButtonText: string;
            deleteConfirmMessage: string;
            createdText: string;
            lastUsedText?: string;
            activeText: string;
            inactiveText: string;
            getDisplayName: (item: {
              id: string | number;
              is_active: boolean;
              created_at: string;
              last_used?: string;
            }) => string;
            getDisplayValue?: (item: {
              id: string | number;
              is_active: boolean;
              created_at: string;
              last_used?: string;
            }) => string | null;
            form: unknown;
          }
        }
        onRefresh={fetchData}
        t={t}
      />

      {/* Documentation Link */}
      <div className="p-4 bg-muted/50 rounded-lg">
        <h4 className="font-semibold mb-2">{t('apiKeys.documentation.title')}</h4>
        <p className="text-sm text-muted-foreground mb-3">
          {t('apiKeys.documentation.description')}
        </p>
        <a
          href="/EXTERNAL_API.md"
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-primary hover:underline"
        >
          {t('apiKeys.documentation.viewLink')}
        </a>
      </div>
    </div>
  );
}

export default ApiKeysSettings;
