import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import GitRemoteActions from '@/components/git/GitRemoteActions';

describe('GitRemoteActions', () => {
  const onConfirmAction = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when remoteStatus is null', () => {
    const { container } = render(
      <GitRemoteActions remoteStatus={null} onConfirmAction={onConfirmAction} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when hasRemote is false', () => {
    const { container } = render(
      <GitRemoteActions remoteStatus={{ hasRemote: false }} onConfirmAction={onConfirmAction} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows Publish button when no upstream', () => {
    render(
      <GitRemoteActions
        remoteStatus={{ hasRemote: true, hasUpstream: false, remoteName: 'origin' }}
        currentBranch="feature-branch"
        onConfirmAction={onConfirmAction}
      />
    );
    expect(screen.getByText('Publish')).toBeInTheDocument();
  });

  it('calls onConfirmAction with publish type on Publish click', () => {
    render(
      <GitRemoteActions
        remoteStatus={{ hasRemote: true, hasUpstream: false, remoteName: 'origin' }}
        currentBranch="feature-branch"
        onConfirmAction={onConfirmAction}
      />
    );
    fireEvent.click(screen.getByText('Publish'));
    expect(onConfirmAction).toHaveBeenCalledWith(expect.objectContaining({ type: 'publish' }));
  });

  it('shows Pull button when behind', () => {
    render(
      <GitRemoteActions
        remoteStatus={{
          hasRemote: true,
          hasUpstream: true,
          isUpToDate: false,
          behind: 3,
          ahead: 0,
          remoteName: 'origin',
        }}
        onConfirmAction={onConfirmAction}
      />
    );
    expect(screen.getByText('Pull 3')).toBeInTheDocument();
  });

  it('shows Push button when ahead', () => {
    render(
      <GitRemoteActions
        remoteStatus={{
          hasRemote: true,
          hasUpstream: true,
          isUpToDate: false,
          ahead: 2,
          behind: 0,
          remoteName: 'origin',
        }}
        onConfirmAction={onConfirmAction}
      />
    );
    expect(screen.getByText('Push 2')).toBeInTheDocument();
  });

  it('calls onConfirmAction with push type on Push click', () => {
    render(
      <GitRemoteActions
        remoteStatus={{
          hasRemote: true,
          hasUpstream: true,
          isUpToDate: false,
          ahead: 2,
          behind: 0,
          remoteName: 'origin',
        }}
        onConfirmAction={onConfirmAction}
      />
    );
    fireEvent.click(screen.getByText('Push 2'));
    expect(onConfirmAction).toHaveBeenCalledWith(expect.objectContaining({ type: 'push' }));
  });

  it('disables Publish button when isPublishing is true', () => {
    render(
      <GitRemoteActions
        remoteStatus={{ hasRemote: true, hasUpstream: false, remoteName: 'origin' }}
        gitOps={{ isPublishing: true }}
        onConfirmAction={onConfirmAction}
      />
    );
    expect(screen.getByText('Publishing...')).toBeInTheDocument();
    expect(screen.getByText('Publishing...').closest('button')).toBeDisabled();
  });

  it('disables Pull button when isPulling is true', () => {
    render(
      <GitRemoteActions
        remoteStatus={{
          hasRemote: true,
          hasUpstream: true,
          isUpToDate: false,
          behind: 1,
          ahead: 0,
          remoteName: 'origin',
        }}
        gitOps={{ isPulling: true }}
        onConfirmAction={onConfirmAction}
      />
    );
    expect(screen.getByText('Pulling...')).toBeInTheDocument();
    expect(screen.getByText('Pulling...').closest('button')).toBeDisabled();
  });

  it('shows Fetch button when ahead and upstream exists', () => {
    render(
      <GitRemoteActions
        remoteStatus={{
          hasRemote: true,
          hasUpstream: true,
          isUpToDate: false,
          ahead: 2,
          behind: 0,
          remoteName: 'origin',
        }}
        onConfirmAction={onConfirmAction}
      />
    );
    expect(screen.getByText('Fetch')).toBeInTheDocument();
  });
});
