/**
 * Cursor message converter utilities
 * Converts Cursor session messages to Claude Code chat format
 */

import { decodeHtmlEntities } from './htmlUtils';
import { createToolMessage, mapToolName } from './toolMessageFormatter';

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
                toolName = mapToolName(toolName);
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