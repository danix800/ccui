import McpServerList from '@/features/settings/components/McpServerList';

import type { ComponentProps } from 'react';

export type McpServersContentProps = Omit<
  ComponentProps<typeof McpServerList>,
  'showHelpSection'
> & {
  onTest?: (serverId: string | number, scope: string) => void;
  onDiscoverTools?: (serverId: string | number, scope: string) => void;
  toolsLoading?: Record<string, boolean>;
};

// Main component
const McpServersContent: React.FC<McpServersContentProps> = ({ agent, ...props }) => {
  return <McpServerList agent={agent} showHelpSection={agent === 'codex'} {...props} />;
};

export default McpServersContent;
