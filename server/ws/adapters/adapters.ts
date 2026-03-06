/**
 * WebSocket Event Adapters
 *
 * This module provides adapter functions that transform provider-specific
 * WebSocket events into the unified WsEvent contract defined in shared/models.
 *
 * Each adapter function:
 * - Takes unknown input (provider-specific event)
 * - Returns WsEvent[] (array to handle cases where one provider event maps to multiple contract events)
 * - Handles malformed input gracefully (returns empty array)
 * - Adds timestamps if not present
 */

// Re-export all adapter functions for easy import
export * from '@server/ws/adapters/index';
