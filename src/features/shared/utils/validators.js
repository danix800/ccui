/**
 * Common validation utilities used across features
 */

/**
 * Safe JSON parsing with error handling
 * @param {string} jsonString - String to parse
 * @param {*} fallback - Fallback value if parsing fails
 * @returns {*} Parsed object or fallback value
 */
export function safeJsonParse(jsonString, fallback = null) {
  try {
    if (!jsonString || typeof jsonString !== 'string') {
      return fallback;
    }
    return JSON.parse(jsonString);
  } catch (error) {
    console.warn('Failed to parse JSON:', error.message);
    return fallback;
  }
}

/**
 * Validate JSON string and return validation result
 * @param {string} jsonString - String to validate
 * @returns {Object} Validation result with isValid and error
 */
export function validateJson(jsonString) {
  try {
    if (!jsonString || !jsonString.trim()) {
      return { isValid: true, error: null, data: null }; // Empty is valid
    }
    const parsed = JSON.parse(jsonString);
    return { isValid: true, error: null, data: parsed };
  } catch (error) {
    return { isValid: false, error: error.message, data: null };
  }
}

/**
 * Create a JSON validator with custom validation rules
 * @param {Array<Function>} validators - Array of validation functions
 * @returns {Function} Validator function
 */
export function createJsonValidator(validators = []) {
  return function(jsonString) {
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
          return result;
        }
      } catch (error) {
        return { isValid: false, error: error.message, data: null };
      }
    }

    return jsonValidation;
  };
}

/**
 * Common MCP config validators
 */
export const mcpValidators = {
  requiresType: (data) => {
    if (!data.type) {
      return { isValid: false, error: 'Missing required field: type' };
    }
    return { isValid: true };
  },

  stdioRequiresCommand: (data) => {
    if (data.type === 'stdio' && !data.command) {
      return { isValid: false, error: 'STDIO transport requires command field' };
    }
    return { isValid: true };
  },

  httpRequiresUrl: (data) => {
    if ((data.type === 'http' || data.type === 'sse') && !data.url) {
      return { isValid: false, error: `${data.type.toUpperCase()} transport requires url field` };
    }
    return { isValid: true };
  }
};

/**
 * Pre-configured MCP JSON validator
 */
export const validateMcpConfig = createJsonValidator([
  mcpValidators.requiresType,
  mcpValidators.stdioRequiresCommand,
  mcpValidators.httpRequiresUrl
]);