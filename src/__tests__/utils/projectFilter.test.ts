import { describe, it, expect } from 'vitest';

import { createVirtualAIMaster, isAIMasterProject } from '@/utils/projectFilter';

import type { ProjectListItem } from '@shared/models';

const makeProject = (overrides: Partial<ProjectListItem> = {}): ProjectListItem => ({
  id: 'test-id',
  name: 'test-name',
  displayName: 'Test Project',
  path: '/home/user/project',
  type: 'local',
  created_at: '2026-01-01T00:00:00.000Z',
  sessions: [],
  sessionMeta: { hasMore: false, totalCount: 0 },
  ...overrides,
});

describe('createVirtualAIMaster', () => {
  it('returns null when path is null', () => {
    expect(createVirtualAIMaster(null)).toBeNull();
  });

  it('creates virtual entry with correct properties', () => {
    const result = createVirtualAIMaster('/data/ccui-data/ai-master');
    expect(result).not.toBeNull();
    expect(result!.displayName).toBe('AI Master');
    expect(result!.path).toBe('/data/ccui-data/ai-master');
    expect(result!.isVirtual).toBe(true);
    expect(result!.sessions).toEqual([]);
  });

  it('generates id from path', () => {
    const result = createVirtualAIMaster('/data/ccui-data/ai-master');
    expect(result!.id).toBe('data-ccui-data-ai-master');
  });
});

describe('isAIMasterProject', () => {
  it('returns false when currentAIMasterPath is null', () => {
    const project = makeProject({ path: '/data/ccui-data/ai-master' });
    expect(isAIMasterProject(project, null)).toBe(false);
  });

  it('returns true for exact path match', () => {
    const project = makeProject({ path: '/data/ccui-data/ai-master' });
    expect(isAIMasterProject(project, '/data/ccui-data/ai-master')).toBe(true);
  });

  it('returns false for non-matching path', () => {
    const project = makeProject({ path: '/home/user/my-project' });
    expect(isAIMasterProject(project, '/data/ccui-data/ai-master')).toBe(false);
  });

  it('returns false for substring match (not exact)', () => {
    const project = makeProject({ path: '/data/ccui-data/ai-master-extra' });
    expect(isAIMasterProject(project, '/data/ccui-data/ai-master')).toBe(false);
  });
});
