import type { KnowledgeEntry } from '@server/database/knowledge';

/**
 * Agent types and their relationship to knowledge priority.
 * - claude-code: Has native memory (MEMORY.md + topic files) → knowledge is supplementary
 * - codex/opencode/cursor: No persistent memory → knowledge is primary
 */
type AgentType = 'claude' | 'codex' | 'opencode' | 'cursor';

const MAX_KNOWLEDGE_CHARS = 4000; // ~1000 tokens

/**
 * Format knowledge entries into a <shared-knowledge> block for injection
 * into a session's initial context.
 *
 * Groups entries by scope (project first, then global), includes
 * metadata inline (date, confidence, evidence), and respects a character
 * limit to avoid context bloat.
 *
 * Returns empty string if no entries.
 */
export function formatKnowledgeForContext(
  entries: KnowledgeEntry[],
  agentType: AgentType = 'claude',
  maxChars: number = MAX_KNOWLEDGE_CHARS
): string {
  if (entries.length === 0) return '';

  const priority = agentType === 'claude' ? 'supplementary' : 'primary';

  const note =
    priority === 'supplementary'
      ? `NOTE: Your local auto-memory (MEMORY.md, topic files) takes precedence
for project-specific facts. These entries provide cross-project and
cross-session context that your local memory may not have.`
      : `NOTE: These entries are your persistent memory across sessions.
Use them as context for your work. You can save new knowledge
using the save_knowledge tool.`;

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
    `${note}\n\n` +
    `${body}\n` +
    `</shared-knowledge>\n`
  );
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
