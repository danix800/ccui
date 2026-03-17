import { ChevronsDownUp, ChevronsUpDown, FolderPlus, RefreshCw } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';

import type { Dispatch, SetStateAction } from 'react';

interface ActionButtonsProps {
  isLoading?: boolean;
  isMobile?: boolean;
  isRefreshing?: boolean;
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
  onRefresh?: () => void;
  setIsRefreshing: Dispatch<SetStateAction<boolean>>;
  setShowNewProject: Dispatch<SetStateAction<boolean>>;
}

const ActionButtons: React.FC<ActionButtonsProps> = ({
  isLoading,
  isMobile,
  onRefresh,
  onExpandAll,
  onCollapseAll,
  setShowNewProject,
  isRefreshing,
  setIsRefreshing,
}) => {
  const { t } = useTranslation('sidebar');

  if (isLoading || isMobile) return null;

  return (
    <div className="px-3 md:px-4 py-2 border-b border-border space-y-1.5">
      <div className="flex gap-1.5">
        <Button
          variant="outline"
          size="sm"
          className="flex-1 h-7 text-xs hover:bg-accent transition-colors duration-200"
          onClick={onExpandAll}
          title={t('tooltips.expandAll', 'Expand all')}
        >
          <ChevronsUpDown className="w-3.5 h-3.5 mr-1" />
          {t('projects.expandAll', 'Expand')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="flex-1 h-7 text-xs hover:bg-accent transition-colors duration-200"
          onClick={onCollapseAll}
          title={t('tooltips.collapseAll', 'Collapse all')}
        >
          <ChevronsDownUp className="w-3.5 h-3.5 mr-1" />
          {t('projects.collapseAll', 'Collapse')}
        </Button>
      </div>
      <div className="flex gap-2">
        <Button
          variant="default"
          size="sm"
          className="flex-1 h-8 text-xs bg-primary hover:bg-primary/90 transition-all duration-200"
          onClick={() => setShowNewProject(true)}
          title={t('tooltips.createProject')}
        >
          <FolderPlus className="w-3.5 h-3.5 mr-1.5" />
          {t('projects.newProject')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-8 w-8 px-0 hover:bg-accent transition-colors duration-200 group"
          onClick={async () => {
            setIsRefreshing(true);
            try {
              await onRefresh?.();
            } finally {
              setIsRefreshing(false);
            }
          }}
          disabled={isRefreshing}
          title={t('tooltips.refresh')}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''} group-hover:rotate-180 transition-transform duration-300`}
          />
        </Button>
      </div>
    </div>
  );
};

export default ActionButtons;
