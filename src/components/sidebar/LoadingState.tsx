import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Project, LoadingProgress } from '../../types/components';

interface LoadingStateProps {
  loadingProgress?: LoadingProgress;
}

const LoadingState: React.FC<LoadingStateProps> = ({ loadingProgress }) => {
  const { t } = useTranslation('sidebar');

  return (
    <div className="text-center py-12 md:py-8 px-4">
      <div className="w-12 h-12 bg-muted rounded-lg flex items-center justify-center mx-auto mb-4 md:mb-3">
        <div className="w-6 h-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
      </div>
      <h3 className="text-base font-medium text-foreground mb-2 md:mb-1">
        {t('projects.loadingProjects')}
      </h3>
      <p className="text-sm text-muted-foreground">{t('projects.fetchingProjects')}</p>
      {loadingProgress && loadingProgress.total > 0 ? (
        <div className="space-y-2">
          <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
            <div
              className="bg-primary h-full transition-all duration-300 ease-out"
              style={{ width: `${(loadingProgress.current / loadingProgress.total) * 100}%` }}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            {loadingProgress.current}/{loadingProgress.total} {t('projects.projects')}
          </p>
          {loadingProgress.currentProject && (
            <p
              className="text-xs text-muted-foreground/70 truncate max-w-[200px] mx-auto"
              title={loadingProgress.currentProject}
            >
              {loadingProgress.currentProject.split('-').slice(-2).join('/')}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('projects.fetchingProjects')}</p>
      )}
    </div>
  );
};

export default LoadingState;
