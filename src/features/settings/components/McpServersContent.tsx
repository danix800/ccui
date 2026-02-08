import McpServerList from './McpServerList';
import type { McpServer } from '../../../types/domain';

interface McpServersContentProps {
  agent?: any;
}

// Main component
const McpServersContent: React.FC<McpServersContentProps> = ({  agent, ...props  })  => {
  return (
    <McpServerList
      agent={agent}
      showHelpSection={agent === 'codex'}
      {...props}
    />
  );
}

export default McpServersContent;
