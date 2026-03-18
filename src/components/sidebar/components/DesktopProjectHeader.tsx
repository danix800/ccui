import {
  Brain,
  FolderOpen,
  Folder,
  Check,
  X,
  Star,
  ChevronDown,
  ChevronRight,
  Sparkles,
  GitBranch,
} from 'lucide-react';
import React from 'react';

import SessionStatusIndicator from '@/components/SessionStatusIndicator';
import GitStatusMarkers from '@/components/sidebar/components/GitStatusMarkers';
import { Button } from '@/components/ui/button';
import { cn } from '@/utils/twUtils';

import type { TFunction } from '@/utils/sidebarUtils';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface DesktopProjectHeaderProps {
  displayName?: string;
  editingName?: string;
  editingProject?: string | null;
  getAllSessions: (project: ProjectViewModel) => SessionListItem[];
  handleTouchClick: (handler: () => void) => (e: React.TouchEvent) => void;
  isAIMaster?: boolean;
  isExpanded?: boolean;
  isSelected?: boolean;
  isSessionFiltered?: boolean;
  isStarred?: boolean;
  onCancelEditing: () => void;
  onContextMenu: (projectName: string, e: React.MouseEvent) => void;
  onEditingNameChange: (name: string) => void;
  onProjectSelect: (project: ProjectViewModel) => void;
  onSaveProjectName: (projectName: string, newName: string) => void;
  onToggleProject: (projectName: string) => void;
  onToggleStarProject: (projectName: string) => void;
  project: ProjectViewModel;
  // projectStatus?: 'running' | 'waiting_input' | 'idle' | 'completed' | 'error';
  projectStatus?: string | null;
  selectedProject?: ProjectViewModel | null;
  t: TFunction;
}

const DesktopProjectHeader: React.FC<DesktopProjectHeaderProps> = ({
  project,
  isExpanded,
  isSelected,
  isSessionFiltered,
  isStarred,
  isAIMaster,
  displayName,
  editingProject,
  editingName,
  projectStatus,
  selectedProject: _selectedProject,
  getAllSessions,
  onProjectSelect: _onProjectSelect,
  onToggleProject,
  onContextMenu,
  onEditingNameChange,
  onSaveProjectName,
  onCancelEditing,
  onToggleStarProject,
  handleTouchClick,
  t,
}) => {
  return (
    <Button
      variant="ghost"
      className={cn(
        'hidden md:flex w-full justify-between p-2 h-auto font-normal hover:bg-accent/50',
        isSelected && 'bg-primary/10 text-primary border-l-2 border-primary',
        isStarred &&
          !isSelected &&
          'bg-yellow-50/50 dark:bg-yellow-900/10 hover:bg-yellow-100/50 dark:hover:bg-yellow-900/20'
      )}
      onClick={() => {
        // Only toggle expand/collapse, don't change selected session
        onToggleProject(project.name);
      }}
      onContextMenu={(e) => onContextMenu(project.name, e)}
      onTouchEnd={handleTouchClick(() => {
        // Only toggle expand/collapse, don't change selected session
        onToggleProject(project.name);
      })}
    >
      <div className="flex items-start gap-3 min-w-0 flex-1">
        {isAIMaster ? (
          <Brain className="w-4 h-4 text-purple-500 flex-shrink-0 mt-0.5" />
        ) : isExpanded ? (
          <FolderOpen className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
        ) : (
          <Folder className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
        )}
        <div className="min-w-0 flex-1 text-left">
          {editingProject === project.name ? (
            <div className="space-y-1">
              <input
                type="text"
                value={editingName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  onEditingNameChange(e.target.value)
                }
                className="w-full px-2 py-1 text-sm border border-border rounded bg-background text-foreground focus:ring-2 focus:ring-primary/20"
                placeholder={t('projects.projectNamePlaceholder')}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSaveProjectName(project.name, editingName || '');
                  if (e.key === 'Escape') onCancelEditing();
                }}
              />
              <div className="text-xs text-muted-foreground truncate" title={project.path}>
                {project.path}
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2">
                <div
                  className={cn(
                    'text-sm font-semibold truncate',
                    isAIMaster ? 'text-purple-600 dark:text-purple-400' : 'text-foreground'
                  )}
                  title={displayName}
                >
                  {displayName}
                </div>
                {isAIMaster && <Sparkles className="w-3 h-3 text-purple-400 flex-shrink-0" />}
                <GitStatusMarkers gitInfo={project.gitInfo} />
                {projectStatus && <SessionStatusIndicator status={projectStatus} size="xs" />}
              </div>
              <div className="text-xs text-muted-foreground">
                {(() => {
                  const sessionCount = getAllSessions(project).length;
                  if (isSessionFiltered) return sessionCount;
                  const totalCount = project.sessionMeta?.totalCount;
                  return totalCount && totalCount > sessionCount ? totalCount : sessionCount;
                })()}
                {project.gitInfo && (
                  <span
                    className={cn(
                      'ml-1 font-medium',
                      project.gitInfo.isWorktree
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    )}
                  >
                    • <GitBranch className="w-3 h-3 inline -mt-px" /> {project.gitInfo.branch}
                  </span>
                )}
                {!project.gitInfo && !project.isVirtual && (
                  <span className="ml-1 text-muted-foreground/50 font-medium">• N/A</span>
                )}
                {project.totalCostUsd != null && project.totalCostUsd > 0 && (
                  <span className="ml-1 text-emerald-600 dark:text-emerald-400 font-medium">
                    • $
                    {project.totalCostUsd < 0.01
                      ? project.totalCostUsd.toFixed(4)
                      : project.totalCostUsd.toFixed(2)}
                  </span>
                )}
                {project.path !== project.displayName && (
                  <span className="ml-1 opacity-60" title={project.path}>
                    • {project.path.length > 25 ? '...' + project.path.slice(-22) : project.path}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-start gap-1 flex-shrink-0 mt-0.5 h-5 self-start">
        {editingProject === project.name ? (
          <>
            <div
              className="w-6 h-6 text-green-600 hover:text-green-700 hover:bg-green-50 dark:hover:bg-green-900/20 flex items-center justify-center rounded cursor-pointer transition-colors"
              onClick={(e) => {
                e.stopPropagation();
                onSaveProjectName(project.name, editingName || '');
              }}
            >
              <Check className="w-3 h-3" />
            </div>
            <div
              className="w-6 h-6 text-gray-500 hover:text-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center justify-center rounded cursor-pointer transition-colors"
              onClick={(e) => {
                e.stopPropagation();
                onCancelEditing();
              }}
            >
              <X className="w-3 h-3" />
            </div>
          </>
        ) : (
          <>
            {!isAIMaster && (
              <div
                className={cn(
                  'w-6 h-6 opacity-0 group-hover:opacity-100 transition-all duration-200 flex items-center justify-center rounded cursor-pointer touch:opacity-100',
                  isStarred
                    ? 'hover:bg-yellow-50 dark:hover:bg-yellow-900/20 opacity-100'
                    : 'hover:bg-accent'
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleStarProject(project.name);
                }}
                title={isStarred ? t('tooltips.removeFromFavorites') : t('tooltips.addToFavorites')}
              >
                <Star
                  className={cn(
                    'w-3 h-3 transition-colors',
                    isStarred
                      ? 'text-yellow-600 dark:text-yellow-400 fill-current'
                      : 'text-muted-foreground'
                  )}
                />
              </div>
            )}
            {isExpanded ? (
              <ChevronDown className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
            ) : (
              <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
            )}
          </>
        )}
      </div>
    </Button>
  );
};

export default DesktopProjectHeader;
