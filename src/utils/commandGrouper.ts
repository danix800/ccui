/**
 * Utility for grouping and organizing commands by namespace
 */

/**
 * Command interface
 */
export interface Command {
  name?: string;
  namespace?: string;
  description?: string;
  type?: string;
  globalIndex?: number;
  metadata?: {
    type?: string;
  };
}

/**
 * Grouped commands by namespace
 */
export interface GroupedCommands {
  frequent?: Command[];
  builtin?: Command[];
  project?: Command[];
  user?: Command[];
  other?: Command[];
  commands?: Record<string, Command[]>;
}

/**
 * Command with global index
 */
export interface CommandWithIndex extends Command {
  globalIndex: number;
  namespace: string;
}

/**
 * Process commands result
 */
export interface ProcessCommandsResult {
  groupedCommands: GroupedCommands;
  orderedNamespaces: string[];
  commandsWithIndex: CommandWithIndex[];
  hasFrequentCommands: boolean;
}

/**
 * Namespace labels for display
 */
export const namespaceLabels: Record<string, string> = {
  frequent: '⭐ Frequently Used',
  builtin: 'Built-in Commands',
  provider: 'Provider Commands',
  project: 'Project Commands',
  user: 'User Commands',
  other: 'Other Commands',
};

/**
 * Icons for different command namespaces
 */
export const namespaceIcons: Record<string, string> = {
  builtin: '⚡',
  provider: '🔌',
  project: '📁',
  user: '👤',
  other: '📝',
};

/**
 * Group commands by namespace
 *
 * @param commands - Array of command objects
 * @param frequentCommands - Array of frequently used commands
 * @returns Grouped commands object
 */
export const groupCommandsByNamespace = (
  commands: Command[],
  frequentCommands: Command[] = []
): GroupedCommands => {
  // Group commands by namespace
  const groupedCommands: GroupedCommands = commands.reduce((groups: GroupedCommands, command) => {
    const namespace = command.namespace || command.type || 'other';
    if (!groups.commands) {
      groups.commands = {};
    }

    if (!groups.commands[namespace]) {
      groups.commands[namespace] = [];
    }

    groups.commands[namespace]!.push(command);
    return groups;
  }, {});

  // Add frequent commands as a separate group
  if (frequentCommands.length > 0) {
    if (!groupedCommands.commands) {
      groupedCommands.commands = {};
    }

    groupedCommands.commands['frequent'] = frequentCommands;
  }

  return groupedCommands;
};

/**
 * Get ordered namespace array based on priority and availability
 *
 * @param groupedCommands - Grouped commands object
 * @param hasFrequentCommands - Whether frequent commands exist
 * @returns Ordered array of namespace strings
 */
export const getOrderedNamespaces = (
  groupedCommands: GroupedCommands,
  hasFrequentCommands: boolean = false
): string[] => {
  // Order: frequent, builtin, project, user, other
  const namespaceOrder = hasFrequentCommands
    ? ['frequent', 'builtin', 'provider', 'project', 'user', 'other']
    : ['builtin', 'provider', 'project', 'user', 'other'];

  return namespaceOrder.filter((ns) => groupedCommands.commands?.[ns]);
};

/**
 * Create commands with global index for navigation
 *
 * @param groupedCommands - Grouped commands object
 * @param orderedNamespaces - Ordered array of namespaces
 * @returns Array of commands with globalIndex property
 */
export const createCommandsWithGlobalIndex = (
  groupedCommands: GroupedCommands,
  orderedNamespaces: string[]
): CommandWithIndex[] => {
  let globalIndex = 0;
  const commandsWithIndex: CommandWithIndex[] = [];

  orderedNamespaces.forEach((namespace) => {
    const commands = groupedCommands.commands?.[namespace];
    if (commands) {
      commands.forEach((command) => {
        commandsWithIndex.push({
          ...command,
          globalIndex: globalIndex++,
          namespace,
        });
      });
    }
  });

  return commandsWithIndex;
};

/**
 * Complete command grouping utility - combines all grouping logic
 *
 * @param commands - Array of command objects
 * @param frequentCommands - Array of frequently used commands
 * @returns Complete grouping result with all necessary data
 */
export const processCommands = (
  commands: Command[],
  frequentCommands: Command[] = []
): ProcessCommandsResult => {
  const hasFrequentCommands = frequentCommands.length > 0;
  const groupedCommands = groupCommandsByNamespace(commands, frequentCommands);
  const orderedNamespaces = getOrderedNamespaces(groupedCommands, hasFrequentCommands);
  const commandsWithIndex = createCommandsWithGlobalIndex(groupedCommands, orderedNamespaces);

  return {
    groupedCommands,
    orderedNamespaces,
    commandsWithIndex,
    hasFrequentCommands,
  };
};
