import { describe, it, expect } from 'vitest';

import {
  createProjectFilter,
  filterAIMasterProjects,
  AI_MASTER_PATH_MARKER,
} from '@/utils/projectFilter';

import type { ProjectListItem } from '@shared/models';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const makeProject = (path: string, overrides: Partial<ProjectListItem> = {}): ProjectListItem => ({
  id: path.replace(/\//g, '-').replace(/^-/, ''),
  name: path.replace(/\//g, '-').replace(/^-/, ''),
  path,
  type: 'local',
  created_at: new Date().toISOString(),
  sessions: [],
  sessionMeta: { hasMore: false, totalCount: 0 },
  ...overrides,
});

const AI_MASTER_PATH = `/home/user/.claude-code-ui/ai-master`;
const OTHER_AI_MASTER = `/home/other/.claude-code-ui/ai-master`;
const NORMAL_PROJECT = `/home/user/my-project`;

// ---------------------------------------------------------------------------
// AI_MASTER_PATH_MARKER constant
// ---------------------------------------------------------------------------

describe('AI_MASTER_PATH_MARKER', () => {
  it('is the expected string', () => {
    expect(AI_MASTER_PATH_MARKER).toBe('.claude-code-ui/ai-master');
  });
});

// ---------------------------------------------------------------------------
// createProjectFilter — filterAIMasterProjects
// ---------------------------------------------------------------------------

describe('createProjectFilter().filterAIMasterProjects', () => {
  it('keeps non-AI-Master projects regardless of currentAIMasterPath', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const projects = [makeProject(NORMAL_PROJECT)];

    const result = filter.filterAIMasterProjects(projects);

    expect(result).toHaveLength(1);
    expect(result[0].path).toBe(NORMAL_PROJECT);
  });

  it('keeps the current AI Master project', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const projects = [makeProject(AI_MASTER_PATH), makeProject(NORMAL_PROJECT)];

    const result = filter.filterAIMasterProjects(projects);

    const paths = result.map((p) => p.path);
    expect(paths).toContain(AI_MASTER_PATH);
  });

  it('removes AI Master projects from other worktrees', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const projects = [
      makeProject(AI_MASTER_PATH),
      makeProject(OTHER_AI_MASTER),
      makeProject(NORMAL_PROJECT),
    ];

    const result = filter.filterAIMasterProjects(projects);

    const paths = result.map((p) => p.path);
    expect(paths).not.toContain(OTHER_AI_MASTER);
  });

  it('removes ALL AI Master projects when currentAIMasterPath is null', () => {
    const filter = createProjectFilter(null);
    const projects = [makeProject(AI_MASTER_PATH), makeProject(NORMAL_PROJECT)];

    const result = filter.filterAIMasterProjects(projects);

    const paths = result.map((p) => p.path);
    expect(paths).not.toContain(AI_MASTER_PATH);
    expect(paths).toContain(NORMAL_PROJECT);
  });

  it('returns all projects when list contains no AI Master projects', () => {
    const filter = createProjectFilter(null);
    const projects = [makeProject(NORMAL_PROJECT), makeProject('/home/user/other')];

    const result = filter.filterAIMasterProjects(projects);

    expect(result).toHaveLength(2);
  });

  it('handles empty project list', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    expect(filter.filterAIMasterProjects([])).toHaveLength(0);
  });

  it('handles projects with undefined path gracefully', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const projects = [makeProject('', { path: '' })];

    const result = filter.filterAIMasterProjects(projects);
    // empty path does not include the marker, so it is kept
    expect(result).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// createProjectFilter — isAIMasterProject
// ---------------------------------------------------------------------------

describe('createProjectFilter().isAIMasterProject', () => {
  const filter = createProjectFilter(AI_MASTER_PATH);

  it('returns true for projects with AI Master path marker', () => {
    expect(filter.isAIMasterProject(makeProject(AI_MASTER_PATH))).toBe(true);
  });

  it('returns false for regular projects', () => {
    expect(filter.isAIMasterProject(makeProject(NORMAL_PROJECT))).toBe(false);
  });

  it('returns false for empty path', () => {
    expect(filter.isAIMasterProject(makeProject(''))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// createProjectFilter — hasCurrentAIMaster
// ---------------------------------------------------------------------------

describe('createProjectFilter().hasCurrentAIMaster', () => {
  it('returns true when current AI Master is in the list', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const projects = [makeProject(AI_MASTER_PATH), makeProject(NORMAL_PROJECT)];

    expect(filter.hasCurrentAIMaster(projects)).toBe(true);
  });

  it('returns false when current AI Master is NOT in the list', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const projects = [makeProject(NORMAL_PROJECT)];

    expect(filter.hasCurrentAIMaster(projects)).toBe(false);
  });

  it('returns false when currentAIMasterPath is null', () => {
    const filter = createProjectFilter(null);
    const projects = [makeProject(AI_MASTER_PATH)];

    expect(filter.hasCurrentAIMaster(projects)).toBe(false);
  });

  it('returns false for empty list', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    expect(filter.hasCurrentAIMaster([])).toBe(false);
  });

  it('does not match another AI Master path', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const projects = [makeProject(OTHER_AI_MASTER)];

    expect(filter.hasCurrentAIMaster(projects)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// createProjectFilter — createVirtualAIMaster
// ---------------------------------------------------------------------------

describe('createProjectFilter().createVirtualAIMaster', () => {
  it('returns null when currentAIMasterPath is null', () => {
    const filter = createProjectFilter(null);
    expect(filter.createVirtualAIMaster()).toBeNull();
  });

  it('returns a virtual project when currentAIMasterPath is set', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const virtual = filter.createVirtualAIMaster();

    expect(virtual).not.toBeNull();
    expect(virtual?.path).toBe(AI_MASTER_PATH);
    expect(virtual?.displayName).toBe('AI Master');
    expect(virtual?.isVirtual).toBe(true);
    expect(virtual?.sessions).toHaveLength(0);
  });

  it('creates id and name from path by replacing slashes', () => {
    const filter = createProjectFilter('/a/b/c');
    const virtual = filter.createVirtualAIMaster();

    // replaces all / with - and strips leading -
    expect(virtual?.id).toBe('a-b-c');
    expect(virtual?.name).toBe('a-b-c');
  });

  it('has sessionMeta with hasMore: false', () => {
    const filter = createProjectFilter(AI_MASTER_PATH);
    const virtual = filter.createVirtualAIMaster();

    expect(virtual?.sessionMeta).toEqual({ hasMore: false, totalCount: 0 });
  });
});

// ---------------------------------------------------------------------------
// Standalone filterAIMasterProjects
// ---------------------------------------------------------------------------

describe('filterAIMasterProjects (standalone)', () => {
  it('filters out other AI Master projects, keeps current', () => {
    const projects = [
      makeProject(AI_MASTER_PATH),
      makeProject(OTHER_AI_MASTER),
      makeProject(NORMAL_PROJECT),
    ];

    const result = filterAIMasterProjects(projects, AI_MASTER_PATH);

    const paths = result.map((p) => p.path);
    expect(paths).toContain(AI_MASTER_PATH);
    expect(paths).not.toContain(OTHER_AI_MASTER);
    expect(paths).toContain(NORMAL_PROJECT);
  });

  it('removes all AI Master projects when path is null', () => {
    const projects = [makeProject(AI_MASTER_PATH), makeProject(NORMAL_PROJECT)];

    const result = filterAIMasterProjects(projects, null);

    expect(result.map((p) => p.path)).not.toContain(AI_MASTER_PATH);
  });
});
