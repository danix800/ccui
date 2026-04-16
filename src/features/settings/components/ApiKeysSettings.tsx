import { Key, Copy, Check } from 'lucide-react';
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import GithubIcon from '@/components/icons/GithubIcon';
import { Button } from '@/components/ui/button';
import { KeyManagementSection } from '@/features/settings/components/KeyManagementSection';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { isRecord } from '@shared/utils/record';

const log = createLogger('ApiKeysSettings');

import type { APIKeyViewModel, UserCredentialViewModel } from '@shared/models/core/settings';

type CreateApiKeyResult = {
  id: number | bigint;
  keyName: string;
  apiKey: string;
};

type KeyItem = {
  id: string | number;
  is_active: boolean;
  created_at: string;
  last_used?: string;
  key_name?: string;
  api_key?: string;
  credential_name?: string;
};

type KeyConfig = {
  keyType: 'api-keys' | 'credentials';
  credentialType?: string;
  addButtonText: string;
  deleteConfirmMessage: string;
  createdText: string;
  lastUsedText?: string;
  activeText: string;
  inactiveText: string;
  getDisplayName: (item: KeyItem) => string;
  getDisplayValue?: (item: KeyItem) => string | null;
  onKeyCreated?: (result: unknown) => void;
  form: unknown;
};

const extractCreateApiKeyResult = (result: unknown): CreateApiKeyResult | null => {
  if (!isRecord(result)) return null;
  const apiKey = result.apiKey;
  if (!isRecord(apiKey)) return null;

  const id = apiKey.id;
  const keyName = apiKey.keyName;
  const apiKeyValue = apiKey.apiKey;

  if (typeof apiKeyValue !== 'string') return null;
  if (typeof keyName !== 'string') return null;
  if (typeof id !== 'number' && typeof id !== 'bigint') return null;

  return { id, keyName, apiKey: apiKeyValue };
};

function ApiKeysSettings() {
  const { t } = useTranslation('settings');
  const [apiKeys, setApiKeys] = useState<APIKeyViewModel[]>([]);
  const [githubTokens, setGithubTokens] = useState<UserCredentialViewModel[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<CreateApiKeyResult | null>(null);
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
      log.error('failed to fetch settings', { err: error });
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

  const apiKeyItems: KeyItem[] = apiKeys.map((key) => ({
    id: key.id,
    is_active: key.isActive,
    created_at: key.createdAt,
    last_used: key.lastUsed ?? undefined,
    key_name: key.name,
    api_key: key.maskedKey,
  }));

  const githubTokenItems: KeyItem[] = githubTokens.map((credential) => ({
    id: credential.id,
    is_active: credential.isActive,
    created_at: credential.createdAt,
    last_used: credential.lastUsed ?? undefined,
    credential_name: credential.credential_name ?? credential.name,
  }));

  // Configuration objects for each key management section
  const apiKeyConfig: KeyConfig = {
    keyType: 'api-keys' as const,
    addButtonText: t('apiKeys.newButton'),
    deleteConfirmMessage: t('apiKeys.confirmDelete'),
    createdText: t('apiKeys.list.created'),
    lastUsedText: t('apiKeys.list.lastUsed'),
    activeText: t('apiKeys.status.active'),
    inactiveText: t('apiKeys.status.inactive'),
    getDisplayName: (key) => (typeof key.key_name === 'string' ? key.key_name : ''),
    getDisplayValue: (key) => (typeof key.api_key === 'string' ? key.api_key : null),
    onKeyCreated: (result) => {
      const created = extractCreateApiKeyResult(result);
      if (created) setNewlyCreatedKey(created);
    },
    form: {
      namePlaceholder: t('apiKeys.form.placeholder'),
      submitText: t('apiKeys.form.createButton'),
      cancelText: t('apiKeys.form.cancelButton'),
      loadingText: t('apiKeys.form.creating', { defaultValue: 'Creating...' }),
      requiresValue: false,
    },
  };

  const githubTokenConfig: KeyConfig = {
    keyType: 'credentials' as const,
    credentialType: 'github_token',
    addButtonText: t('apiKeys.github.addButton'),
    deleteConfirmMessage: t('apiKeys.github.confirmDelete'),
    createdText: t('apiKeys.github.added'),
    activeText: t('apiKeys.status.active'),
    inactiveText: t('apiKeys.status.inactive'),
    getDisplayName: (token) =>
      typeof token.credential_name === 'string' ? token.credential_name : '',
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
              {newlyCreatedKey.apiKey}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => copyToClipboard(newlyCreatedKey.apiKey, 'new')}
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
        items={apiKeyItems}
        emptyMessage={t('apiKeys.empty')}
        config={apiKeyConfig}
        onRefresh={fetchData}
        t={t}
      />

      {/* GitHub Tokens Section */}
      <KeyManagementSection
        title={t('apiKeys.github.title')}
        description={t('apiKeys.github.description')}
        icon={GithubIcon}
        items={githubTokenItems}
        emptyMessage={t('apiKeys.github.empty')}
        config={githubTokenConfig}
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
