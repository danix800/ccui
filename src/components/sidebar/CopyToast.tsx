import React from 'react';
import ReactDOM from 'react-dom';

import type { CopyToastState } from '../../types/hooks';

interface CopyToastProps {
  copyToast?: CopyToastState | null;
}

const CopyToast: React.FC<CopyToastProps> = ({ copyToast }) => {
  if (!copyToast) return null;

  return ReactDOM.createPortal(
    <div className="fixed bottom-4 left-1/2 transform -translate-x-1/2 bg-foreground text-background px-4 py-2 rounded-lg shadow-lg text-sm z-50 animate-in fade-in slide-in-from-bottom-2">
      {copyToast.message}
    </div>,
    document.body
  );
};

export default CopyToast;
