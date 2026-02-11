import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Plus, Trash2, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import React from 'react';
import type { Credential, Message } from '../../../types/domain';

interface CredentialSectionProps {
  credentials?: Credential[];
  description?: string;
  emptyMessage?: string;
  externalLink?: { url: string; text: string };
  formComponent?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  onDeleteCredential?: (credentialId: string | number) => void;
  onToggleCredential?: (credentialId: string | number, isActive: boolean) => void;
  onToggleForm?: (show: boolean) => void;
  renderCredential?: (credential: any) => React.ReactNode;
  showForm?: boolean;
  title?: string;
}

const CredentialSection: React.FC<CredentialSectionProps> = ({
  icon: Icon,
  title,
  description,
  externalLink,
  credentials,
  showForm,
  onToggleForm,
  formComponent,
  emptyMessage,
  onToggleCredential,
  onDeleteCredential,
  renderCredential,
}) => {
  const { t } = useTranslation('settings');

  return (
    <div>
      {/* Section Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="h-5 w-5" />}
          <h3 className="text-lg font-semibold">{title}</h3>
        </div>
        <Button size="sm" onClick={() => onToggleForm?.(!showForm)}>
          <Plus className="h-4 w-4 mr-1" />
          {t('apiKeys.newButton')}
        </Button>
      </div>

      {/* Description */}
      <div className="mb-4">
        <p className="text-sm text-muted-foreground mb-2">{description}</p>
        {externalLink && (
          <a
            href={externalLink.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-primary hover:underline inline-flex items-center gap-1"
          >
            {externalLink.text}
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      {/* Form */}
      {showForm && formComponent}

      {/* Credentials List */}
      <div className="space-y-2">
        {credentials && credentials.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">{emptyMessage}</p>
        ) : (
          (credentials || []).map((credential) => (
            <div
              key={credential.id}
              className="flex items-center justify-between p-3 border rounded-lg"
            >
              <div className="flex-1">
                {renderCredential ? (
                  renderCredential(credential)
                ) : (
                  <>
                    <div className="font-medium">
                      {(credential as any).name ||
                        (credential as any).key_name ||
                        (credential as any).credential_name}
                    </div>
                    {(credential as any).description && (
                      <div className="text-xs text-muted-foreground">
                        {(credential as any).description}
                      </div>
                    )}
                    <div className="text-xs text-muted-foreground mt-1">
                      {t('apiKeys.list.created')}{' '}
                      {new Date((credential as any).created_at).toLocaleDateString()}
                      {(credential as any).last_used &&
                        ` • ${t('apiKeys.list.lastUsed')} ${new Date((credential as any).last_used).toLocaleDateString()}`}
                    </div>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={(credential as any).is_active ? 'outline' : 'secondary'}
                  onClick={() => onToggleCredential?.(credential.id, (credential as any).is_active)}
                >
                  {(credential as any).is_active
                    ? t('apiKeys.status.active')
                    : t('apiKeys.status.inactive')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onDeleteCredential?.(credential.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default CredentialSection;
