import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import SessionItem from '@/components/sidebar/components/SessionItem';

import type { SessionData } from '@/types/hooks';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

// Stub react-i18next so we can assert on keys directly.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'zh-CN', changeLanguage: () => Promise.resolve() },
  }),
  Trans: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const project: ProjectViewModel = {
  name: 'repo',
  displayName: 'repo',
  path: '/u/repo',
  fullPath: '/u/repo',
  sessions: [],
  sessionMeta: { total: 0 },
} as unknown as ProjectViewModel;

const session: SessionListItem = {
  id: 'app-1234abcd-ffff-0000-1111-222233334444',
  provider_session_id: 'raw-xyz',
  provider: 'claude',
  projectPath: '/u/repo',
  summary: 'Hello world',
  lastActivity: new Date().toISOString(),
} as unknown as SessionListItem;

const sessionData: SessionData = {
  isCursorSession: false,
  isCodexSession: false,
  isOpencodeSession: false,
  sessionName: 'Hello world',
  sessionTime: session.lastActivity!,
  sessionStatus: 'idle',
  hasActiveStatus: false,
  messageCount: 0,
} as unknown as SessionData;

const noop = () => {};

function renderItem() {
  return render(
    <SessionItem
      currentTime={new Date()}
      formatTimeAgo={() => 'just now'}
      handleTouchClick={() => () => {}}
      isPinned={false}
      onCancelEditingSession={noop}
      onDeleteSession={noop}
      onEditingSessionNameChange={noop}
      onProjectSelect={noop}
      onSessionClick={noop}
      onStartEditingSession={noop}
      onTogglePin={noop}
      onUpdateSessionTitle={noop}
      project={project}
      session={session}
      sessionData={sessionData}
      t={((k: string) => k) as never}
    />
  );
}

describe('SessionItem — Copy session reference', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
      writable: true,
    });
  });

  it('writes the formatSessionRef payload to clipboard and shows the copied toast', async () => {
    renderItem();

    // Open the context menu on the desktop variant.
    const desktopButton = screen
      .getAllByRole('button')
      .find((el) => el.className.includes('hover:bg-accent/50'))!;
    fireEvent.contextMenu(desktopButton);

    // Click the new menu item.
    const item = await screen.findByText('contextMenu.copySessionRef');
    fireEvent.click(item);

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      '*[Hello world](/u/repo::app-1234abcd-ffff-0000-1111-222233334444)'
    );

    expect(await screen.findByText('contextMenu.copied')).toBeInTheDocument();
  });
});
