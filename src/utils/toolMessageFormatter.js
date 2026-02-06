/**
 * Tool message formatting utilities
 * Handles creation and formatting of tool messages for different tool types
 */

import { parsePatch } from './patchParser.js';

/**
 * Create a tool message with proper format conversion from Cursor to Claude Code format
 * @param {Object} part - Tool call part from Cursor
 * @param {number} blobIdx - Current blob index for ordering
 * @param {Object} blob - Current blob data
 * @param {string} projectPath - Project path for resolving relative paths
 * @returns {Object} Formatted tool message
 */
export function createToolMessage(part, blobIdx, blob, projectPath) {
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
 * @param {Object} args - Tool arguments
 * @param {string} projectPath - Project path for resolving relative paths
 * @returns {Object} Formatted Edit tool input
 */
function formatEditToolInput(args, projectPath) {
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
 * @param {Object} args - Tool arguments
 * @param {string} projectPath - Project path for resolving relative paths
 * @returns {Object} Formatted Read tool input
 */
function formatReadToolInput(args, projectPath) {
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
 * @param {Object} args - Tool arguments
 * @param {string} projectPath - Project path for resolving relative paths
 * @returns {Object} Formatted Write tool input
 */
function formatWriteToolInput(args, projectPath) {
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
 * @param {string} cursorToolName - Tool name from Cursor
 * @returns {string} Mapped tool name for Claude Code
 */
export function mapToolName(cursorToolName) {
  const toolMap = {
    'ApplyPatch': 'Edit'
    // Add more mappings as needed
  };

  return toolMap[cursorToolName] || cursorToolName;
}