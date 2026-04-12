import type { KnowledgeEntry } from '@server/database/knowledge';

/**
 * Agent types and their relationship to knowledge priority.
 * - claude-code: Has native memory (MEMORY.md + topic files) → knowledge is supplementary
 * - codex/opencode/cursor: No persistent memory → knowledge is primary
 */
type AgentType = 'claude' | 'codex' | 'opencode' | 'cursor';

const MAX_KNOWLEDGE_CHARS = 4000; // ~1000 tokens

/**
 * Build agent-specific behavior hints for the knowledge block (Layer C).
 * Tells the agent how to interact with the knowledge store: when to query,
 * when to save, and how many entries are available beyond those injected.
 */
function buildBehaviorHints(
  agentType: AgentType,
  injectedCount: number,
  totalAvailable?: number
): string {
  const availableHint =
    totalAvailable && totalAvailable > injectedCount
      ? `\n  ${injectedCount} entries shown / ${totalAvailable} total available in knowledge store.`
      : '';

  if (agentType === 'claude') {
    return `
KNOWLEDGE STORE — CROSS-SESSION MEMORY:
- These ${injectedCount} entries complement your local MEMORY.md.${availableHint}
- Use \`query_knowledge\` when you need knowledge about a topic not covered here or in MEMORY.md.
- Use \`reinforce_knowledge\` when you verify or rely on an entry from this block.

WHEN TO SAVE KNOWLEDGE (use \`save_knowledge\`):
As you work, save knowledge that other sessions or projects should know:
- Stable patterns and conventions confirmed during this session
- Key architectural decisions, important file paths, and project structure
- Solutions to problems and debugging insights you discovered
- Integration points, API contracts, and deployment configurations
Do NOT save: session-specific context, temporary state, or speculative conclusions.
Save knowledge DURING your work, not just at the end — insights are easy to forget.`;
  }

  // Non-Claude agents: knowledge store is their primary memory
  return `
KNOWLEDGE STORE — YOUR PERSISTENT MEMORY:
- These ${injectedCount} entries are your persistent memory across sessions.${availableHint}
- ALWAYS call \`query_knowledge\` at the start of a task to check for relevant prior knowledge.
- Use \`reinforce_knowledge\` when you verify or rely on an entry from this block.

WHEN TO SAVE KNOWLEDGE (use \`save_knowledge\`):
You have NO local memory — the knowledge store is your ONLY way to remember across sessions.
Save knowledge as you work:
- Stable patterns and conventions confirmed during this session
- Key architectural decisions, important file paths, and project structure
- Solutions to problems and debugging insights you discovered
- Integration points, API contracts, and deployment configurations
Do NOT save: session-specific context, temporary state, or speculative conclusions.
Save knowledge DURING your work, not just at the end — insights are easy to forget.`;
}

/**
 * Format knowledge entries into a <shared-knowledge> block for injection
 * into a session's initial context.
 *
 * Groups entries by scope (project first, then global), includes
 * metadata inline (date, confidence, evidence), and respects a character
 * limit to avoid context bloat.
 *
 * Layer C: Appends behavior hints telling the agent how to interact with
 * the knowledge store (query more, save new, reinforce existing).
 *
 * Returns empty string if no entries and no totalAvailable.
 */
export function formatKnowledgeForContext(
  entries: KnowledgeEntry[],
  agentType: AgentType = 'claude',
  maxChars: number = MAX_KNOWLEDGE_CHARS,
  totalAvailable?: number
): string {
  if (entries.length === 0 && !totalAvailable) return '';

  const priority = agentType === 'claude' ? 'supplementary' : 'primary';

  const note =
    priority === 'supplementary'
      ? `NOTE: Your local auto-memory (MEMORY.md, topic files) takes precedence
for project-specific facts. These entries provide cross-project and
cross-session context that your local memory may not have.`
      : `NOTE: These entries are your persistent memory across sessions.
Use them as context for your work. You can save new knowledge
using the save_knowledge tool.`;

  // Layer C: behavior hints
  const behaviorHints = buildBehaviorHints(agentType, entries.length, totalAvailable);

  // Group by scope
  const projectEntries = entries.filter((e) => e.scope.startsWith('project:'));
  const branchEntries = entries.filter((e) => e.scope.startsWith('branch:'));
  const globalEntries = entries.filter((e) => e.scope === 'global');

  const sections: string[] = [];

  if (projectEntries.length > 0) {
    sections.push(
      `## Project knowledge (${projectEntries.length} entries)\n` +
        projectEntries.map(formatEntry).join('\n')
    );
  }

  if (branchEntries.length > 0) {
    sections.push(
      `## Branch knowledge (${branchEntries.length} entries)\n` +
        branchEntries.map(formatEntry).join('\n')
    );
  }

  if (globalEntries.length > 0) {
    sections.push(
      `## Global knowledge (${globalEntries.length} entries)\n` +
        globalEntries.map(formatEntry).join('\n')
    );
  }

  let body = sections.join('\n\n');

  // Trim to max chars, cutting from the end (global entries get cut first)
  if (body.length > maxChars) {
    body = body.slice(0, maxChars) + '\n... (truncated)';
  }

  return (
    `\n<shared-knowledge source="ccui-knowledge-store" priority="${priority}">\n` +
    `${note}\n` +
    `${behaviorHints}\n\n` +
    `${body}\n` +
    `</shared-knowledge>\n`
  );
}

/**
 * Build agent-specific behavior hints for catalog mode.
 * Tells the agent how to use the catalog: look up full details via entry_ids.
 */
function buildCatalogBehaviorHints(
  agentType: AgentType,
  injectedCount: number,
  totalAvailable?: number
): string {
  const availableHint =
    totalAvailable && totalAvailable > injectedCount
      ? `\n  ${injectedCount} entries shown / ${totalAvailable} total available in knowledge store.`
      : '';

  if (agentType === 'claude') {
    return `
KNOWLEDGE STORE — CROSS-SESSION MEMORY:
- These ${injectedCount} entries complement your local MEMORY.md.${availableHint}
- Use \`query_knowledge(entry_ids=[...])\` to read full details of entries relevant to your task.
- Use \`query_knowledge\` when you need knowledge about a topic not covered here or in MEMORY.md.
- Use \`reinforce_knowledge\` when you verify or rely on an entry from this block.

WHEN TO SAVE KNOWLEDGE (use \`save_knowledge\`):
As you work, save knowledge that other sessions or projects should know:
- Stable patterns and conventions confirmed during this session
- Key architectural decisions, important file paths, and project structure
- Solutions to problems and debugging insights you discovered
- Integration points, API contracts, and deployment configurations
Do NOT save: session-specific context, temporary state, or speculative conclusions.
Save knowledge DURING your work, not just at the end — insights are easy to forget.`;
  }

  // Non-Claude agents: knowledge store is their primary memory
  return `
KNOWLEDGE STORE — YOUR PERSISTENT MEMORY:
- These ${injectedCount} entries are your persistent memory across sessions.${availableHint}
- Use \`query_knowledge(entry_ids=[...])\` to read full details of entries relevant to your task.
- ALWAYS call \`query_knowledge\` at the start of a task to check for relevant prior knowledge.
- Use \`reinforce_knowledge\` when you verify or rely on an entry from this block.

WHEN TO SAVE KNOWLEDGE (use \`save_knowledge\`):
You have NO local memory — the knowledge store is your ONLY way to remember across sessions.
Save knowledge as you work:
- Stable patterns and conventions confirmed during this session
- Key architectural decisions, important file paths, and project structure
- Solutions to problems and debugging insights you discovered
- Integration points, API contracts, and deployment configurations
Do NOT save: session-specific context, temporary state, or speculative conclusions.
Save knowledge DURING your work, not just at the end — insights are easy to forget.`;
}

/**
 * Format knowledge entries as a compact catalog for injection into a session's
 * initial context. Each entry is rendered as a single line with an 8-char ID,
 * category, and a short content preview. The model can call
 * `query_knowledge(entry_ids=[...])` to read full details on demand.
 *
 * Groups entries by scope (project first, then global), same as
 * `formatKnowledgeForContext`.
 *
 * Returns empty string if no entries and no totalAvailable.
 */
export function formatKnowledgeCatalog(
  entries: KnowledgeEntry[],
  agentType: AgentType = 'claude',
  totalAvailable?: number
): string {
  if (entries.length === 0 && !totalAvailable) return '';

  const priority = agentType === 'claude' ? 'supplementary' : 'primary';

  const note =
    priority === 'supplementary'
      ? `NOTE: Your local auto-memory (MEMORY.md, topic files) takes precedence
for project-specific facts. These entries provide cross-project and
cross-session context that your local memory may not have.`
      : `NOTE: These entries are your persistent memory across sessions.
Use them as context for your work. You can save new knowledge
using the save_knowledge tool.`;

  const behaviorHints = buildCatalogBehaviorHints(agentType, entries.length, totalAvailable);

  // Group by scope
  const projectEntries = entries.filter((e) => e.scope.startsWith('project:'));
  const branchEntries = entries.filter((e) => e.scope.startsWith('branch:'));
  const globalEntries = entries.filter((e) => e.scope === 'global');

  const sections: string[] = [];

  if (projectEntries.length > 0) {
    sections.push(
      `## Project knowledge (${projectEntries.length} entries)\n` +
        projectEntries.map(formatCatalogEntry).join('\n')
    );
  }

  if (branchEntries.length > 0) {
    sections.push(
      `## Branch knowledge (${branchEntries.length} entries)\n` +
        branchEntries.map(formatCatalogEntry).join('\n')
    );
  }

  if (globalEntries.length > 0) {
    sections.push(
      `## Global knowledge (${globalEntries.length} entries)\n` +
        globalEntries.map(formatCatalogEntry).join('\n')
    );
  }

  const body = sections.join('\n\n');

  return (
    `\n<shared-knowledge source="ccui-knowledge-store" priority="${priority}">\n` +
    `${note}\n` +
    `${behaviorHints}\n\n` +
    `${body}\n` +
    `</shared-knowledge>\n`
  );
}

/**
 * Format a single knowledge entry as a compact catalog line.
 */
function formatCatalogEntry(entry: KnowledgeEntry): string {
  const shortId = entry.id.slice(0, 8);
  const preview = entry.content.length > 80 ? entry.content.slice(0, 80) + '...' : entry.content;
  const tagsStr = entry.tags.length > 0 ? ` (tags: ${entry.tags.join(', ')})` : '';
  return `- [${shortId}] [${entry.category}] ${preview}${tagsStr}`;
}

/**
 * Format a single knowledge entry as a concise inline line.
 */
function formatEntry(entry: KnowledgeEntry): string {
  const date = entry.updatedAt.slice(0, 10); // YYYY-MM-DD
  const evidenceStr =
    entry.evidence.length > 0 ? ` (evidence: ${entry.evidence.slice(0, 2).join(', ')})` : '';

  return `- [${date}, confidence:${entry.confidence.toFixed(1)}] ${entry.content}${evidenceStr}`;
}
