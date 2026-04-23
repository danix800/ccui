import { describe, it, expect } from 'vitest';

import {
  namespaceLabels,
  namespaceIcons,
  groupCommandsByNamespace,
  getOrderedNamespaces,
  createCommandsWithGlobalIndex,
  processCommands,
  type Command,
  type GroupedCommands,
} from '@/utils/commandGrouper';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const makeCommand = (partial: Partial<Command> = {}): Command => ({
  name: 'test-cmd',
  description: 'A test command',
  ...partial,
});

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

describe('namespaceLabels', () => {
  it('has entries for known namespaces', () => {
    expect(namespaceLabels.frequent).toBeDefined();
    expect(namespaceLabels.builtin).toBeDefined();
    expect(namespaceLabels.project).toBeDefined();
    expect(namespaceLabels.user).toBeDefined();
    expect(namespaceLabels.other).toBeDefined();
  });
});

describe('namespaceIcons', () => {
  it('has entries for known namespaces', () => {
    expect(namespaceIcons.builtin).toBeDefined();
    expect(namespaceIcons.project).toBeDefined();
    expect(namespaceIcons.user).toBeDefined();
    expect(namespaceIcons.other).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// groupCommandsByNamespace
// ---------------------------------------------------------------------------

describe('groupCommandsByNamespace', () => {
  it('groups commands by namespace', () => {
    const commands: Command[] = [
      makeCommand({ namespace: 'builtin', name: 'help' }),
      makeCommand({ namespace: 'builtin', name: 'clear' }),
      makeCommand({ namespace: 'project', name: 'deploy' }),
    ];

    const result = groupCommandsByNamespace(commands);

    expect(result.commands?.['builtin']).toHaveLength(2);
    expect(result.commands?.['project']).toHaveLength(1);
  });

  it('falls back to type when namespace is not provided', () => {
    const commands: Command[] = [makeCommand({ type: 'user', name: 'myCmd' })];

    const result = groupCommandsByNamespace(commands);

    expect(result.commands?.['user']).toHaveLength(1);
  });

  it('puts commands with no namespace or type into "other"', () => {
    const commands: Command[] = [makeCommand({ name: 'orphan' })];

    const result = groupCommandsByNamespace(commands);

    expect(result.commands?.['other']).toHaveLength(1);
  });

  it('adds frequent commands as a separate group', () => {
    const commands: Command[] = [makeCommand({ namespace: 'builtin' })];
    const frequentCommands: Command[] = [
      makeCommand({ name: 'freq1' }),
      makeCommand({ name: 'freq2' }),
    ];

    const result = groupCommandsByNamespace(commands, frequentCommands);

    expect(result.commands?.['frequent']).toHaveLength(2);
  });

  it('returns empty commands when input array is empty', () => {
    const result = groupCommandsByNamespace([]);
    expect(result.commands).toBeUndefined();
  });

  it('does NOT add frequent group when frequentCommands is empty', () => {
    const commands: Command[] = [makeCommand({ namespace: 'builtin' })];

    const result = groupCommandsByNamespace(commands, []);

    expect(result.commands?.['frequent']).toBeUndefined();
  });

  it('handles multiple namespaces correctly', () => {
    const commands: Command[] = [
      makeCommand({ namespace: 'builtin' }),
      makeCommand({ namespace: 'project' }),
      makeCommand({ namespace: 'user' }),
      makeCommand({ namespace: 'provider' }),
    ];

    const result = groupCommandsByNamespace(commands);

    expect(Object.keys(result.commands ?? {})).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------
// getOrderedNamespaces
// ---------------------------------------------------------------------------

describe('getOrderedNamespaces', () => {
  const makeGrouped = (...namespaces: string[]): GroupedCommands => ({
    commands: Object.fromEntries(namespaces.map((ns) => [ns, [makeCommand()]])),
  });

  it('returns namespaces in priority order (without frequent)', () => {
    const grouped = makeGrouped('other', 'project', 'builtin', 'user');

    const ordered = getOrderedNamespaces(grouped, false);

    expect(ordered).toEqual(['builtin', 'project', 'user', 'other']);
  });

  it('puts frequent first when hasFrequentCommands is true', () => {
    const grouped = makeGrouped('frequent', 'builtin', 'project');

    const ordered = getOrderedNamespaces(grouped, true);

    expect(ordered[0]).toBe('frequent');
    expect(ordered).toContain('builtin');
    expect(ordered).toContain('project');
  });

  it('omits namespaces that have no commands', () => {
    const grouped = makeGrouped('builtin');

    const ordered = getOrderedNamespaces(grouped, false);

    expect(ordered).toEqual(['builtin']);
    expect(ordered).not.toContain('project');
    expect(ordered).not.toContain('user');
  });

  it('returns empty array when no commands match priority list', () => {
    const grouped = makeGrouped('unknown-ns');

    const ordered = getOrderedNamespaces(grouped, false);

    expect(ordered).toEqual([]);
  });

  it('includes provider namespace in order', () => {
    const grouped = makeGrouped('provider', 'builtin');

    const ordered = getOrderedNamespaces(grouped, false);

    expect(ordered.indexOf('builtin')).toBeLessThan(ordered.indexOf('provider'));
  });
});

// ---------------------------------------------------------------------------
// createCommandsWithGlobalIndex
// ---------------------------------------------------------------------------

describe('createCommandsWithGlobalIndex', () => {
  it('assigns sequential globalIndex values starting at 0', () => {
    const grouped: GroupedCommands = {
      commands: {
        builtin: [makeCommand({ name: 'a' }), makeCommand({ name: 'b' })],
        project: [makeCommand({ name: 'c' })],
      },
    };

    const result = createCommandsWithGlobalIndex(grouped, ['builtin', 'project']);

    expect(result[0].globalIndex).toBe(0);
    expect(result[1].globalIndex).toBe(1);
    expect(result[2].globalIndex).toBe(2);
  });

  it('attaches the correct namespace to each command', () => {
    const grouped: GroupedCommands = {
      commands: {
        builtin: [makeCommand({ name: 'help' })],
        project: [makeCommand({ name: 'deploy' })],
      },
    };

    const result = createCommandsWithGlobalIndex(grouped, ['builtin', 'project']);

    expect(result[0].namespace).toBe('builtin');
    expect(result[1].namespace).toBe('project');
  });

  it('returns empty array for empty namespaces', () => {
    const result = createCommandsWithGlobalIndex({}, []);
    expect(result).toHaveLength(0);
  });

  it('respects namespace order from orderedNamespaces', () => {
    const grouped: GroupedCommands = {
      commands: {
        project: [makeCommand({ name: 'proj-cmd' })],
        builtin: [makeCommand({ name: 'builtin-cmd' })],
      },
    };

    // project first, then builtin
    const result = createCommandsWithGlobalIndex(grouped, ['project', 'builtin']);

    expect(result[0].name).toBe('proj-cmd');
    expect(result[1].name).toBe('builtin-cmd');
  });

  it('preserves original command properties', () => {
    const cmd: Command = {
      name: 'myCmd',
      description: 'desc',
      type: 'builtin',
      namespace: 'builtin',
    };
    const grouped: GroupedCommands = { commands: { builtin: [cmd] } };

    const result = createCommandsWithGlobalIndex(grouped, ['builtin']);

    expect(result[0].name).toBe('myCmd');
    expect(result[0].description).toBe('desc');
  });
});

// ---------------------------------------------------------------------------
// processCommands
// ---------------------------------------------------------------------------

describe('processCommands', () => {
  it('returns all four result fields', () => {
    const commands: Command[] = [makeCommand({ namespace: 'builtin' })];

    const result = processCommands(commands);

    expect(result).toHaveProperty('groupedCommands');
    expect(result).toHaveProperty('orderedNamespaces');
    expect(result).toHaveProperty('commandsWithIndex');
    expect(result).toHaveProperty('hasFrequentCommands');
  });

  it('sets hasFrequentCommands to false when no frequent commands provided', () => {
    const result = processCommands([makeCommand({ namespace: 'builtin' })]);
    expect(result.hasFrequentCommands).toBe(false);
  });

  it('sets hasFrequentCommands to true when frequent commands are provided', () => {
    const result = processCommands([], [makeCommand({ name: 'freq' })]);
    expect(result.hasFrequentCommands).toBe(true);
  });

  it('produces commandsWithIndex with correct count', () => {
    const commands: Command[] = [
      makeCommand({ namespace: 'builtin', name: 'a' }),
      makeCommand({ namespace: 'builtin', name: 'b' }),
      makeCommand({ namespace: 'project', name: 'c' }),
    ];

    const result = processCommands(commands);

    expect(result.commandsWithIndex).toHaveLength(3);
  });

  it('includes frequent commands at the front of commandsWithIndex', () => {
    const commands: Command[] = [makeCommand({ namespace: 'builtin', name: 'builtin-cmd' })];
    const frequent: Command[] = [makeCommand({ name: 'freq-cmd' })];

    const result = processCommands(commands, frequent);

    expect(result.commandsWithIndex[0].name).toBe('freq-cmd');
  });

  it('handles empty input gracefully', () => {
    const result = processCommands([]);

    expect(result.commandsWithIndex).toHaveLength(0);
    expect(result.orderedNamespaces).toHaveLength(0);
    expect(result.hasFrequentCommands).toBe(false);
  });

  it('assigns sequential globalIndex across namespaces', () => {
    const commands: Command[] = [
      makeCommand({ namespace: 'builtin' }),
      makeCommand({ namespace: 'project' }),
      makeCommand({ namespace: 'user' }),
    ];

    const result = processCommands(commands);

    const indices = result.commandsWithIndex.map((c) => c.globalIndex);
    expect(indices).toEqual([0, 1, 2]);
  });
});
