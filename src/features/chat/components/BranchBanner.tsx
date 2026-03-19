import React from 'react';
import { useTranslation } from 'react-i18next';

interface BranchBannerProps {
  label?: string;
  onReturn: () => void;
}

const BranchBannerInner: React.FC<BranchBannerProps> = ({ label, onReturn }) => {
  const { t } = useTranslation('chat');
  return (
    <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 text-sm flex-shrink-0">
      <span className="text-amber-600 dark:text-amber-400">&#x2442;</span>
      <span className="text-amber-700 dark:text-amber-300">
        {t('outline.branch.viewingAbandoned')}
        {label ? `: ${label}` : ''}
      </span>
      <button
        onClick={onReturn}
        className="ml-auto text-xs px-2 py-0.5 rounded bg-amber-200 dark:bg-amber-800 text-amber-800 dark:text-amber-200 hover:bg-amber-300 dark:hover:bg-amber-700 transition-colors"
      >
        {t('outline.branch.returnToActive')}
      </button>
    </div>
  );
};

export const BranchBanner = React.memo(BranchBannerInner);
