/**
 * Utility for grouping and organizing commands by namespace
 */

/**
 * Namespace labels for display
 */
export const namespaceLabels = {
  frequent: '⭐ Frequently Used',
  builtin: 'Built-in Commands',
  project: 'Project Commands',
  user: 'User Commands',
  other: 'Other Commands'
};

/**
 * Icons for different command namespaces
 */
export const namespaceIcons = {
  builtin: '⚡',
  project: '📁',
  user: '👤',
  other: '📝'
};

/**
 * Group commands by namespace
 *
 * @param {Array} commands - Array of command objects
 * @param {Array} frequentCommands - Array of frequently used commands
 * @returns {Object} - Grouped commands object
 */
export const groupCommandsByNamespace = (commands, frequentCommands = []) => {
  // Group commands by namespace
  const groupedCommands = commands.reduce((groups, command) => {
    const namespace = command.namespace || command.type || 'other';
    if (!groups[namespace]) {
      groups[namespace] = [];
    }
    groups[namespace].push(command);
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
 * @param {Object} groupedCommands - Grouped commands object
 * @param {boolean} hasFrequentCommands - Whether frequent commands exist
 * @returns {Array} - Ordered array of namespace strings
 */
export const getOrderedNamespaces = (groupedCommands, hasFrequentCommands = false) => {
  // Order: frequent, builtin, project, user, other
  const namespaceOrder = hasFrequentCommands
    ? ['frequent', 'builtin', 'project', 'user', 'other']
    : ['builtin', 'project', 'user', 'other'];

  return namespaceOrder.filter(ns => groupedCommands[ns]);
};

/**
 * Create commands with global index for navigation
 *
 * @param {Object} groupedCommands - Grouped commands object
 * @param {Array} orderedNamespaces - Ordered array of namespaces
 * @returns {Array} - Array of commands with globalIndex property
 */
export const createCommandsWithGlobalIndex = (groupedCommands, orderedNamespaces) => {
  let globalIndex = 0;
  const commandsWithIndex = [];

  orderedNamespaces.forEach(namespace => {
    groupedCommands[namespace].forEach(command => {
      commandsWithIndex.push({
        ...command,
        globalIndex: globalIndex++,
        namespace
      });
    });
  });

  return commandsWithIndex;
};

/**
 * Complete command grouping utility - combines all grouping logic
 *
 * @param {Array} commands - Array of command objects
 * @param {Array} frequentCommands - Array of frequently used commands
 * @returns {Object} - Complete grouping result with all necessary data
 */
export const processCommands = (commands, frequentCommands = []) => {
  const hasFrequentCommands = frequentCommands.length > 0;
  const groupedCommands = groupCommandsByNamespace(commands, frequentCommands);
  const orderedNamespaces = getOrderedNamespaces(groupedCommands, hasFrequentCommands);
  const commandsWithIndex = createCommandsWithGlobalIndex(groupedCommands, orderedNamespaces);

  return {
    groupedCommands,
    orderedNamespaces,
    commandsWithIndex,
    hasFrequentCommands
  };
};