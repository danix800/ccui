/**
 * Common validation utilities used across features
 */

/**
 * Validation result interface
 */
export interface ValidationResult {
  isValid: boolean;
  error: string | null;
  data: any;
}

/**
 * Validator function type
 */
export type ValidatorFunction = (
  data: any
) => ValidationResult | { isValid: boolean; error?: string };

/**
 * MCP configuration interface
 */
export interface MCPConfig {
  type: 'stdio' | 'http' | 'sse';
  command?: string;
  url?: string;
  [key: string]: any;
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
export function safeJsonParse<T = any>(jsonString: string, fallback: T | null = null): T | null {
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
export function validateJson(jsonString: string): ValidationResult {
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
): (jsonString: string) => ValidationResult {
  return function (jsonString: string): ValidationResult {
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
  requiresType: (data: any) => {
    if (!data.type) {
      return { isValid: false, error: 'Missing required field: type' };
    }
    return { isValid: true };
  },

  stdioRequiresCommand: (data: any) => {
    if (data.type === 'stdio' && !data.command) {
      return { isValid: false, error: 'STDIO transport requires command field' };
    }
    return { isValid: true };
  },

  httpRequiresUrl: (data: any) => {
    if ((data.type === 'http' || data.type === 'sse') && !data.url) {
      return { isValid: false, error: `${data.type.toUpperCase()} transport requires url field` };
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
