/**
 * Service for parsing Codex CLI command output into structured data.
 */

interface ServerObject {
  name: string;
  type: string;
  status: string;
  description: string;
}

interface ServerDetails {
  name?: string;
  type?: string;
  command?: string;
  raw_output: string;
  parse_error?: string;
}

interface ParseKeyValueOptions {
  delimiter?: string;
  includeRaw?: boolean;
}

interface ParsedKeyValue {
  raw_output?: string;
  [key: string]: string | undefined;
}

interface StatusIndicators {
  has_success_symbol: boolean;
  has_error_symbol: boolean;
  has_success_text: boolean;
  has_error_text: boolean;
}

interface StatusOutput {
  success: boolean;
  raw_output: string;
  indicators: StatusIndicators;
}

export class CodexOutputParser {
  /**
   * Parse the output of 'codex mcp list' command
   * @param output - Raw CLI output
   * @returns Array of server objects
   */
  static parseListOutput(output: string): ServerObject[] {
    const servers: ServerObject[] = [];
    const lines = output.split('\n').filter((line) => line.trim());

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
   * @param output - Raw CLI output
   * @returns Server details object
   */
  static parseGetOutput(output: string): ServerDetails {
    try {
      // Try to parse as JSON first
      const jsonMatch = output.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]) as ServerDetails;
      }

      // Fallback to line-by-line parsing
      const server: ServerDetails = { raw_output: output };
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
      return {
        raw_output: output,
        parse_error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Parse generic key-value output format
   * @param output - Raw CLI output
   * @param options - Parsing options
   * @returns Parsed data object
   */
  static parseKeyValueOutput(output: string, options: ParseKeyValueOptions = {}): ParsedKeyValue {
    const { delimiter = ':', includeRaw = false } = options;
    const result: ParsedKeyValue = includeRaw ? { raw_output: output } : {};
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
   * @param output - Raw CLI output
   * @returns Status information
   */
  static parseStatusOutput(output: string): StatusOutput {
    const hasSuccess = output.includes('✓') || output.toLowerCase().includes('success');
    const hasError =
      output.includes('✗') ||
      output.toLowerCase().includes('error') ||
      output.toLowerCase().includes('failed');

    return {
      success: hasSuccess && !hasError,
      raw_output: output,
      indicators: {
        has_success_symbol: output.includes('✓'),
        has_error_symbol: output.includes('✗'),
        has_success_text: output.toLowerCase().includes('success'),
        has_error_text: hasError,
      },
    };
  }
}
