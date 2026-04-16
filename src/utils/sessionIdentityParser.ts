export interface SessionIdentity {
  type: 'parent' | 'child' | 'master';
  sessionId: string;
  projectPath: string;
  rawContent: string;
}

export interface ParsedMessageContent {
  cleanText: string;
  identities: SessionIdentity[];
}

/**
 * Extract session identity blocks from message text.
 *
 * Supports two formats:
 * - New compact: `<!-- session-identity:ROLE session=ID project=PATH -->`
 * - Legacy multi-line: `<!-- session-identity:TYPE-start --> ... <!-- session-identity:TYPE-end -->`
 */
export function extractSessionIdentities(text: string): ParsedMessageContent {
  const identities: SessionIdentity[] = [];

  // New compact format: <!-- session-identity:role session=xxx project=yyy -->
  const compactRegex =
    /<!-- session-identity:(parent|child|master) session=(\S+) project=(\S+) -->/g;
  let compactMatch;
  while ((compactMatch = compactRegex.exec(text)) !== null) {
    identities.push({
      type: compactMatch[1] as 'parent' | 'child' | 'master',
      sessionId: compactMatch[2],
      projectPath: compactMatch[3],
      rawContent: compactMatch[0],
    });
  }

  // Legacy multi-line format: <!-- session-identity:TYPE-start --> ... <!-- session-identity:TYPE-end -->
  const legacyRegex =
    /<!-- session-identity:(parent|child|master)-start -->([\s\S]*?)<!-- session-identity:\1-end -->/g;
  let legacyMatch;
  while ((legacyMatch = legacyRegex.exec(text)) !== null) {
    const type = legacyMatch[1] as 'parent' | 'child' | 'master';
    const content = legacyMatch[2];

    const idMatch = content.match(/`(?:parent|child|master|app)-session-id`:\s*`([^`]+)`/);
    const pathMatch = content.match(/`(?:parent|child|master)-project-path`:\s*`([^`]+)`/);

    identities.push({
      type,
      sessionId: idMatch?.[1] ?? 'unknown',
      projectPath: pathMatch?.[1] ?? 'unknown',
      rawContent: content.trim(),
    });
  }

  // Strip both formats from content
  const cleanText = text
    .replace(/<!-- session-identity:(parent|child|master) session=\S+ project=\S+ -->\n?/g, '')
    .replace(
      /<!-- session-identity:(parent|child|master)-start -->[\s\S]*?<!-- session-identity:\1-end -->/g,
      ''
    )
    .trim();

  // Filter out template/example entries with placeholder values
  const validIdentities = identities.filter((id) => !id.sessionId.includes('{'));

  return { cleanText, identities: validIdentities };
}
