import { useState, useEffect } from 'react';
import { Key, Github } from 'lucide-react';
import { useVersionCheck } from '../../../hooks/useAppUtilities';
import { version } from '../../../../package.json';
import { authenticatedFetch } from '../../../utils/api';
import { useTranslation } from 'react-i18next';
import CredentialSection from './CredentialSection';
import ApiKeyForm from './ApiKeyForm';
import GitHubCredentialForm from './GitHubCredentialForm';
import NewApiKeyAlert from './NewApiKeyAlert';
import VersionInfo from './VersionInfo';
import React from 'react';
import type { ApiKey, Credential, Message } from '../../../types/domain';

function CredentialsSettings() {
  const { t } = useTranslation('settings');
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [githubCredentials, setGithubCredentials] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [showNewKeyForm, setShowNewKeyForm] = useState<boolean>(false);
  const [showNewGithubForm, setShowNewGithubForm] = useState<boolean>(false);
  const [newKeyName, setNewKeyName] = useState<string>('');
  const [newGithubName, setNewGithubName] = useState<string>('');
  const [newGithubToken, setNewGithubToken] = useState<string>('');
  const [newGithubDescription, setNewGithubDescription] = useState<string>('');
  const [showToken, setShowToken] = useState<Record<string, any>>({});
  const [copiedKey, setCopiedKey] = useState<any | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<any | null>(null);

  // Version check hook
  const { updateAvailable, latestVersion, releaseInfo } = useVersionCheck('siteboon', 'claudecodeui');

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

      // Fetch GitHub credentials only
      const credentialsRes = await authenticatedFetch('/api/settings/credentials?type=github_token');
      const credentialsData = await credentialsRes.json();
      setGithubCredentials(credentialsData.credentials || []);
    } catch (error) {
      console.error('Error fetching settings:', error);
    } finally {
      setLoading(false);
    }
  };

  const createApiKey = async () => {
    if (!newKeyName.trim()) return;

    try {
      const res = await authenticatedFetch('/api/settings/api-keys', {
        method: 'POST',
        body: JSON.stringify({ keyName: newKeyName })
      });

      const data = await res.json();
      if (data.success) {
        setNewlyCreatedKey(data.apiKey);
        setNewKeyName('');
        setShowNewKeyForm(false);
        fetchData();
      }
    } catch (error) {
      console.error('Error creating API key:', error);
    }
  };

  const deleteApiKey = async (keyId) => {
    if (!confirm(t('apiKeys.confirmDelete'))) return;

    try {
      await authenticatedFetch(`/api/settings/api-keys/${keyId}`, {
        method: 'DELETE'
      });
      fetchData();
    } catch (error) {
      console.error('Error deleting API key:', error);
    }
  };

  const toggleApiKey = async (keyId, isActive) => {
    try {
      await authenticatedFetch(`/api/settings/api-keys/${keyId}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !isActive })
      });
      fetchData();
    } catch (error) {
      console.error('Error toggling API key:', error);
    }
  };

  const createGithubCredential = async () => {
    if (!newGithubName.trim() || !newGithubToken.trim()) return;

    try {
      const res = await authenticatedFetch('/api/settings/credentials', {
        method: 'POST',
        body: JSON.stringify({
          credentialName: newGithubName,
          credentialType: 'github_token',
          credentialValue: newGithubToken,
          description: newGithubDescription
        })
      });

      const data = await res.json();
      if (data.success) {
        setNewGithubName('');
        setNewGithubToken('');
        setNewGithubDescription('');
        setShowNewGithubForm(false);
        fetchData();
      }
    } catch (error) {
      console.error('Error creating GitHub credential:', error);
    }
  };

  const deleteGithubCredential = async (credentialId) => {
    if (!confirm(t('apiKeys.github.confirmDelete'))) return;

    try {
      await authenticatedFetch(`/api/settings/credentials/${credentialId}`, {
        method: 'DELETE'
      });
      fetchData();
    } catch (error) {
      console.error('Error deleting GitHub credential:', error);
    }
  };

  const toggleGithubCredential = async (credentialId, isActive) => {
    try {
      await authenticatedFetch(`/api/settings/credentials/${credentialId}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !isActive })
      });
      fetchData();
    } catch (error) {
      console.error('Error toggling GitHub credential:', error);
    }
  };

  const copyToClipboard = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const renderApiKeyCredential = (credential) => (
    <>
      <div className="font-medium">{credential.key_name}</div>
      <code className="text-xs text-muted-foreground">{credential.api_key}</code>
      <div className="text-xs text-muted-foreground mt-1">
        {t('apiKeys.list.created')} {new Date(credential.created_at).toLocaleDateString()}
        {credential.last_used && ` • ${t('apiKeys.list.lastUsed')} ${new Date(credential.last_used).toLocaleDateString()}`}
      </div>
    </>
  );

  if (loading) {
    return <div className="text-muted-foreground">{t('apiKeys.loading')}</div>;
  }

  return (
    <div className="space-y-8">
      <NewApiKeyAlert
        newlyCreatedKey={newlyCreatedKey}
        copiedKey={copiedKey}
        onCopy={copyToClipboard}
        onDismiss={() => setNewlyCreatedKey(null)}
      />

      <CredentialSection
        icon={Key}
        title={t('apiKeys.title')}
        description={t('apiKeys.description')}
        externalLink={{
          url: "/api-docs.html",
          text: t('apiKeys.apiDocsLink')
        }}
        credentials={apiKeys}
        showForm={showNewKeyForm}
        onToggleForm={setShowNewKeyForm}
        formComponent={
          <ApiKeyForm
            newKeyName={newKeyName}
            setNewKeyName={setNewKeyName}
            onSubmit={createApiKey}
            onCancel={() => setShowNewKeyForm(false)}
          />
        }
        emptyMessage={t('apiKeys.empty')}
        onToggleCredential={toggleApiKey}
        onDeleteCredential={deleteApiKey}
        renderCredential={renderApiKeyCredential}
      />

      <CredentialSection
        icon={Github}
        title={t('apiKeys.github.title')}
        description={t('apiKeys.github.descriptionAlt')}
        credentials={githubCredentials}
        showForm={showNewGithubForm}
        onToggleForm={setShowNewGithubForm}
        formComponent={
          <GitHubCredentialForm
            name={newGithubName}
            setName={setNewGithubName}
            token={newGithubToken}
            setToken={setNewGithubToken}
            description={newGithubDescription}
            setDescription={setNewGithubDescription}
            showToken={showToken['new']}
            setShowToken={(show) => setShowToken({ ...showToken, new: show })}
            onSubmit={createGithubCredential}
            onCancel={() => {
              setShowNewGithubForm(false);
              setNewGithubName('');
              setNewGithubToken('');
              setNewGithubDescription('');
            }}
          />
        }
        emptyMessage={t('apiKeys.github.empty')}
        onToggleCredential={toggleGithubCredential}
        onDeleteCredential={deleteGithubCredential}
      />

      <VersionInfo
        version={version}
        updateAvailable={updateAvailable}
        latestVersion={latestVersion}
        releaseInfo={releaseInfo}
      />
    </div>
  );
}

export default CredentialsSettings;
