import React from 'react';

import { useTheme } from '../contexts/useTheme';

interface CursorLogoProps {
  className?: string;
}

const CursorLogo: React.FC<CursorLogoProps> = ({ className = 'w-5 h-5' }: CursorLogoProps) => {
  const { isDarkMode } = useTheme();

  return (
    <img
      src={isDarkMode ? '/icons/cursor-white.svg' : '/icons/cursor.svg'}
      alt="Cursor"
      className={className}
    />
  );
};

export default CursorLogo;
