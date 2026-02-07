// Shared utilities and components across features
export const FEATURE_NAME = 'shared';

// Common UI components
export { default as DetailsCollapsible } from './components/DetailsCollapsible.jsx';

// Common hooks
// Note: Main hooks like useDraggable remain in src/hooks/ for backward compatibility

// Common utilities - validators
export {
  safeJsonParse,
  validateJson,
  createJsonValidator,
  mcpValidators,
  validateMcpConfig
} from './utils/validators.js';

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
  extractWords
} from './utils/textHelpers.js';

// Re-export commonly used utilities from main utils
export { markdownComponents } from '../../utils/markdownComponents.jsx';