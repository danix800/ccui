import React from 'react';

interface DshLogoProps {
  className?: string;
}

/**
 * DeepSeek Harness mark — the official DeepSeek whale logo served by the
 * harness web app (`/favicon.svg`), rendered in the official brand blue.
 */
const DshLogo: React.FC<DshLogoProps> = ({ className = 'w-5 h-5' }) => {
  return <img src="/icons/deepseek.svg" alt="DeepSeek Harness" className={className} />;
};

export default DshLogo;
