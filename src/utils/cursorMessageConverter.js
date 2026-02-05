/**
 * Cursor message converter utilities
 * Converts Cursor session messages to Claude Code chat format
 */

import { decodeHtmlEntities } from './htmlUtils';

/**
 * Convert Cursor session messages to chat format
 * @param {string} projectPath - The project path for resolving relative paths
 * @param {Array} blobs - Raw Cursor message blobs
 * @returns {Array} Converted messages in chat format
 */
export function convertCursorMessages(projectPath, blobs) {
  const converted = [];
  const toolUseMap = {}; // Map to store tool uses by ID for linking results

  // First pass: process all messages maintaining order
  for (let blobIdx = 0; blobIdx < blobs.length; blobIdx++) {
    const blob = blobs[blobIdx];
    const content = blob.content;
    let text = '';
    let role = 'assistant';
    let reasoningText = null;

    try {
      // Handle different Cursor message formats
      if (content?.role && content?.content) {
        // Direct format: {"role":"user","content":[{"type":"text","text":"..."}]}
        // Skip system messages
        if (content.role === 'system') {
          continue;
        }

        // Handle tool messages
        if (content.role === 'tool') {
          // Tool result format - find the matching tool use message and update it
          if (Array.isArray(content.content)) {
            for (const item of content.content) {
              if (item?.type === 'tool-result') {
                // Map ApplyPatch to Edit for consistency
                let toolName = item.toolName || 'Unknown Tool';
                if (toolName === 'ApplyPatch') {
                  toolName = 'Edit';
                }
                const toolCallId = item.toolCallId || content.id;
                const result = item.result || '';

                // Store the tool result to be linked later
                if (toolUseMap[toolCallId]) {
                  toolUseMap[toolCallId].toolResult = {
                    content: result,
                    isError: false
                  };
                } else {
                  // No matching tool use found, create a standalone result message
                  converted.push({
                    type: 'assistant',
                    content: '',
                    timestamp: new Date(Date.now() + blobIdx * 1000),
                    blobId: blob.id,
                    sequence: blob.sequence,
                    rowid: blob.rowid,
                    isToolUse: true,
                    toolName: toolName,
                    toolId: toolCallId,
                    toolInput: null,
                    toolResult: {
                      content: result,
                      isError: false
                    }
                  });
                }
              }
            }
          }
          continue; // Don't add tool messages as regular messages
        } else {
          // User or assistant messages
          role = content.role === 'user' ? 'user' : 'assistant';

          if (Array.isArray(content.content)) {
            // Extract text, reasoning, and tool calls from content array
            const textParts = [];

            for (const part of content.content) {
              if (part?.type === 'text' && part?.text) {
                textParts.push(decodeHtmlEntities(part.text));
              } else if (part?.type === 'reasoning' && part?.text) {
                // Handle reasoning type - will be displayed in a collapsible section
                reasoningText = decodeHtmlEntities(part.text);
              } else if (part?.type === 'tool-call') {
                // First, add any text/reasoning we've collected so far as a message
                if (textParts.length > 0 || reasoningText) {
                  converted.push({
                    type: role,
                    content: textParts.join('\n'),
                    reasoning: reasoningText,
                    timestamp: new Date(Date.now() + blobIdx * 1000),
                    blobId: blob.id,
                    sequence: blob.sequence,
                    rowid: blob.rowid
                  });
                  textParts.length = 0;
                  reasoningText = null;
                }

                // Tool call in assistant message - format like Claude Code
                const toolMessage = createToolMessage(part, blobIdx, blob, projectPath);
                converted.push(toolMessage);
                toolUseMap[toolMessage.toolId] = toolMessage; // Store for linking results
              } else if (part?.type === 'tool_use') {
                // Old format support
                if (textParts.length > 0 || reasoningText) {
                  converted.push({
                    type: role,
                    content: textParts.join('\n'),
                    reasoning: reasoningText,
                    timestamp: new Date(Date.now() + blobIdx * 1000),
                    blobId: blob.id,
                    sequence: blob.sequence,
                    rowid: blob.rowid
                  });
                  textParts.length = 0;
                  reasoningText = null;
                }

                const toolName = part.name || 'Unknown Tool';
                const toolId = part.id || `tool_${blobIdx}`;

                const toolMessage = {
                  type: 'assistant',
                  content: '',
                  timestamp: new Date(Date.now() + blobIdx * 1000),
                  blobId: blob.id,
                  sequence: blob.sequence,
                  rowid: blob.rowid,
                  isToolUse: true,
                  toolName: toolName,
                  toolId: toolId,
                  toolInput: part.input ? JSON.stringify(part.input) : null,
                  toolResult: null
                };
                converted.push(toolMessage);
                toolUseMap[toolId] = toolMessage;
              } else if (typeof part === 'string') {
                textParts.push(part);
              }
            }

            // Add any remaining text/reasoning
            if (textParts.length > 0) {
              text = textParts.join('\n');
              if (reasoningText && !text) {
                // Just reasoning, no text
                converted.push({
                  type: role,
                  content: '',
                  reasoning: reasoningText,
                  timestamp: new Date(Date.now() + blobIdx * 1000),
                  blobId: blob.id,
                  sequence: blob.sequence,
                  rowid: blob.rowid
                });
                text = ''; // Clear to avoid duplicate
              }
            } else {
              text = '';
            }
          } else if (typeof content.content === 'string') {
            text = content.content;
          }
        }
      } else if (content?.message?.role && content?.message?.content) {
        // Nested message format
        if (content.message.role === 'system') {
          continue;
        }
        role = content.message.role === 'user' ? 'user' : 'assistant';
        if (Array.isArray(content.message.content)) {
          text = content.message.content
            .map(p => (typeof p === 'string' ? p : (p?.text || '')))
            .filter(Boolean)
            .join('\n');
        } else if (typeof content.message.content === 'string') {
          text = content.message.content;
        }
      }
    } catch (e) {
      console.log('Error parsing blob content:', e);
    }

    if (text && text.trim()) {
      const message = {
        type: role,
        content: text,
        timestamp: new Date(Date.now() + blobIdx * 1000),
        blobId: blob.id,
        sequence: blob.sequence,
        rowid: blob.rowid
      };

      // Add reasoning if we have it
      if (reasoningText) {
        message.reasoning = reasoningText;
      }

      converted.push(message);
    }
  }

  // Sort messages by sequence/rowid to maintain chronological order
  converted.sort((a, b) => {
    // First sort by sequence if available (clean 1,2,3... numbering)
    if (a.sequence !== undefined && b.sequence !== undefined) {
      return a.sequence - b.sequence;
    }
    // Then try rowid (original SQLite row IDs)
    if (a.rowid !== undefined && b.rowid !== undefined) {
      return a.rowid - b.rowid;
    }
    // Fallback to timestamp
    return new Date(a.timestamp) - new Date(b.timestamp);
  });

  return converted;
}

/**
 * Create a tool message with proper format conversion
 * @param {Object} part - Tool call part
 * @param {number} blobIdx - Current blob index
 * @param {Object} blob - Current blob
 * @param {string} projectPath - Project path for resolving relative paths
 * @returns {Object} Formatted tool message
 */
function createToolMessage(part, blobIdx, blob, projectPath) {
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
    // ApplyPatch uses 'patch' format, convert to Edit format
    if (part.args.patch) {
      // Parse the patch to extract old and new content
      const { oldContent, newContent } = parsePatch(part.args.patch);

      const filePath = part.args.file_path;
      const absolutePath = filePath && !filePath.startsWith('/')
        ? `${projectPath}/${filePath}`
        : filePath;
      toolInput = {
        file_path: absolutePath,
        old_string: oldContent,
        new_string: newContent
      };
    } else {
      // Direct edit format
      toolInput = part.args;
    }
  } else if (toolName === 'Read' && part.args) {
    // Map 'path' to 'file_path'
    // Convert relative path to absolute if needed
    const filePath = part.args.path || part.args.file_path;
    const absolutePath = filePath && !filePath.startsWith('/')
      ? `${projectPath}/${filePath}`
      : filePath;
    toolInput = {
      file_path: absolutePath
    };
  } else if (toolName === 'Write' && part.args) {
    // Map fields for Write tool
    const filePath = part.args.path || part.args.file_path;
    const absolutePath = filePath && !filePath.startsWith('/')
      ? `${projectPath}/${filePath}`
      : filePath;
    toolInput = {
      file_path: absolutePath,
      content: part.args.contents || part.args.content
    };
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
 * Parse a patch string to extract old and new content
 * @param {string} patch - The patch string
 * @returns {Object} Object with oldContent and newContent
 */
function parsePatch(patch) {
  const patchLines = patch.split('\n');
  let oldLines = [];
  let newLines = [];
  let inPatch = false;

  for (const line of patchLines) {
    if (line.startsWith('@@')) {
      inPatch = true;
    } else if (inPatch) {
      if (line.startsWith('-')) {
        oldLines.push(line.substring(1));
      } else if (line.startsWith('+')) {
        newLines.push(line.substring(1));
      } else if (line.startsWith(' ')) {
        // Context line - add to both
        oldLines.push(line.substring(1));
        newLines.push(line.substring(1));
      }
    }
  }

  return {
    oldContent: oldLines.join('\n') || patch,
    newContent: newLines.join('\n') || patch
  };
}