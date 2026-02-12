import { Upload, Download, RefreshCw } from 'lucide-react';
import React from 'react';

interface ConfirmAction {
  type: string;
  file?: string;
  message: string;
}

interface RemoteStatus {
  hasRemote?: boolean;
  hasUpstream?: boolean;
  isUpToDate?: boolean;
  remoteName?: string;
  ahead?: number;
  behind?: number;
}

interface GitOps {
  isPublishing?: boolean;
  isPulling?: boolean;
  isPushing?: boolean;
  isFetching?: boolean;
}

interface GitRemoteActionsProps {
  currentBranch?: string;
  gitOps?: GitOps;
  isMobile?: boolean;
  onConfirmAction?: (action: ConfirmAction) => void;
  remoteStatus?: RemoteStatus | null;
}

const GitRemoteActions: React.FC<GitRemoteActionsProps> = ({
  remoteStatus,
  currentBranch,
  gitOps,
  onConfirmAction,
  isMobile: _isMobile,
}) => {
  if (!remoteStatus?.hasRemote) return null;

  return (
    <>
      {!remoteStatus?.hasUpstream && (
        <button
          onClick={() =>
            onConfirmAction?.({
              type: 'publish',
              message: `Publish branch "${currentBranch}" to ${remoteStatus?.remoteName}?`,
            })
          }
          disabled={gitOps?.isPublishing}
          className="px-2 py-1 text-xs bg-purple-600 text-white rounded hover:bg-purple-700 disabled:opacity-50 flex items-center gap-1"
        >
          <Upload className={`w-3 h-3 ${gitOps?.isPublishing ? 'animate-pulse' : ''}`} />
          <span>{gitOps?.isPublishing ? 'Publishing...' : 'Publish'}</span>
        </button>
      )}
      {remoteStatus?.hasUpstream &&
        !remoteStatus?.isUpToDate &&
        (remoteStatus?.behind ?? 0) > 0 && (
          <button
            onClick={() =>
              onConfirmAction?.({
                type: 'pull',
                message: `Pull ${remoteStatus?.behind} commit${remoteStatus?.behind !== 1 ? 's' : ''} from ${remoteStatus?.remoteName}?`,
              })
            }
            disabled={gitOps?.isPulling}
            className="px-2 py-1 text-xs bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50 flex items-center gap-1"
          >
            <Download className={`w-3 h-3 ${gitOps?.isPulling ? 'animate-pulse' : ''}`} />
            <span>{gitOps?.isPulling ? 'Pulling...' : `Pull ${remoteStatus?.behind}`}</span>
          </button>
        )}
      {remoteStatus?.hasUpstream && !remoteStatus?.isUpToDate && (remoteStatus?.ahead ?? 0) > 0 && (
        <button
          onClick={() =>
            onConfirmAction?.({
              type: 'push',
              message: `Push ${remoteStatus?.ahead} commit${remoteStatus?.ahead !== 1 ? 's' : ''} to ${remoteStatus?.remoteName}?`,
            })
          }
          disabled={gitOps?.isPushing}
          className="px-2 py-1 text-xs bg-orange-600 text-white rounded hover:bg-orange-700 disabled:opacity-50 flex items-center gap-1"
        >
          <Upload className={`w-3 h-3 ${gitOps?.isPushing ? 'animate-pulse' : ''}`} />
          <span>{gitOps?.isPushing ? 'Pushing...' : `Push ${remoteStatus?.ahead}`}</span>
        </button>
      )}
      {/* Fetch button - show when ahead only or when diverged (secondary action) */}
      {remoteStatus?.hasUpstream &&
        !remoteStatus?.isUpToDate &&
        ((remoteStatus?.ahead ?? 0) > 0 ||
          ((remoteStatus?.behind ?? 0) > 0 && (remoteStatus?.ahead ?? 0) > 0)) && (
          <button
            onClick={() =>
              onConfirmAction?.({
                type: 'fetch',
                message: `Fetch from ${remoteStatus?.remoteName}?`,
              })
            }
            disabled={gitOps?.isFetching}
            className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${gitOps?.isFetching ? 'animate-spin' : ''}`} />
            <span>{gitOps?.isFetching ? 'Fetching...' : 'Fetch'}</span>
          </button>
        )}
    </>
  );
};

export default GitRemoteActions;
