/**
 * Tool Type Registry
 *
 * Provides typed schemas for common Claude Code tools.
 * This enables better type safety when processing tool calls and results.
 */

import { z } from 'zod';

// ============================================================================
// Common Tool Schemas
// ============================================================================

/**
 * Read tool - Reads a file from the local filesystem
 */
export const ReadToolInputSchema = z.object({
  file_path: z.string().describe('The absolute path to the file to read'),
  limit: z.number().optional().describe('The number of lines to read'),
  offset: z.number().optional().describe('The line number to start reading from'),
});

export const ReadToolOutputSchema = z.string().describe('The contents of the file');

/**
 * Write tool - Writes a file to the local filesystem
 */
export const WriteToolInputSchema = z.object({
  file_path: z.string().describe('The absolute path to the file to write'),
  content: z.string().describe('The content to write to the file'),
});

export const WriteToolOutputSchema = z.object({
  success: z.boolean(),
  path: z.string(),
});

/**
 * Edit tool - Performs exact string replacements in files
 */
export const EditToolInputSchema = z.object({
  file_path: z.string().describe('The absolute path to the file to modify'),
  old_string: z.string().describe('The text to replace'),
  new_string: z.string().describe('The text to replace it with'),
  replace_all: z.boolean().optional().default(false).describe('Replace all occurrences'),
});

export const EditToolOutputSchema = z.object({
  success: z.boolean(),
  replacements: z.number(),
});

/**
 * Bash tool - Executes bash commands
 */
export const BashToolInputSchema = z.object({
  command: z.string().describe('The command to execute'),
  timeout: z.number().optional().describe('Optional timeout in milliseconds'),
  run_in_background: z.boolean().optional().describe('Run command in background'),
  description: z.string().optional().describe('Clear description of what this command does'),
});

export const BashToolOutputSchema = z.object({
  stdout: z.string(),
  stderr: z.string(),
  exit_code: z.number(),
  truncated: z.boolean().optional(),
});

/**
 * Glob tool - Fast file pattern matching
 */
export const GlobToolInputSchema = z.object({
  pattern: z.string().describe('The glob pattern to match files against'),
  path: z.string().optional().describe('The directory to search in'),
});

export const GlobToolOutputSchema = z.array(z.string()).describe('Array of matching file paths');

/**
 * Grep tool - Powerful search tool built on ripgrep
 */
export const GrepToolInputSchema = z.object({
  pattern: z.string().describe('The regular expression pattern to search for'),
  path: z.string().optional().describe('File or directory to search in'),
  glob: z.string().optional().describe('Glob pattern to filter files'),
  type: z.string().optional().describe('File type to search'),
  output_mode: z
    .enum(['content', 'files_with_matches', 'count'])
    .optional()
    .describe('Output mode'),
  '-A': z.number().optional().describe('Lines after match'),
  '-B': z.number().optional().describe('Lines before match'),
  '-C': z.number().optional().describe('Lines around match'),
  '-i': z.boolean().optional().describe('Case insensitive'),
  '-n': z.boolean().optional().describe('Show line numbers'),
  head_limit: z.number().optional().describe('Limit output lines'),
  multiline: z.boolean().optional().describe('Enable multiline mode'),
});

export const GrepToolOutputSchema = z.union([
  z.string(), // For content mode
  z.array(z.string()), // For files_with_matches mode
  z.array(z.object({ file: z.string(), count: z.number() })), // For count mode
]);

// ============================================================================
// Tool Registry
// ============================================================================

/**
 * Registry of known tools with their input/output schemas
 */
export const ToolRegistry = {
  Read: {
    input: ReadToolInputSchema,
    output: ReadToolOutputSchema,
  },
  Write: {
    input: WriteToolInputSchema,
    output: WriteToolOutputSchema,
  },
  Edit: {
    input: EditToolInputSchema,
    output: EditToolOutputSchema,
  },
  Bash: {
    input: BashToolInputSchema,
    output: BashToolOutputSchema,
  },
  Glob: {
    input: GlobToolInputSchema,
    output: GlobToolOutputSchema,
  },
  Grep: {
    input: GrepToolInputSchema,
    output: GrepToolOutputSchema,
  },
} as const;

/**
 * Type for all known tool names
 */
export type KnownToolName = keyof typeof ToolRegistry;

/**
 * Get the input type for a tool
 */
export type ToolInput<T extends KnownToolName> = z.infer<(typeof ToolRegistry)[T]['input']>;

/**
 * Get the output type for a tool
 */
export type ToolOutput<T extends KnownToolName> = z.infer<(typeof ToolRegistry)[T]['output']>;

// ============================================================================
// Type Guards and Validators
// ============================================================================

/**
 * Check if a tool name is known
 */
export function isKnownTool(toolName: string): toolName is KnownToolName {
  return toolName in ToolRegistry;
}

/**
 * Validate tool input
 */
export function validateToolInput<T extends KnownToolName>(
  toolName: T,
  input: unknown
): z.infer<(typeof ToolRegistry)[T]['input']> {
  return ToolRegistry[toolName].input.parse(input) as any;
}

/**
 * Safely validate tool input (returns result object)
 */
export function safeValidateToolInput<T extends KnownToolName>(
  toolName: T,
  input: unknown
):
  | { success: true; data: z.infer<(typeof ToolRegistry)[T]['input']> }
  | { success: false; error: z.ZodError } {
  const result = ToolRegistry[toolName].input.safeParse(input);
  if (result.success) {
    return { success: true, data: result.data as any };
  }
  return { success: false, error: result.error };
}

/**
 * Validate tool output
 */
export function validateToolOutput<T extends KnownToolName>(
  toolName: T,
  output: unknown
): z.infer<(typeof ToolRegistry)[T]['output']> {
  return ToolRegistry[toolName].output.parse(output) as any;
}

/**
 * Safely validate tool output (returns result object)
 */
export function safeValidateToolOutput<T extends KnownToolName>(
  toolName: T,
  output: unknown
):
  | { success: true; data: z.infer<(typeof ToolRegistry)[T]['output']> }
  | { success: false; error: z.ZodError } {
  const result = ToolRegistry[toolName].output.safeParse(output);
  if (result.success) {
    return { success: true, data: result.data as any };
  }
  return { success: false, error: result.error };
}

// ============================================================================
// Generic Tool Types
// ============================================================================

/**
 * Generic tool call structure
 */
export interface ToolCall {
  id: string;
  toolName: string;
  input: unknown;
  timestamp: Date;
}

/**
 * Generic tool result structure
 */
export interface ToolResult {
  id: string;
  toolCallId: string;
  output: unknown;
  isError: boolean;
  timestamp: Date;
}

/**
 * Typed tool call
 */
export interface TypedToolCall<T extends KnownToolName> extends Omit<
  ToolCall,
  'toolName' | 'input'
> {
  toolName: T;
  input: ToolInput<T>;
}

/**
 * Typed tool result
 */
export interface TypedToolResult<T extends KnownToolName> extends Omit<ToolResult, 'output'> {
  output: ToolOutput<T>;
}
