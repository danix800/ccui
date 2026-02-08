/**
 * Tool message formatting utilities
 * Handles creation and formatting of tool messages for different tool types
 */

import { parsePatch } from './patchParser';

/**
 * Tool call part from Cursor
 */
export interface ToolCallPart {
  toolName?: string;
  toolCallId?: string;
  args?: any;
}

/**
 * Blob interface
 */
export interface Blob {
  id: string;
  sequence?: number;
  rowid?: number;
}

/**
 * Tool message interface
 */
export interface ToolMessage {
  type: 'assistant';
  content: string;
  timestamp: Date;
  blobId: string;
  sequence?: number;
  rowid?: number;
  isToolUse: boolean;
  toolName: string;
  toolId: string;
  toolInput: string | null;
  toolResult: null;
}

/**
 * Edit tool input interface
 */
export interface EditToolInput {
  file_path: string;
  old_string?: string;
  new_string?: string;
  [key: string]: any;
}

/**
 * Read tool input interface
 */
export interface ReadToolInput {
  file_path: string;
}

/**
 * Write tool input interface
 */
export interface WriteToolInput {
  file_path: string;
  content: string;
}

/**
 * Create a tool message with proper format conversion from Cursor to Claude Code format
 * @param part - Tool call part from Cursor
 * @param blobIdx - Current blob index for ordering
 * @param blob - Current blob data
 * @param projectPath - Project path for resolving relative paths
 * @returns Formatted tool message
 */
export function createToolMessage(
  part: ToolCallPart,
  blobIdx: number,
  blob: Blob,
  projectPath: string
): ToolMessage {
  // Map ApplyPatch to Edit for consistency with Claude Code
  let toolName = part.toolName || 'Unknown Tool';
  if (toolName === 'ApplyPatch') {
    toolName = 'Edit';
  }
  const toolId = part.toolCallId || `tool_${blobIdx}`;

  // Create a tool use message with Claude Code format
  // Map Cursor args format to Claude Code format
  let toolInput = part.args;

  if (toolName === 'Edit' && part.args) {
    toolInput = formatEditToolInput(part.args, projectPath);
  } else if (toolName === 'Read' && part.args) {
    toolInput = formatReadToolInput(part.args, projectPath);
  } else if (toolName === 'Write' && part.args) {
    toolInput = formatWriteToolInput(part.args, projectPath);
  }

  return {
    type: 'assistant',
    content: '',
    timestamp: new Date(Date.now() + blobIdx * 1000),
    blobId: blob.id,
    sequence: blob.sequence,
    rowid: blob.rowid,
    isToolUse: true,
    toolName: toolName,
    toolId: toolId,
    toolInput: toolInput ? JSON.stringify(toolInput) : null,
    toolResult: null // Will be filled when we get the tool result
  };
}

/**
 * Format Edit tool input from Cursor ApplyPatch format to Claude Code Edit format
 * @param args - Tool arguments
 * @param projectPath - Project path for resolving relative paths
 * @returns Formatted Edit tool input
 */
function formatEditToolInput(args: any, projectPath: string): EditToolInput {
  if (args.patch) {
    // ApplyPatch uses 'patch' format, convert to Edit format
    const { oldContent, newContent } = parsePatch(args.patch);

    const filePath = args.file_path;
    const absolutePath = filePath && !filePath.startsWith('/')
      ? `${projectPath}/${filePath}`
      : filePath;

    return {
      file_path: absolutePath,
      old_string: oldContent,
      new_string: newContent
    };
  } else {
    // Direct edit format - just resolve path if needed
    const filePath = args.file_path;
    const absolutePath = filePath && !filePath.startsWith('/')
      ? `${projectPath}/${filePath}`
      : filePath;

    return {
      ...args,
      file_path: absolutePath
    };
  }
}

/**
 * Format Read tool input from Cursor to Claude Code format
 * @param args - Tool arguments
 * @param projectPath - Project path for resolving relative paths
 * @returns Formatted Read tool input
 */
function formatReadToolInput(args: any, projectPath: string): ReadToolInput {
  // Map 'path' to 'file_path' and convert relative path to absolute if needed
  const filePath = args.path || args.file_path;
  const absolutePath = filePath && !filePath.startsWith('/')
    ? `${projectPath}/${filePath}`
    : filePath;

  return {
    file_path: absolutePath
  };
}

/**
 * Format Write tool input from Cursor to Claude Code format
 * @param args - Tool arguments
 * @param projectPath - Project path for resolving relative paths
 * @returns Formatted Write tool input
 */
function formatWriteToolInput(args: any, projectPath: string): WriteToolInput {
  // Map fields for Write tool and resolve path
  const filePath = args.path || args.file_path;
  const absolutePath = filePath && !filePath.startsWith('/')
    ? `${projectPath}/${filePath}`
    : filePath;

  return {
    file_path: absolutePath,
    content: args.contents || args.content
  };
}

/**
 * Map tool names from Cursor format to Claude Code format
 * @param cursorToolName - Tool name from Cursor
 * @returns Mapped tool name for Claude Code
 */
export function mapToolName(cursorToolName: string): string {
  const toolMap: Record<string, string> = {
    'ApplyPatch': 'Edit'
    // Add more mappings as needed
  };

  return toolMap[cursorToolName] || cursorToolName;
}