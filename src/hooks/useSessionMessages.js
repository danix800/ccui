/**
 * useSessionMessages.js - Hook for managing session message loading and conversion
 *
 * Handles:
 * - Loading session messages from API with pagination
 * - Loading Cursor session messages from SQLite
 * - Converting raw messages to display format
 * - Managing loading states and pagination metadata
 */

import { useState, useCallback, useRef, useMemo } from 'react';
import { api, authenticatedFetch } from '../utils/api';
import { convertCursorMessages } from '../utils/cursorMessageConverter';
import { decodeHtmlEntities } from '../utils/htmlUtils';
import { unescapeWithMathProtection } from '../components/chat/Markdown';

const MESSAGES_PER_PAGE = 100;

/**
 * Hook for managing session messages with pagination and conversion
 * @param {Function} setTokenBudget - Function to set token budget from API response
 * @returns {Object} Hook object with state and methods
 */
export function useSessionMessages(setTokenBudget) {
  const [sessionMessages, setSessionMessages] = useState([]);
  const [isLoadingSessionMessages, setIsLoadingSessionMessages] = useState(false);
  const [isLoadingMoreMessages, setIsLoadingMoreMessages] = useState(false);
  const [messagesOffset, setMessagesOffset] = useState(0);
  const messagesOffsetRef = useRef(0);  // Ref to track offset for stable callback
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [totalMessages, setTotalMessages] = useState(0);

  /**
   * Load session messages from API with pagination
   * @param {string} projectName - The project name
   * @param {string} sessionId - The session ID
   * @param {boolean} loadMore - Whether this is loading more messages (pagination)
   * @param {string} provider - The provider ('claude', 'cursor', 'codex')
   * @returns {Array} Array of loaded messages
   */
  const loadSessionMessages = useCallback(async (projectName, sessionId, loadMore = false, provider = 'claude') => {
    if (!projectName || !sessionId) return [];

    const isInitialLoad = !loadMore;
    if (isInitialLoad) {
      setIsLoadingSessionMessages(true);
    } else {
      setIsLoadingMoreMessages(true);
    }

    try {
      // For initial load, always use offset 0; for loadMore, use current offset from ref
      const currentOffset = loadMore ? messagesOffsetRef.current : 0;
      const response = await api.sessionMessages(projectName, sessionId, MESSAGES_PER_PAGE, currentOffset, provider);
      if (!response.ok) {
        throw new Error('Failed to load session messages');
      }
      const data = await response.json();

      // Extract token usage if present (Codex includes it in messages response)
      if (isInitialLoad && data.tokenUsage && setTokenBudget) {
        setTokenBudget(data.tokenUsage);
      }

      // Handle paginated response
      if (data.hasMore !== undefined) {
        setHasMoreMessages(data.hasMore);
        setTotalMessages(data.total);
        const newOffset = loadMore
          ? currentOffset + (data.messages?.length || 0)
          : (data.messages?.length || 0);
        messagesOffsetRef.current = newOffset;
        setMessagesOffset(newOffset);
        return data.messages || [];
      } else {
        // Backward compatibility for non-paginated response
        const messages = data.messages || [];
        setHasMoreMessages(false);
        setTotalMessages(messages.length);
        messagesOffsetRef.current = 0;
        return messages;
      }
    } catch (error) {
      console.error('Error loading session messages:', error);
      return [];
    } finally {
      if (isInitialLoad) {
        setIsLoadingSessionMessages(false);
      } else {
        setIsLoadingMoreMessages(false);
      }
    }
  }, [setTokenBudget]);  // setTokenBudget in deps

  /**
   * Load Cursor session messages from SQLite via backend
   * @param {string} projectPath - The project path
   * @param {string} sessionId - The session ID
   * @returns {Array} Array of converted Cursor messages
   */
  const loadCursorSessionMessages = useCallback(async (projectPath, sessionId) => {
    if (!projectPath || !sessionId) return [];
    setIsLoadingSessionMessages(true);
    try {
      const url = `/api/cursor/sessions/${encodeURIComponent(sessionId)}?projectPath=${encodeURIComponent(projectPath)}`;
      const res = await authenticatedFetch(url);
      if (!res.ok) return [];
      const data = await res.json();
      const blobs = data?.session?.messages || [];

      // Use the extracted converter
      const converted = convertCursorMessages(projectPath, blobs);
      return converted;
    } catch (e) {
      console.error('Error loading Cursor session messages:', e);
      return [];
    } finally {
      setIsLoadingSessionMessages(false);
    }
  }, []);

  /**
   * Convert raw session messages to display format
   * @param {Array} rawMessages - Raw messages from API
   * @returns {Array} Converted messages for display
   */
  const convertSessionMessages = useCallback((rawMessages) => {
    const converted = [];
    const toolResults = new Map(); // Map tool_use_id to tool result

    // First pass: collect all tool results
    for (const msg of rawMessages) {
      if (msg.message?.role === 'user' && Array.isArray(msg.message?.content)) {
        for (const part of msg.message.content) {
          if (part.type === 'tool_result') {
            toolResults.set(part.tool_use_id, {
              content: part.content,
              isError: part.is_error,
              timestamp: new Date(msg.timestamp || Date.now()),
              // Extract structured tool result data (e.g., for Grep, Glob)
              toolUseResult: msg.toolUseResult || null
            });
          }
        }
      }
    }

    // Second pass: process messages and attach tool results to tool uses
    for (const msg of rawMessages) {
      // Handle user messages
      if (msg.message?.role === 'user' && msg.message?.content) {
        let content = '';
        let messageType = 'user';

        if (Array.isArray(msg.message.content)) {
          // Handle array content, but skip tool results (they're attached to tool uses)
          const textParts = [];
          const imageParts = []; // Collect base64 images from content

          for (const part of msg.message.content) {
            if (part.type === 'text') {
              textParts.push(decodeHtmlEntities(part.text));
            } else if (part.type === 'image' && part.source?.type === 'base64') {
              // Handle base64 image content blocks
              imageParts.push({
                type: 'base64',
                mediaType: part.source.media_type,
                data: part.source.data
              });
            }
            // Skip tool_result parts - they're handled in the first pass
          }

          content = textParts.join('\n');

          // Store images for later use
          if (imageParts.length > 0) {
            msg._extractedBase64Images = imageParts;
          }
        } else if (typeof msg.message.content === 'string') {
          content = decodeHtmlEntities(msg.message.content);
        } else {
          content = decodeHtmlEntities(String(msg.message.content));
        }

        // Check if this message is from AI Master (has special marker)
        const AI_MASTER_MARKER = '[AI Master] ';
        const isFromAIMaster = content.startsWith(AI_MASTER_MARKER);
        if (isFromAIMaster) {
          // Remove the marker from content
          content = content.slice(AI_MASTER_MARKER.length);
        }

        // Skip command messages, system messages, and empty content
        const shouldSkip = !content ||
                          content.startsWith('<command-name>') ||
                          content.startsWith('<command-message>') ||
                          content.startsWith('<command-args>') ||
                          content.startsWith('<local-command-stdout>') ||
                          content.startsWith('<system-reminder>') ||
                          content.startsWith('Caveat:') ||
                          content.startsWith('This session is being continued from a previous') ||
                          content.startsWith('[Request interrupted');

        if (!shouldSkip) {
          // Check if this is skill content (injected by Claude Code after Skill tool call)
          const isSkillContent = content.startsWith('Base directory for this skill:');

          // Extract skill name from the content if it's skill content
          let skillName = null;
          if (isSkillContent) {
            // Try to extract skill name from path like "/Users/.../skills/agent-browser"
            const pathMatch = content.match(/Base directory for this skill:\s*([^\n]+)/);
            if (pathMatch) {
              const pathParts = pathMatch[1].trim().split('/');
              skillName = pathParts[pathParts.length - 1] || 'Skill';
            }
          }

          // Unescape with math formula protection
          content = unescapeWithMathProtection(content);

          // Extract image paths from the message content if present
          // The Claude SDK adds image paths in the format:
          // [Images provided at the following paths:]
          // 1. /path/to/image_0.png
          // 2. /path/to/image_1.png
          let extractedImages = [];
          let displayContent = content;
          const imagePathsMatch = content.match(/\n\n\[Images provided at the following paths:\]\n([\s\S]*?)$/);
          if (imagePathsMatch) {
            // Remove the image paths section from display content
            displayContent = content.replace(/\n\n\[Images provided at the following paths:\]\n[\s\S]*?$/, '');
            // Extract individual image paths
            const pathLines = imagePathsMatch[1].trim().split('\n');
            for (const line of pathLines) {
              // Match pattern like "1. /path/to/image.png" or just "/path/to/image.png"
              const pathMatch = line.match(/^\d+\.\s*(.+)$/) || line.match(/^(.+\.(?:png|jpg|jpeg|gif|webp))$/i);
              if (pathMatch) {
                const imagePath = pathMatch[1].trim();
                extractedImages.push({
                  path: imagePath,
                  name: imagePath.split('/').pop() || 'image'
                });
              }
            }
          }

          converted.push({
            type: messageType,
            content: displayContent,
            timestamp: msg.timestamp || new Date().toISOString(),
            isSkillContent: isSkillContent,
            skillName: skillName,
            isFromAIMaster: isFromAIMaster,
            // Include extracted image paths for lazy loading
            imagePaths: extractedImages.length > 0 ? extractedImages : undefined,
            // Include base64 images extracted from content blocks
            base64Images: msg._extractedBase64Images || undefined
          });
        }
      }

      // Handle thinking messages (Codex reasoning)
      else if (msg.type === 'thinking' && msg.message?.content) {
        converted.push({
          type: 'assistant',
          content: unescapeWithMathProtection(msg.message.content),
          timestamp: msg.timestamp || new Date().toISOString(),
          isThinking: true
        });
      }

      // Handle tool_use messages (Codex function calls)
      else if (msg.type === 'tool_use' && msg.toolName) {
        converted.push({
          type: 'assistant',
          content: '',
          timestamp: msg.timestamp || new Date().toISOString(),
          isToolUse: true,
          toolName: msg.toolName,
          toolInput: msg.toolInput || '',
          toolCallId: msg.toolCallId
        });
      }

      // Handle tool_result messages (Codex function outputs)
      else if (msg.type === 'tool_result') {
        // Find the matching tool_use by callId, or the last tool_use without a result
        for (let i = converted.length - 1; i >= 0; i--) {
          if (converted[i].isToolUse && !converted[i].toolResult) {
            if (!msg.toolCallId || converted[i].toolCallId === msg.toolCallId) {
              converted[i].toolResult = {
                content: msg.output || '',
                isError: false
              };
              break;
            }
          }
        }
      }

      // Handle assistant messages
      else if (msg.message?.role === 'assistant' && msg.message?.content) {
        if (Array.isArray(msg.message.content)) {
          for (const part of msg.message.content) {
            if (part.type === 'text') {
              // Unescape with math formula protection
              let text = part.text;
              if (typeof text === 'string') {
                text = unescapeWithMathProtection(text);
              }
              converted.push({
                type: 'assistant',
                content: text,
                timestamp: msg.timestamp || new Date().toISOString()
              });
            } else if (part.type === 'tool_use') {
              // Get the corresponding tool result
              const toolResult = toolResults.get(part.id);

              converted.push({
                type: 'assistant',
                content: '',
                timestamp: msg.timestamp || new Date().toISOString(),
                isToolUse: true,
                toolName: part.name,
                toolInput: JSON.stringify(part.input),
                toolResult: toolResult ? {
                  content: typeof toolResult.content === 'string' ? toolResult.content : JSON.stringify(toolResult.content),
                  isError: toolResult.isError,
                  toolUseResult: toolResult.toolUseResult
                } : null,
                toolError: toolResult?.isError || false,
                toolResultTimestamp: toolResult?.timestamp || new Date()
              });
            }
          }
        } else if (typeof msg.message.content === 'string') {
          // Unescape with math formula protection
          let text = msg.message.content;
          text = unescapeWithMathProtection(text);
          converted.push({
            type: 'assistant',
            content: text,
            timestamp: msg.timestamp || new Date().toISOString()
          });
        }
      }
    }

    // Add unique IDs to all messages for stable React keys
    converted.forEach((msg, idx) => {
      msg.id = `${msg.timestamp || idx}-${idx}`;
    });

    return converted;
  }, []);

  // Memoize expensive convertSessionMessages operation
  const convertedMessages = useMemo(() => {
    return convertSessionMessages(sessionMessages);
  }, [sessionMessages, convertSessionMessages]);

  return {
    // State
    sessionMessages,
    setSessionMessages,
    isLoadingSessionMessages,
    isLoadingMoreMessages,
    messagesOffset,
    messagesOffsetRef,
    hasMoreMessages,
    totalMessages,
    convertedMessages,

    // Methods
    loadSessionMessages,
    loadCursorSessionMessages,
    convertSessionMessages,

    // Setters for external use
    setIsLoadingSessionMessages,
    setIsLoadingMoreMessages,
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages
  };
}