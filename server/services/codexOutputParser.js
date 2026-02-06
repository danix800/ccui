/**
 * Service for parsing Codex CLI command output into structured data.
 */
export class CodexOutputParser {
  /**
   * Parse the output of 'codex mcp list' command
   * @param {string} output - Raw CLI output
   * @returns {Array} Array of server objects
   */
  static parseListOutput(output) {
    const servers = [];
    const lines = output.split('\n').filter(line => line.trim());

    for (const line of lines) {
      if (line.includes(':')) {
        const colonIndex = line.indexOf(':');
        const name = line.substring(0, colonIndex).trim();

        if (!name) continue;

        const rest = line.substring(colonIndex + 1).trim();
        let description = rest;
        let status = 'unknown';

        if (rest.includes('✓') || rest.includes('✗')) {
          const statusMatch = rest.match(/(.*?)\s*-\s*([✓✗].*)$/);
          if (statusMatch) {
            description = statusMatch[1].trim();
            status = statusMatch[2].includes('✓') ? 'connected' : 'failed';
          }
        }

        servers.push({ name, type: 'stdio', status, description });
      }
    }

    return servers;
  }

  /**
   * Parse the output of 'codex mcp get <name>' command
   * @param {string} output - Raw CLI output
   * @returns {Object} Server details object
   */
  static parseGetOutput(output) {
    try {
      // Try to parse as JSON first
      const jsonMatch = output.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }

      // Fallback to line-by-line parsing
      const server = { raw_output: output };
      const lines = output.split('\n');

      for (const line of lines) {
        if (line.includes('Name:')) {
          server.name = line.split(':')[1]?.trim();
        } else if (line.includes('Type:')) {
          server.type = line.split(':')[1]?.trim();
        } else if (line.includes('Command:')) {
          server.command = line.split(':')[1]?.trim();
        }
      }

      return server;
    } catch (error) {
      return { raw_output: output, parse_error: error.message };
    }
  }

  /**
   * Parse generic key-value output format
   * @param {string} output - Raw CLI output
   * @param {Object} options - Parsing options
   * @param {string} options.delimiter - Key-value delimiter (default: ':')
   * @param {boolean} options.includeRaw - Include raw output in result
   * @returns {Object} Parsed data object
   */
  static parseKeyValueOutput(output, options = {}) {
    const { delimiter = ':', includeRaw = false } = options;
    const result = includeRaw ? { raw_output: output } : {};
    const lines = output.split('\n');

    for (const line of lines) {
      if (line.includes(delimiter)) {
        const [key, ...valueParts] = line.split(delimiter);
        const cleanKey = key.trim().toLowerCase().replace(/\s+/g, '_');
        const value = valueParts.join(delimiter).trim();

        if (cleanKey && value) {
          result[cleanKey] = value;
        }
      }
    }

    return result;
  }

  /**
   * Parse status output with success indicators
   * @param {string} output - Raw CLI output
   * @returns {Object} Status information
   */
  static parseStatusOutput(output) {
    const hasSuccess = output.includes('✓') || output.toLowerCase().includes('success');
    const hasError = output.includes('✗') || output.toLowerCase().includes('error') || output.toLowerCase().includes('failed');

    return {
      success: hasSuccess && !hasError,
      raw_output: output,
      indicators: {
        has_success_symbol: output.includes('✓'),
        has_error_symbol: output.includes('✗'),
        has_success_text: output.toLowerCase().includes('success'),
        has_error_text: hasError
      }
    };
  }
}