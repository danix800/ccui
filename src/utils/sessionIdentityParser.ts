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
 * Detects <!-- session-identity:TYPE-start --> ... <!-- session-identity:TYPE-end -->
 * where TYPE is parent, child, or master.
 */
export function extractSessionIdentities(text: string): ParsedMessageContent {
  const identities: SessionIdentity[] = [];

  const regex =
    /<!-- session-identity:(parent|child|master)-start -->([\s\S]*?)<!-- session-identity:\1-end -->/g;

  let match;
  while ((match = regex.exec(text)) !== null) {
    const type = match[1] as 'parent' | 'child' | 'master';
    const content = match[2];

    const idMatch = content.match(/`(?:parent|child|master|app)-session-id`:\s*`([^`]+)`/);
    const pathMatch = content.match(/`(?:parent|child|master)-project-path`:\s*`([^`]+)`/);

    identities.push({
      type,
      sessionId: idMatch?.[1] ?? 'unknown',
      projectPath: pathMatch?.[1] ?? 'unknown',
      rawContent: content.trim(),
    });
  }

  const cleanText = text
    .replace(
      /<!-- session-identity:(parent|child|master)-start -->[\s\S]*?<!-- session-identity:\1-end -->/g,
      ''
    )
    .trim();

  // Filter out template/example entries with placeholder values
  const validIdentities = identities.filter(
    (id) => !id.sessionId.includes('{') && id.sessionId !== 'unknown'
  );

  return { cleanText, identities: validIdentities };
}
