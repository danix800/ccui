/**
 * Utility for grouping and organizing commands by namespace
 */

/**
 * Command interface
 */
export interface Command {
  name?: string;
  namespace?: string;
  type?: string;
  globalIndex?: number;
  [key: string]: any;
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
  [namespace: string]: Command[] | undefined;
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
  project: 'Project Commands',
  user: 'User Commands',
  other: 'Other Commands',
};

/**
 * Icons for different command namespaces
 */
export const namespaceIcons: Record<string, string> = {
  builtin: '⚡',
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
  const groupedCommands = commands.reduce((groups: GroupedCommands, command) => {
    const namespace = command.namespace || command.type || 'other';
    if (!groups[namespace]) {
      groups[namespace] = [];
    }
    groups[namespace]!.push(command);
    return groups;
  }, {});

  // Add frequent commands as a separate group
  if (frequentCommands.length > 0) {
    groupedCommands['frequent'] = frequentCommands;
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
    ? ['frequent', 'builtin', 'project', 'user', 'other']
    : ['builtin', 'project', 'user', 'other'];

  return namespaceOrder.filter((ns) => groupedCommands[ns]);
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
    const commands = groupedCommands[namespace];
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
