// server/__tests__/regressions/conductor-hydrate.test.ts

import { db } from '@server/database/connection';
import { masterMessagesDb } from '@server/database/master-messages';
import { hydrateSignal } from '@server/services/conductor/hydrate';

import type { BatchedSignal } from '@server/services/conductor/types';

const TAG = `conductor-hydrate-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
}

function mkBatched(source_signal_id: number): BatchedSignal {
  return {
    source_signal_id,
    session_id: SID,
    project_path: PROJECT,
    payload_type: 'stuck_signal:idle',
    priority: 'normal',
    summary: 's',
    received_at: Date.now(),
  };
}

describe('regression: conductor hydrate', () => {
  beforeEach(cleanup);
  afterEach(cleanup);

  it('recovers full details from master_messages by id', () => {
    const inserted = masterMessagesDb.createMessage(SID, PROJECT, 'stuck_signal:idle', 'idle 30m', {
      priority: 'normal',
      details: { idle_seconds: 1800, last_event_type: 'todo_in_progress' },
    });
    const id = Number(inserted.id);
    const hydrated = hydrateSignal(mkBatched(id));
    expect(hydrated).not.toBeNull();
    expect(hydrated!.details).toEqual({
      idle_seconds: 1800,
      last_event_type: 'todo_in_progress',
    });
  });

  it('returns null if the master_messages row no longer exists', () => {
    const hydrated = hydrateSignal(mkBatched(999_999_999));
    expect(hydrated).toBeNull();
  });

  it('returns details={} when the row has NULL details', () => {
    const inserted = masterMessagesDb.createMessage(SID, PROJECT, 'stuck_signal:idle', 's', {
      priority: 'normal',
      details: null,
    });
    const id = Number(inserted.id);
    const hydrated = hydrateSignal(mkBatched(id));
    expect(hydrated).not.toBeNull();
    expect(hydrated!.details).toEqual({});
  });
});
