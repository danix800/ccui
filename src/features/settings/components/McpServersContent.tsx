import McpServerList from './McpServerList';

import type { McpServer } from '../../../types/domain';

interface TestResult {
  success?: boolean;
  message?: string;
  [key: string]: unknown;
}

interface Tool {
  name: string;
  [key: string]: unknown;
}

interface ServerTool {
  tools?: Tool[];
  [key: string]: unknown;
}

export interface McpServersContentProps {
  agent?: string;
  servers?: McpServer[];
  onAdd?: () => void;
  onEdit?: (server: McpServer) => void;
  onDelete?: (serverId: string | number | undefined, scope?: string) => void;
  onTest?: (serverId: string | number, scope: string) => void;
  onDiscoverTools?: (serverId: string | number, scope: string) => void;
  testResults?: Record<string | number, TestResult>;
  serverTools?: Record<string | number, ServerTool>;
  toolsLoading?: Record<string, boolean>;
}

// Main component
const McpServersContent: React.FC<McpServersContentProps> = ({ agent, ...props }) => {
  return <McpServerList agent={agent} showHelpSection={agent === 'codex'} {...props} />;
};

export default McpServersContent;
