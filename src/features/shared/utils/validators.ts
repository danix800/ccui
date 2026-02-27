/**
 * Common validation utilities used across features
 */

/**
 * Validation result interface
 */
export interface ValidationResult<TData = unknown> {
  isValid: boolean;
  error: string | null;
  data: TData;
}

/**
 * Validator function type
 */
export type ValidatorFunction = (
  data: unknown
) => ValidationResult<unknown> | { isValid: boolean; error?: string };

/**
 * MCP configuration interface
 */
export interface MCPConfig {
  type: 'stdio' | 'http' | 'sse';
  command?: string;
  url?: string;
  [key: string]: unknown;
}

/**
 * MCP validators object type
 */
export type MCPValidators = {
  requiresType: ValidatorFunction;
  stdioRequiresCommand: ValidatorFunction;
  httpRequiresUrl: ValidatorFunction;
};

/**
 * Safe JSON parsing with error handling
 * @param jsonString - String to parse
 * @param fallback - Fallback value if parsing fails
 * @returns Parsed object or fallback value
 */
export function safeJsonParse<T = unknown>(
  jsonString: string,
  fallback: T | null = null
): T | null {
  try {
    if (!jsonString || typeof jsonString !== 'string') {
      return fallback;
    }
    return JSON.parse(jsonString) as T;
  } catch (error) {
    console.warn('Failed to parse JSON:', (error as Error).message);
    return fallback;
  }
}

/**
 * Validate JSON string and return validation result
 * @param jsonString - String to validate
 * @returns Validation result with isValid and error
 */
export function validateJson(jsonString: string): ValidationResult<unknown | null> {
  try {
    if (!jsonString || !jsonString.trim()) {
      return { isValid: true, error: null, data: null }; // Empty is valid
    }
    const parsed = JSON.parse(jsonString);
    return { isValid: true, error: null, data: parsed };
  } catch (error) {
    return { isValid: false, error: (error as Error).message, data: null };
  }
}

/**
 * Create a JSON validator with custom validation rules
 * @param validators - Array of validation functions
 * @returns Validator function
 */
export function createJsonValidator(
  validators: ValidatorFunction[] = []
): (jsonString: string) => ValidationResult<unknown | null> {
  return function (jsonString: string): ValidationResult<unknown | null> {
    // First check if it's valid JSON
    const jsonValidation = validateJson(jsonString);
    if (!jsonValidation.isValid) {
      return jsonValidation;
    }

    // Skip validation for empty input
    if (!jsonString || !jsonString.trim()) {
      return jsonValidation;
    }

    // Run custom validators
    for (const validator of validators) {
      try {
        const result = validator(jsonValidation.data);
        if (result && !result.isValid) {
          return {
            isValid: false,
            error: result.error || 'Validation failed',
            data: null,
          };
        }
      } catch (error) {
        return { isValid: false, error: (error as Error).message, data: null };
      }
    }

    return jsonValidation;
  };
}

/**
 * Common MCP config validators
 */
export const mcpValidators: MCPValidators = {
  requiresType: (data: unknown) => {
    if (!data || typeof data !== 'object') {
      return { isValid: false, error: 'Missing required field: type' };
    }
    const record = data as Record<string, unknown>;
    if (typeof record.type !== 'string' || record.type.length === 0) {
      return { isValid: false, error: 'Missing required field: type' };
    }
    return { isValid: true };
  },

  stdioRequiresCommand: (data: unknown) => {
    if (!data || typeof data !== 'object') {
      return { isValid: true };
    }
    const record = data as Record<string, unknown>;
    if (record.type === 'stdio' && typeof record.command !== 'string') {
      return { isValid: false, error: 'STDIO transport requires command field' };
    }
    return { isValid: true };
  },

  httpRequiresUrl: (data: unknown) => {
    if (!data || typeof data !== 'object') {
      return { isValid: true };
    }
    const record = data as Record<string, unknown>;
    if ((record.type === 'http' || record.type === 'sse') && typeof record.url !== 'string') {
      const typeUpper = String(record.type).toUpperCase();
      return { isValid: false, error: `${typeUpper} transport requires url field` };
    }
    return { isValid: true };
  },
};

/**
 * Pre-configured MCP JSON validator
 */
export const validateMcpConfig = createJsonValidator([
  mcpValidators.requiresType,
  mcpValidators.stdioRequiresCommand,
  mcpValidators.httpRequiresUrl,
]);
