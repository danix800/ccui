import { z } from 'zod';

// ============================================================================
// SESSION MESSAGES DTOs (API boundaries)
// ============================================================================

export const ToolResultTextPartSchema = z
  .object({
    type: z.literal('text'),
    text: z.string(),
  })
  .catchall(z.unknown());

export const ToolResultContentPartSchema = z
  .object({
    type: z.string(),
    text: z.string().optional(),
  })
  .catchall(z.unknown());

export type ToolResultTextPart = z.infer<typeof ToolResultTextPartSchema>;
export type ToolResultContentPart = z.infer<typeof ToolResultContentPartSchema>;

const ContentBlockDtoSchema = z
  .object({
    // Keep `type` open for provider-specific blocks such as
    // `thinking`, `redacted_thinking`, and newer tool/event payloads.
    type: z.string(),
    text: z.string().optional(),
    tool_use_id: z.string().optional(),
    id: z.string().optional(),
    name: z.string().optional(),
    input: z.record(z.string(), z.unknown()).optional(),
    is_error: z.boolean().optional(),
    source: z
      .object({
        type: z.string().optional(),
        media_type: z.string().optional(),
        data: z.string().optional(),
      })
      .catchall(z.unknown())
      .optional(),
    // Anthropic tool_result blocks may return structured content arrays
    // (e.g. [{ type: 'text', text: '...' }]) instead of plain strings.
    content: z.union([z.string(), z.array(ToolResultContentPartSchema)]).optional(),
  })
  .catchall(z.unknown());

const SessionMessageInnerSchema = z
  .object({
    role: z.string(),
    content: z.union([z.string(), z.array(ContentBlockDtoSchema)]),
  })
  .strict();

/**
 * Canonical message DTO for session message lists.
 *
 * This is intentionally aligned with the client-side `RawMessage` shape used by
 * `convertSessionMessages` (timestamp + optional `message` + optional tool fields).
 */
export const SessionMessageDtoSchema = z
  .object({
    id: z.string().optional(),
    timestamp: z.string().optional(),
    type: z.string().optional(),
    message: SessionMessageInnerSchema.optional(),
    toolName: z.string().optional(),
    toolInput: z.unknown().optional(),
    toolCallId: z.string().optional(),
    output: z.string().optional(),
    toolUseResult: z.unknown().optional(),
    parentToolUseId: z.string().optional(),
    agentId: z.string().optional(),
    /** JSONL parentUuid — links to the parent entry's uuid for tree reconstruction */
    parentUuid: z.string().optional(),
    /** Whether this message is from a subagent sidechain */
    isSidechain: z.boolean().optional(),
    /** JSONL subtype — e.g. 'compact_boundary' for compact dividers */
    subtype: z.string().optional(),
    /** Logical parent UUID linking across compact segments */
    logicalParentUuid: z.string().optional(),
    /** Whether this entry is the AI-generated compact summary */
    isCompactSummary: z.boolean().optional(),
    /** Compact boundary metadata — trigger type and pre-compact token count */
    compactTrigger: z.string().optional(),
    compactPreTokens: z.number().optional(),
    cwd: z.string().optional(),
    /** Frontend-generated message ID embedded in JSONL for injection card matching */
    clientMessageId: z.string().optional(),
  })
  .strict();

export type SessionMessageDto = z.infer<typeof SessionMessageDtoSchema>;

export const SessionMessagesResponseDtoSchema = z
  .object({
    success: z.boolean().optional(),
    messages: z.array(SessionMessageDtoSchema),
    hasMore: z.boolean().optional(),
    total: z.number().optional(),
    offset: z.number().optional(),
    limit: z.number().optional(),
    tokenUsage: z.unknown().optional(),
    paginatedMainCount: z.number().optional(),
  })
  .strict();

export type SessionMessagesResponseDto = z.infer<typeof SessionMessagesResponseDtoSchema>;

// ============================================================================
// CURSOR SESSION DETAIL (used for cursor message conversion)
// ============================================================================

export const CursorBlobDtoSchema = z
  .object({
    id: z.string(),
    content: z.unknown(),
    sequence: z.number().optional(),
    rowid: z.number().optional(),
  })
  .strict();

export type CursorBlobDto = z.infer<typeof CursorBlobDtoSchema>;

export const CursorSessionDetailResponseSchema = z
  .object({
    success: z.boolean().optional(),
    session: z
      .object({
        id: z.string().optional(),
        projectPath: z.string().optional(),
        messages: z.array(CursorBlobDtoSchema).optional(),
      })
      .strict(),
  })
  .strict();

export type CursorSessionDetailResponse = z.infer<typeof CursorSessionDetailResponseSchema>;

// ============================================================================
// SESSION OUTLINE DTOs
// ============================================================================

export const OutlineDetailSchema = z.enum(['user_only', 'with_reply', 'with_all_text', 'full']);
export type OutlineDetail = z.infer<typeof OutlineDetailSchema>;

export const OutlineEntryDtoSchema = z.object({
  id: z.string(),
  content: z.string(),
  role: z.enum(['user', 'assistant']),
  timestamp: z.string(),
  globalIndex: z.number(),
  messageType: z.enum(['text', 'tool_use', 'tool_result', 'thinking', 'compact_boundary']),
  toolName: z.string().optional(),
  /** JSONL uuid for branch path matching */
  uuid: z.string().optional(),
  // tree extension (reserved)
  parentId: z.string().optional(),
  branchId: z.string().optional(),
  depth: z.number().optional(),
  /** Frontend-only: index into convertedMessages array for virtuoso scrollToIndex */
  messageIndex: z.number().optional(),
});
export type OutlineEntryDto = z.infer<typeof OutlineEntryDtoSchema>;

export const OutlineResponseDtoSchema = z.object({
  entries: z.array(OutlineEntryDtoSchema),
  totalMessages: z.number(),
  totalUserMessages: z.number(),
  sessionId: z.string(),
  detail: OutlineDetailSchema,
});
export type OutlineResponseDto = z.infer<typeof OutlineResponseDtoSchema>;

// ============================================================================
// OUTLINE TREE DTOs (Phase 2 — Forest/Branch audit view)
// ============================================================================

export const OutlineNodeTypeSchema = z.enum([
  'user',
  'assistant',
  'system',
  'compact_boundary',
  'compact_summary',
  'fork_point',
  'branch',
  'segment',
]);
export type OutlineNodeType = z.infer<typeof OutlineNodeTypeSchema>;

export const ForkTypeSchema = z.enum([
  'rewind',
  'parallel_tools',
  'auto_continue',
  'multi_turn',
  'background_task',
  'compact',
  'hook_attachment',
  'unknown',
]);
export type ForkType = z.infer<typeof ForkTypeSchema>;

export const CompactMetadataSchema = z.object({
  trigger: z.enum(['manual', 'auto']),
  preTokens: z.number().optional(),
  logicalParentUuid: z.string().optional(),
});

export const BranchStatsSchema = z.object({
  messageCount: z.number(),
  timeSpan: z.string().optional(),
});

export interface OutlineTreeNode {
  id: string;
  type: OutlineNodeType;
  content: string;
  timestamp?: string;
  children: OutlineTreeNode[];
  depth: number;
  forkType?: ForkType;
  isActiveBranch?: boolean;
  isCollapsed?: boolean;
  role?: 'user' | 'assistant';
  messageType?: 'text' | 'tool_use' | 'tool_result' | 'thinking';
  toolName?: string;
  globalIndex?: number;
  compactMetadata?: z.infer<typeof CompactMetadataSchema>;
  branchStats?: z.infer<typeof BranchStatsSchema>;
}

// Recursive schema requires lazy()
export const OutlineTreeNodeSchema: z.ZodType<OutlineTreeNode> = z.lazy(() =>
  z.object({
    id: z.string(),
    type: OutlineNodeTypeSchema,
    content: z.string(),
    timestamp: z.string().optional(),
    children: z.array(OutlineTreeNodeSchema),
    depth: z.number(),
    forkType: ForkTypeSchema.optional(),
    isActiveBranch: z.boolean().optional(),
    isCollapsed: z.boolean().optional(),
    role: z.enum(['user', 'assistant']).optional(),
    messageType: z.enum(['text', 'tool_use', 'tool_result', 'thinking']).optional(),
    toolName: z.string().optional(),
    globalIndex: z.number().optional(),
    compactMetadata: CompactMetadataSchema.optional(),
    branchStats: BranchStatsSchema.optional(),
  })
);

export const OutlineForestResponseSchema = z.object({
  segments: z.array(OutlineTreeNodeSchema),
  totalMessages: z.number(),
  totalSegments: z.number(),
  totalBranches: z.number(),
  totalForks: z.number(),
  sessionId: z.string(),
  detail: OutlineDetailSchema,
});
export type OutlineForestResponse = z.infer<typeof OutlineForestResponseSchema>;

// ============================================================================
// RAW JSONL OUTLINE DTOs (Phase 3 — Raw message debugging view)
// ============================================================================

export const RawJsonlFileSchema = z.object({
  id: z.string(),
  label: z.string(),
  entryCount: z.number(),
  path: z.string().optional(),
});
export type RawJsonlFile = z.infer<typeof RawJsonlFileSchema>;

export const RawOutlineEntrySchema = z.object({
  globalIndex: z.number(),
  type: z.string(),
  subtype: z.string().optional(),
  role: z.string().optional(),
  uuid: z.string().optional(),
  parentUuid: z.string().nullable().optional(),
  logicalParentUuid: z.string().optional(),
  timestamp: z.string().optional(),
  summary: z.string(),
  raw: z.record(z.string(), z.unknown()),
  parentIndex: z.number().optional(),
  logicalParentIndex: z.number().optional(),
  childCount: z.number().optional(),
  forkType: ForkTypeSchema.optional(),
});
export type RawOutlineEntry = z.infer<typeof RawOutlineEntrySchema>;

export const RawOutlineResponseSchema = z.object({
  entries: z.array(RawOutlineEntrySchema),
  total: z.number(),
  totalUnfiltered: z.number(),
  hasMore: z.boolean(),
  files: z.array(RawJsonlFileSchema),
  currentFile: z.string(),
  availableTypes: z.array(z.string()),
});
export type RawOutlineResponse = z.infer<typeof RawOutlineResponseSchema>;
