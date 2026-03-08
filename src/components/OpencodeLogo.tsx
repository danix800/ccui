import React from 'react';

interface OpencodeLogoProps {
  className?: string;
}

const OpencodeLogo: React.FC<OpencodeLogoProps> = ({ className = 'w-5 h-5' }) => {
  return <img src="/icons/opencode.png" alt="OpenCode" className={className} />;
};

export default OpencodeLogo;
