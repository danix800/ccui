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
 * Tells the agent how to use the catalog: look up full details via get_knowledge.
 */
function buildCatalogBehaviorHints(
  agentType: AgentType,
  injectedCount: number,
  totalAvailable?: number
): string {
  const availableHint =
    totalAvailable && totalAvailable > injectedCount
      ? ` (${injectedCount} matched your task / ${totalAvailable} total in store)`
      : ` (${injectedCount} entries matched your task)`;

  const preamble = `KNOWLEDGE CATALOG — Cross-session memory${availableHint}.
Titles below are index summaries only — full entries contain the actual knowledge (code patterns, decisions, gotchas, etc.).`;

  const readInstruction = `BEFORE starting your task: call get_knowledge(entry_ids=[...]) for any entries whose titles look relevant. Do this first, not after you've already started working.`;

  if (agentType === 'claude') {
    return `
${preamble}
${readInstruction}
These entries complement your local MEMORY.md with cross-session knowledge saved by other agents.`;
  }

  return `
${preamble}
${readInstruction}
You have no other persistent memory — this catalog is your only source of prior context.`;
}

/**
 * Build catalog footer with usage hints.
 */
function buildCatalogFooter(): string {
  return (
    `get_knowledge(entry_ids=["<8-char-id>", ...]) — read full content of entries above.\n` +
    `query_knowledge(query="topic") — search for knowledge not matched in this catalog.\n` +
    `save_knowledge(title="...", content="...", category="...", scope="...") — persist new insights for future sessions.`
  );
}

/**
 * Format knowledge entries as a compact catalog for injection into a session's
 * initial context. Each entry is rendered as a single line with an 8-char ID,
 * category, and a title preview. The model can call
 * `get_knowledge(entry_ids=[...])` to read full details on demand.
 *
 * This is the progressive disclosure pattern:
 * - L0 (always in context): catalog titles
 * - L2 (on demand): get_knowledge for full content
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

  const behaviorHints = buildCatalogBehaviorHints(agentType, entries.length, totalAvailable);

  // Group by scope
  const projectEntries = entries.filter((e) => e.scope.startsWith('project:'));
  const branchEntries = entries.filter((e) => e.scope.startsWith('branch:'));
  const globalEntries = entries.filter((e) => e.scope === 'global');

  const sections: string[] = [];

  const formatLine = `Format: [id] [category] title (tags: ...)  — use id in get_knowledge(entry_ids=["id", ...])`;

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
  const footer = buildCatalogFooter();

  const matched = entries.length;
  const total = totalAvailable ?? matched;

  return (
    `\n<shared-knowledge-catalog source="ccui-knowledge-store" matched="${matched}" total="${total}">\n` +
    `${behaviorHints}\n\n` +
    `${formatLine}\n\n` +
    `${body}\n\n` +
    `${footer}\n` +
    `</shared-knowledge-catalog>\n`
  );
}

/**
 * Format a single knowledge entry as a compact catalog line.
 * Uses entry.title when available, falls back to content[:80] with newlines replaced.
 */
function formatCatalogEntry(entry: KnowledgeEntry): string {
  const shortId = entry.id.slice(0, 8);
  const title = entry.title || entry.content.slice(0, 80).replace(/\n/g, ' ');
  const tagsStr = entry.tags.length > 0 ? ` (tags: ${entry.tags.join(', ')})` : '';
  return `- [${shortId}] [${entry.category}] ${title}${tagsStr}`;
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
