import {
  Brain,
  FolderOpen,
  Folder,
  Check,
  X,
  Star,
  Edit3,
  Trash2,
  ChevronDown,
  ChevronRight,
  Sparkles,
  GitBranch,
} from 'lucide-react';
import React from 'react';

import SessionStatusIndicator from '@/components/SessionStatusIndicator';
import GitStatusMarkers from '@/components/sidebar/components/GitStatusMarkers';
import TaskIndicator from '@/features/taskmaster/components/TaskIndicator';
import { cn } from '@/utils/twUtils';

import type { TFunction } from '@/utils/sidebarUtils';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface MobileProjectHeaderProps {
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
  mcpServerStatus?: Record<string, boolean>;
  onCancelEditing: () => void;
  onDeleteProject: (projectName: string) => void;
  onEditingNameChange: (name: string) => void;
  onSaveProjectName: (projectName: string, newName: string) => void;
  onStartEditing: (projectName: string) => void;
  onToggleProject: (projectName: string) => void;
  onToggleStarProject: (projectName: string) => void;
  project: ProjectViewModel;
  // projectStatus?: 'running' | 'waiting_input' | 'idle' | 'completed' | 'error';
  projectStatus?: string | null;
  t: TFunction;
  tasksEnabled?: boolean;
}

const MobileProjectHeader: React.FC<MobileProjectHeaderProps> = ({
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
  tasksEnabled,
  mcpServerStatus,
  getAllSessions,
  onToggleProject,
  onEditingNameChange,
  onSaveProjectName,
  onCancelEditing,
  onToggleStarProject,
  onDeleteProject,
  onStartEditing,
  handleTouchClick,
  t,
}) => {
  return (
    <div className="md:hidden">
      <div
        className={cn(
          'p-3 mx-3 my-1 rounded-lg bg-card border border-border/50 active:scale-[0.98] transition-all duration-150',
          isSelected && 'bg-primary/10 border-primary/40 border-l-2 border-l-primary',
          isStarred &&
            !isSelected &&
            'bg-yellow-50/50 dark:bg-yellow-900/5 border-yellow-200/30 dark:border-yellow-800/30'
        )}
        onClick={() => onToggleProject(project.name)}
        onTouchEnd={handleTouchClick(() => onToggleProject(project.name))}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div
              className={cn(
                'w-8 h-8 rounded-lg flex items-center justify-center transition-colors',
                isAIMaster
                  ? 'bg-purple-500/10 dark:bg-purple-900/30'
                  : isExpanded
                    ? 'bg-primary/10'
                    : 'bg-muted'
              )}
              title={project.path}
            >
              {isAIMaster ? (
                <Brain className="w-4 h-4 text-purple-500" />
              ) : isExpanded ? (
                <FolderOpen className="w-4 h-4 text-primary" />
              ) : (
                <Folder className="w-4 h-4 text-muted-foreground" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              {editingProject === project.name ? (
                <input
                  type="text"
                  value={editingName}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    onEditingNameChange(e.target.value)
                  }
                  className="w-full px-3 py-2 text-sm border-2 border-primary/40 focus:border-primary rounded-lg bg-background text-foreground shadow-sm focus:shadow-md transition-all duration-200 focus:outline-none"
                  placeholder={t('projects.projectNamePlaceholder')}
                  autoFocus
                  autoComplete="off"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSaveProjectName(project.path, editingName || '');
                    if (e.key === 'Escape') onCancelEditing();
                  }}
                  style={{
                    fontSize: '16px',
                    WebkitAppearance: 'none',
                    borderRadius: '8px',
                  }}
                />
              ) : (
                <>
                  <div className="flex items-center justify-between min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <h3
                        className={cn(
                          'text-sm font-medium truncate',
                          isAIMaster ? 'text-purple-600 dark:text-purple-400' : 'text-foreground'
                        )}
                      >
                        {displayName}
                      </h3>
                      {isAIMaster && <Sparkles className="w-3 h-3 text-purple-400 flex-shrink-0" />}
                      <GitStatusMarkers gitInfo={project.gitInfo} />
                      {projectStatus && <SessionStatusIndicator status={projectStatus} size="xs" />}
                    </div>
                    {tasksEnabled && (
                      <TaskIndicator
                        status={(() => {
                          const projectConfigured = project.taskmaster?.hasTaskmaster;
                          const mcpStatus = mcpServerStatus || {};
                          const mcpConfigured = mcpStatus.hasMCPServer && mcpStatus.isConfigured;
                          if (projectConfigured && mcpConfigured) return 'fully-configured';
                          if (projectConfigured) return 'taskmaster-only';
                          if (mcpConfigured) return 'mcp-only';
                          return 'not-configured';
                        })()}
                        size="xs"
                        className="hidden md:inline-flex flex-shrink-0 ml-2"
                      />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {(() => {
                      const sessionCount = getAllSessions(project).length;
                      if (isSessionFiltered) {
                        return `${sessionCount} session${sessionCount === 1 ? '' : 's'}`;
                      }
                      const totalCount = project.sessionMeta?.totalCount;
                      const count =
                        totalCount && totalCount > sessionCount ? totalCount : sessionCount;
                      return `${count} session${count === 1 ? '' : 's'}`;
                    })()}
                    {project.totalCostUsd != null && project.totalCostUsd > 0 && (
                      <span className="ml-1 text-emerald-600 dark:text-emerald-400 font-medium">
                        • $
                        {project.totalCostUsd < 0.01
                          ? project.totalCostUsd.toFixed(4)
                          : project.totalCostUsd.toFixed(2)}
                      </span>
                    )}
                    {project.gitInfo && (
                      <span
                        className={cn(
                          'ml-1 text-muted-foreground/60',
                          project.gitInfo.isWorktree && 'italic'
                        )}
                      >
                        • <GitBranch className="w-3 h-3 inline -mt-px" /> {project.gitInfo.branch}
                        {project.gitInfo.commitSha && (
                          <span className="text-muted-foreground/40 text-[10px] ml-1">
                            • {project.gitInfo.commitSha}
                          </span>
                        )}
                      </span>
                    )}
                    {!project.gitInfo && !project.isVirtual && (
                      <span className="ml-1 text-muted-foreground/50">• N/A</span>
                    )}
                  </p>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {editingProject === project.name ? (
              <>
                <button
                  className="w-8 h-8 rounded-lg bg-green-500 dark:bg-green-600 flex items-center justify-center active:scale-90 transition-all duration-150 shadow-sm active:shadow-none"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSaveProjectName(project.path, editingName || '');
                  }}
                >
                  <Check className="w-4 h-4 text-white" />
                </button>
                <button
                  className="w-8 h-8 rounded-lg bg-gray-500 dark:bg-gray-600 flex items-center justify-center active:scale-90 transition-all duration-150 shadow-sm active:shadow-none"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCancelEditing();
                  }}
                >
                  <X className="w-4 h-4 text-white" />
                </button>
              </>
            ) : (
              <>
                <button
                  className={cn(
                    'w-8 h-8 rounded-lg flex items-center justify-center active:scale-90 transition-all duration-150 border',
                    isStarred
                      ? 'bg-yellow-500/10 dark:bg-yellow-900/30 border-yellow-200 dark:border-yellow-800'
                      : 'bg-gray-500/10 dark:bg-gray-900/30 border-gray-200 dark:border-gray-800',
                    isAIMaster && 'hidden'
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleStarProject(project.name);
                  }}
                  onTouchEnd={handleTouchClick(() => onToggleStarProject(project.name))}
                  title={
                    isStarred ? t('tooltips.removeFromFavorites') : t('tooltips.addToFavorites')
                  }
                >
                  <Star
                    className={cn(
                      'w-4 h-4 transition-colors',
                      isStarred
                        ? 'text-yellow-600 dark:text-yellow-400 fill-current'
                        : 'text-gray-600 dark:text-gray-400'
                    )}
                  />
                </button>
                {!isAIMaster && (
                  <button
                    className="w-8 h-8 rounded-lg bg-red-500/10 dark:bg-red-900/30 flex items-center justify-center active:scale-90 border border-red-200 dark:border-red-800"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteProject(project.name);
                    }}
                    onTouchEnd={handleTouchClick(() => onDeleteProject(project.name))}
                  >
                    <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400" />
                  </button>
                )}
                {!isAIMaster && (
                  <button
                    className="w-8 h-8 rounded-lg bg-primary/10 dark:bg-primary/20 flex items-center justify-center active:scale-90 border border-primary/20 dark:border-primary/30"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartEditing(project.name);
                    }}
                    onTouchEnd={handleTouchClick(() => onStartEditing(project.name))}
                  >
                    <Edit3 className="w-4 h-4 text-primary" />
                  </button>
                )}
                <div className="w-6 h-6 rounded-md bg-muted/30 flex items-center justify-center">
                  {isExpanded ? (
                    <ChevronDown className="w-3 h-3 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="w-3 h-3 text-muted-foreground" />
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MobileProjectHeader;
