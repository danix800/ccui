import React from 'react';

interface GitRemoteActionsProps {
  currentBranch?: any;
  gitOps?: any[];
  isMobile?: boolean;
  onConfirmAction?: () => void;
  remoteStatus?: any[];
}

const GitRemoteActions: React.FC<GitRemoteActionsProps> = ({ 
  remoteStatus,
  currentBranch,
  gitOps,
  onConfirmAction,
  isMobile
 }) => {
  if (!remoteStatus?.hasRemote) return null;

  return (
    <>
      {!remoteStatus?.hasUpstream && (
        <button
          onClick={() => onConfirmAction({
            type: 'publish',
            message: `Publish branch "${currentBranch}" to ${remoteStatus.remoteName}?`
          })}
          disabled={gitOps.isPublishing}
          className="px-2 py-1 text-xs bg-purple-600 text-white rounded hover:bg-purple-700 disabled:opacity-50 flex items-center gap-1"
        >
          <span>{gitOps.isPublishing ? 'Publishing...' : 'Publish'}</span>
        </button>
      )}
      {remoteStatus?.hasUpstream && !remoteStatus?.isUpToDate && remoteStatus.behind > 0 && (
        <button
          onClick={() => onConfirmAction({
            type: 'pull',
            message: `Pull ${remoteStatus.behind} commit${remoteStatus.behind !== 1 ? 's' : ''} from ${remoteStatus.remoteName}?`
          })}
          disabled={gitOps.isPulling}
          className="px-2 py-1 text-xs bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50"
        >
          {gitOps.isPulling ? 'Pulling...' : `Pull ${remoteStatus.behind}`}
        </button>
      )}
      {remoteStatus?.hasUpstream && !remoteStatus?.isUpToDate && remoteStatus.ahead > 0 && (
        <button
          onClick={() => onConfirmAction({
            type: 'push',
            message: `Push ${remoteStatus.ahead} commit${remoteStatus.ahead !== 1 ? 's' : ''} to ${remoteStatus.remoteName}?`
          })}
          disabled={gitOps.isPushing}
          className="px-2 py-1 text-xs bg-orange-600 text-white rounded hover:bg-orange-700 disabled:opacity-50"
        >
          {gitOps.isPushing ? 'Pushing...' : `Push ${remoteStatus.ahead}`}
        </button>
      )}
    </>
  );
}

export default GitRemoteActions;