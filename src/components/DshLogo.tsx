import React from 'react';

interface DshLogoProps {
  className?: string;
}

/**
 * DeepSeek Harness mark: a stylized "harness" arc with two anchor nodes.
 * Inline SVG so no binary asset or extra public/ file is required.
 */
const DshLogo: React.FC<DshLogoProps> = ({ className = 'w-5 h-5' }) => {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      role="img"
      aria-label="DeepSeek Harness"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="2" y="2" width="28" height="28" rx="8" fill="#4D6BFE" />
      <path
        d="M9 21c3.6 0 5.1-2.4 7.1-5.8C18 11.9 19.6 10 23 10"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="23" cy="10" r="2.2" fill="#fff" />
      <circle cx="9" cy="21" r="2.2" fill="#fff" />
    </svg>
  );
};

export default DshLogo;
