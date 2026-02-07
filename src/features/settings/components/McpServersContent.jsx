import McpServerList from './McpServerList';

// Main component
export default function McpServersContent({ agent, ...props }) {
  return (
    <McpServerList
      agent={agent}
      showHelpSection={agent === 'codex'}
      {...props}
    />
  );
}
