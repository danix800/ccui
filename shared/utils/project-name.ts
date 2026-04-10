/**
 * Encode a project path to the projectName format used by Claude CLI
 * for filesystem storage under ~/.claude/projects/{projectName}/.
 *
 * This is an internal encoding detail — external APIs should use projectPath.
 * Must stay in sync with Claude CLI's convention.
 */
export function pathToProjectName(projectPath: string): string {
  return projectPath.replace(/[\\/:\s~_.]/g, '-');
}
