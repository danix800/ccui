import React from 'react';

interface VersionInfoProps {
  version?: string;
}

const VersionInfo: React.FC<VersionInfoProps> = ({ version }) => {
  return (
    <div className="pt-6 border-t border-border/50">
      <div className="flex items-center justify-between text-xs italic text-muted-foreground/60">
        <a
          href="https://github.com/siteboon/claudecodeui/releases"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-muted-foreground transition-colors"
        >
          v{version}
        </a>
      </div>
    </div>
  );
};

export default VersionInfo;
