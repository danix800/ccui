/**
 * ShareDialog — owner-side dialog for managing a session share link (P4-3).
 *
 * States:
 *   - Loading: shows spinner while useShareApi hydrates.
 *   - No share: shows "Create Share Link" button.
 *   - Active share: shows read-only URL + Copy + Rotate + Revoke.
 *   - Confirming revoke: inline confirmation before executing.
 *   - Error: banner above buttons.
 *
 * i18n namespace: `share`
 *   share.dialog.{title,create,rotate,revoke,confirmRevoke,copyUrl,copied,expires,error,noShare,loading,close,cancel}
 *   share.fab.tooltip (used by FAB, exported via t)
 *
 * Contract: props are minimal — hook is instantiated internally so that the
 * owner page only has to provide `appSessionId`.
 */
import { Copy, RotateCw, Share2, Trash2, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { useShareApi } from '@/hooks/useShareApi';
import { createLogger } from '@/utils/logger';

const log = createLogger('ShareDialog');

export interface ShareDialogProps {
  appSessionId: string;
  open: boolean;
  onClose: () => void;
}

const ShareDialog: React.FC<ShareDialogProps> = ({ appSessionId, open, onClose }) => {
  const { t } = useTranslation('share');
  const { currentShare, loading, error, createOrRenew, rotate, revoke } = useShareApi(appSessionId);

  const [copied, setCopied] = useState(false);
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // reset ephemeral UI state when the dialog opens/closes or session changes
  useEffect(() => {
    if (!open) {
      setCopied(false);
      setConfirmingRevoke(false);
      setActionError(null);
    }
  }, [open, appSessionId]);

  const handleCreate = useCallback(async () => {
    setActionError(null);
    try {
      await createOrRenew();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('create failed', { msg });
      setActionError(msg);
    }
  }, [createOrRenew]);

  const handleRotate = useCallback(async () => {
    setActionError(null);
    try {
      await rotate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('rotate failed', { msg });
      setActionError(msg);
    }
  }, [rotate]);

  const handleRevokeConfirmed = useCallback(async () => {
    setActionError(null);
    try {
      await revoke();
      setConfirmingRevoke(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('revoke failed', { msg });
      setActionError(msg);
    }
  }, [revoke]);

  const handleCopy = useCallback(async () => {
    if (!currentShare) return;
    try {
      await navigator.clipboard.writeText(currentShare.shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warn('clipboard write failed', { msg });
      setActionError(msg);
    }
  }, [currentShare]);

  if (!open) return null;

  const expiresLabel = currentShare ? new Date(currentShare.expiresAt).toLocaleString() : '';

  const displayedError = actionError ?? error;

  const modal = (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-dialog-title"
    >
      <div className="bg-card border border-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Share2 className="w-5 h-5 text-primary" />
            <h3 id="share-dialog-title" className="text-lg font-semibold text-foreground">
              {t('dialog.title')}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground rounded p-1"
            aria-label={t('dialog.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {loading && !currentShare && (
            <div
              data-testid="share-dialog-loading"
              className="flex items-center justify-center py-6"
            >
              <div className="animate-spin rounded-full h-6 w-6 border-2 border-primary border-t-transparent" />
              <span className="ml-3 text-sm text-muted-foreground">{t('dialog.loading')}</span>
            </div>
          )}

          {!loading && !currentShare && (
            <>
              <p className="text-sm text-muted-foreground">{t('dialog.noShare')}</p>
              <Button className="w-full" onClick={handleCreate}>
                <Share2 className="w-4 h-4 mr-2" />
                {t('dialog.create')}
              </Button>
            </>
          )}

          {currentShare && (
            <>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    data-testid="share-dialog-url"
                    type="text"
                    readOnly
                    value={currentShare.shareUrl}
                    className="flex-1 px-3 py-2 text-sm bg-muted border border-border rounded-md font-mono"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <Button variant="outline" onClick={handleCopy} title={t('dialog.copyUrl')}>
                    <Copy className="w-4 h-4 mr-1" />
                    {copied ? t('dialog.copied') : t('dialog.copyUrl')}
                  </Button>
                </div>
                <p data-testid="share-dialog-expires" className="text-xs text-muted-foreground">
                  {t('dialog.expires', { when: expiresLabel })}
                </p>
              </div>

              {confirmingRevoke ? (
                <div className="border border-destructive/40 bg-destructive/10 rounded-md p-3 space-y-2">
                  <p className="text-sm text-foreground">{t('dialog.confirmRevoke')}</p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => setConfirmingRevoke(false)}
                    >
                      {t('dialog.cancel')}
                    </Button>
                    <Button
                      variant="destructive"
                      className="flex-1"
                      data-testid="share-dialog-confirm-revoke"
                      onClick={handleRevokeConfirmed}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      {t('dialog.revoke')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={handleRotate}>
                    <RotateCw className="w-4 h-4 mr-2" />
                    {t('dialog.rotate')}
                  </Button>
                  <Button
                    variant="destructive"
                    className="flex-1"
                    onClick={() => setConfirmingRevoke(true)}
                  >
                    <Trash2 className="w-4 h-4 mr-2" />
                    {t('dialog.revoke')}
                  </Button>
                </div>
              )}
            </>
          )}

          {displayedError && (
            <p className="text-sm text-destructive" role="alert">
              {t('dialog.error', { message: displayedError })}
            </p>
          )}
        </div>
      </div>
    </div>
  );

  return ReactDOM.createPortal(modal, document.body);
};

export default ShareDialog;
