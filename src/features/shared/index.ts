// Shared utilities and components across features
export const FEATURE_NAME = 'shared';

// Common UI components
export { default as DetailsCollapsible } from '@/features/shared/components/DetailsCollapsible';

// Common hooks
// Note: Main hooks like useDraggable remain in src/hooks/ for backward compatibility

// Common utilities - validators
export {
  safeJsonParse,
  validateJson,
  createJsonValidator,
  mcpValidators,
  validateMcpConfig,
} from '@/features/shared/utils/validators';

// Export validator types for consumers
export type {
  ValidationResult,
  ValidatorFunction,
  MCPConfig,
  MCPValidators,
} from '@/features/shared/utils/validators';

// Common utilities - text helpers
export {
  formatCharCount,
  truncateText,
  capitalize,
  camelToKebab,
  kebabToCamel,
  pluralize,
  formatCount,
  cleanWhitespace,
  extractWords,
} from '@/features/shared/utils/textHelpers';

// Export component props types for consumers
export type { DetailsCollapsibleProps } from '@/features/shared/components/DetailsCollapsible';

// Re-export commonly used utilities from main utils
export { markdownComponents } from '@/utils/markdownComponents.jsx';
