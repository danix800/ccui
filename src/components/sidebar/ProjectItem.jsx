import React from 'react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { FolderOpen, Folder, Plus, Clock, ChevronDown, ChevronRight, Edit3, Check, X, Trash2, Star, Sparkles, Brain, Edit2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import ClaudeLogo from '../ClaudeLogo';
import CursorLogo from '../CursorLogo';
import CodexLogo from '../CodexLogo';
import TaskIndicator from '../TaskIndicator';
import SessionStatusIndicator from '../SessionStatusIndicator';
import { useTranslation } from 'react-i18next';

// AI Master project path marker
const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

// Check if project is AI Master
const isAIMasterProject = (project) => {
  const path = project.path || project.projectPath || project.fullPath || '';
  if (path.includes(AI_MASTER_PATH_MARKER)) return true;
  if (project.isVirtual && project.displayName === 'AI Master') return true;
  return false;
};

// Format time ago helper
const formatTimeAgo = (dateString, currentTime, t) => {
  const date = new Date(dateString);
  const now = currentTime;

  if (isNaN(date.getTime())) {
    return t ? t('status.unknown') : 'Unknown';
  }

  const diffInMs = now - date;
  const diffInSeconds = Math.floor(diffInMs / 1000);
  const diffInMinutes = Math.floor(diffInMs / (1000 * 60));
  const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60));
  const diffInDays = Math.floor(diffInMs / (1000 * 60 * 60 * 24));

  if (diffInSeconds < 60) return t ? t('time.justNow') : 'Just now';
  if (diffInMinutes === 1) return t ? t('time.oneMinuteAgo') : '1 min ago';
  if (diffInMinutes < 60) return t ? t('time.minutesAgo', { count: diffInMinutes }) : `${diffInMinutes} mins ago`;
  if (diffInHours === 1) return t ? t('time.oneHourAgo') : '1 hour ago';
  if (diffInHours < 24) return t ? t('time.hoursAgo', { count: diffInHours }) : `${diffInHours} hours ago`;
  if (diffInDays === 1) return t ? t('time.oneDayAgo') : '1 day ago';
  if (diffInDays < 7) return t ? t('time.daysAgo', { count: diffInDays }) : `${diffInDays} days ago`;
  return date.toLocaleDateString();
};

function ProjectItem({
  project,
  isExpanded,
  isSelected,
  isStarred,
  isDeleting,
  editingProject,
  editingName,
  editingSession,
  editingSessionName,
  activeSessions,
  selectedSession,
  tasksEnabled,
  mcpServerStatus,
  currentTime,
  getAllSessions,
  onToggleProject,
  onProjectSelect,
  onSessionClick,
  onEditingNameChange,
  onSaveProjectName,
  onCancelEditing,
  onToggleStarProject,
  onDeleteProject,
  onStartEditing,
  onContextMenu,
  handleTouchClick,
  onNewSession,
  loadingSessions,
  showDeleteSessionConfirmation,
  initialSessionsLoaded,
  loadMoreSessions,
  onEditingSessionNameChange,
  onUpdateSessionSummary,
  onStartEditingSession,
  onCancelEditingSession,
  selectedProject,
  isMobile
}) {
  const { t } = useTranslation('sidebar');
  const isAIMaster = isAIMasterProject(project);
  const displayName = isAIMaster ? 'AI Master' : project.displayName;

  // Check if project has any active sessions
  const projectActiveSessions = getAllSessions(project)
    .map(s => activeSessions[s.id])
    .filter(s => s && s.status && s.status !== 'idle');
  const hasActiveSessions = projectActiveSessions.length > 0;
  const projectStatus = hasActiveSessions
    ? (projectActiveSessions.find(s => s.status === 'waiting_input')?.status ||
       projectActiveSessions.find(s => s.status === 'running')?.status ||
       projectActiveSessions[0]?.status)
    : null;

  return (
    <div data-testid="project-item" key={project.name} className={cn("md:space-y-1", isDeleting && "opacity-50 pointer-events-none")}>
      {/* Project Header */}
      <div className="group md:group">
        {/* Mobile Project Item */}
        <div className="md:hidden">
          <div
            className={cn(
              "p-3 mx-3 my-1 rounded-lg bg-card border border-border/50 active:scale-[0.98] transition-all duration-150",
              isSelected && "bg-primary/5 border-primary/20",
              isStarred && !isSelected && "bg-yellow-50/50 dark:bg-yellow-900/5 border-yellow-200/30 dark:border-yellow-800/30"
            )}
            onClick={() => onToggleProject(project.name)}
            onTouchEnd={handleTouchClick(() => onToggleProject(project.name))}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center transition-colors",
                  isAIMaster
                    ? "bg-purple-500/10 dark:bg-purple-900/30"
                    : isExpanded ? "bg-primary/10" : "bg-muted"
                )}>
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
                      onChange={(e) => onEditingNameChange(e.target.value)}
                      className="w-full px-3 py-2 text-sm border-2 border-primary/40 focus:border-primary rounded-lg bg-background text-foreground shadow-sm focus:shadow-md transition-all duration-200 focus:outline-none"
                      placeholder={t('projects.projectNamePlaceholder')}
                      autoFocus
                      autoComplete="off"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') onSaveProjectName(project.name);
                        if (e.key === 'Escape') onCancelEditing();
                      }}
                      style={{
                        fontSize: '16px',
                        WebkitAppearance: 'none',
                        borderRadius: '8px'
                      }}
                    />
                  ) : (
                    <>
                      <div className="flex items-center justify-between min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <h3 className={cn(
                            "text-sm font-medium truncate",
                            isAIMaster ? "text-purple-600 dark:text-purple-400" : "text-foreground"
                          )}>
                            {displayName}
                          </h3>
                          {isAIMaster && (
                            <Sparkles className="w-3 h-3 text-purple-400 flex-shrink-0" />
                          )}
                          {projectStatus && (
                            <SessionStatusIndicator status={projectStatus} size="xs" />
                          )}
                        </div>
                        {tasksEnabled && (
                          <TaskIndicator
                            status={(() => {
                              const projectConfigured = project.taskmaster?.hasTaskmaster;
                              const mcpConfigured = mcpServerStatus?.hasMCPServer && mcpServerStatus?.isConfigured;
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
                          const hasMore = project.sessionMeta?.hasMore !== false;
                          const count = hasMore && sessionCount >= 5 ? `${sessionCount}+` : sessionCount;
                          return `${count} session${count === 1 ? '' : 's'}`;
                        })()}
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
                        onSaveProjectName(project.name);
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
                        "w-8 h-8 rounded-lg flex items-center justify-center active:scale-90 transition-all duration-150 border",
                        isStarred
                          ? "bg-yellow-500/10 dark:bg-yellow-900/30 border-yellow-200 dark:border-yellow-800"
                          : "bg-gray-500/10 dark:bg-gray-900/30 border-gray-200 dark:border-gray-800",
                        isAIMaster && "hidden"
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleStarProject(project.name);
                      }}
                      onTouchEnd={handleTouchClick(() => onToggleStarProject(project.name))}
                      title={isStarred ? t('tooltips.removeFromFavorites') : t('tooltips.addToFavorites')}
                    >
                      <Star className={cn(
                        "w-4 h-4 transition-colors",
                        isStarred
                          ? "text-yellow-600 dark:text-yellow-400 fill-current"
                          : "text-gray-600 dark:text-gray-400"
                      )} />
                    </button>
                    {!isAIMaster && (
                    <button
                      className="w-8 h-8 rounded-lg bg-red-500/10 dark:bg-red-900/30 flex items-center justify-center active:scale-90 border border-red-200 dark:border-red-800"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProject(project);
                      }}
                      onTouchEnd={handleTouchClick(() => onDeleteProject(project))}
                    >
                      <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400" />
                    </button>
                    )}
                    {!isAIMaster && (
                    <button
                      className="w-8 h-8 rounded-lg bg-primary/10 dark:bg-primary/20 flex items-center justify-center active:scale-90 border border-primary/20 dark:border-primary/30"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartEditing(project);
                      }}
                      onTouchEnd={handleTouchClick(() => onStartEditing(project))}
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

        {/* Desktop Project Item */}
        <Button
          variant="ghost"
          className={cn(
            "hidden md:flex w-full justify-between p-2 h-auto font-normal hover:bg-accent/50",
            isSelected && "bg-accent text-accent-foreground",
            isStarred && !isSelected && "bg-yellow-50/50 dark:bg-yellow-900/10 hover:bg-yellow-100/50 dark:hover:bg-yellow-900/20"
          )}
          onClick={() => {
            if (selectedProject?.name !== project.name) {
              onProjectSelect(project);
            }
            onToggleProject(project.name);
          }}
          onContextMenu={(e) => onContextMenu(e, project)}
          onTouchEnd={handleTouchClick(() => {
            if (selectedProject?.name !== project.name) {
              onProjectSelect(project);
            }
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
                    onChange={(e) => onEditingNameChange(e.target.value)}
                    className="w-full px-2 py-1 text-sm border border-border rounded bg-background text-foreground focus:ring-2 focus:ring-primary/20"
                    placeholder={t('projects.projectNamePlaceholder')}
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSaveProjectName(project.name);
                      if (e.key === 'Escape') onCancelEditing();
                    }}
                  />
                  <div className="text-xs text-muted-foreground truncate" title={project.fullPath}>
                    {project.fullPath}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-center gap-2">
                    <div className={cn(
                      "text-sm font-semibold truncate",
                      isAIMaster ? "text-purple-600 dark:text-purple-400" : "text-foreground"
                    )} title={displayName}>
                      {displayName}
                    </div>
                    {isAIMaster && (
                      <Sparkles className="w-3 h-3 text-purple-400 flex-shrink-0" />
                    )}
                    {projectStatus && (
                      <SessionStatusIndicator status={projectStatus} size="xs" />
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {(() => {
                      const sessionCount = getAllSessions(project).length;
                      const hasMore = project.sessionMeta?.hasMore !== false;
                      return hasMore && sessionCount >= 5 ? `${sessionCount}+` : sessionCount;
                    })()}
                    {project.fullPath !== project.displayName && (
                      <span className="ml-1 opacity-60" title={project.fullPath}>
                        • {project.fullPath.length > 25 ? '...' + project.fullPath.slice(-22) : project.fullPath}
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
                    onSaveProjectName(project.name);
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
                    "w-6 h-6 opacity-0 group-hover:opacity-100 transition-all duration-200 flex items-center justify-center rounded cursor-pointer touch:opacity-100",
                    isStarred
                      ? "hover:bg-yellow-50 dark:hover:bg-yellow-900/20 opacity-100"
                      : "hover:bg-accent"
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleStarProject(project.name);
                  }}
                  title={isStarred ? t('tooltips.removeFromFavorites') : t('tooltips.addToFavorites')}
                >
                  <Star className={cn(
                    "w-3 h-3 transition-colors",
                    isStarred
                      ? "text-yellow-600 dark:text-yellow-400 fill-current"
                      : "text-muted-foreground"
                  )} />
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
      </div>

      {/* Sessions List */}
      {isExpanded && (
        <div data-testid="sessions-list" className="ml-3 space-y-1 border-l border-border pl-3">
          {!initialSessionsLoaded.has(project.name) ? (
            // Loading skeleton for sessions
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="p-2 rounded-md">
                <div className="flex items-start gap-2">
                  <div className="w-3 h-3 bg-muted rounded-full animate-pulse mt-0.5" />
                  <div className="flex-1 space-y-1">
                    <div className="h-3 bg-muted rounded animate-pulse" style={{ width: `${60 + i * 15}%` }} />
                    <div className="h-2 bg-muted rounded animate-pulse w-1/2" />
                  </div>
                </div>
              </div>
            ))
          ) : getAllSessions(project).length === 0 && !loadingSessions[project.name] ? (
            <div className="py-2 px-3 text-left">
              <p className="text-xs text-muted-foreground">{t('sessions.noSessions')}</p>
            </div>
          ) : (
            getAllSessions(project).map((session) => {
              const isCursorSession = session.__provider === 'cursor';
              const isCodexSession = session.__provider === 'codex';

              const getSessionDate = () => {
                if (isCursorSession) return new Date(session.createdAt);
                if (isCodexSession) return new Date(session.createdAt || session.lastActivity);
                return new Date(session.lastActivity);
              };
              const sessionDate = getSessionDate();
              const diffInMinutes = Math.floor((currentTime - sessionDate) / (1000 * 60));

              const getSessionName = () => {
                if (isCursorSession) return session.name || t('projects.untitledSession');
                if (isCodexSession) return session.summary || session.name || t('projects.codexSession');
                return session.summary || t('projects.newSession');
              };
              const sessionName = getSessionName();
              const getSessionTime = () => {
                if (isCursorSession) return session.createdAt;
                if (isCodexSession) return session.createdAt || session.lastActivity;
                return session.lastActivity;
              };
              const sessionTime = getSessionTime();
              const messageCount = session.messageCount || 0;

              const activeSessionInfo = activeSessions[session.id];
              const sessionStatus = activeSessionInfo?.status;
              const hasActiveStatus = sessionStatus && sessionStatus !== 'idle';

              return (
                <SessionItem
                  key={session.id}
                  session={session}
                  project={project}
                  sessionName={sessionName}
                  sessionTime={sessionTime}
                  sessionStatus={sessionStatus}
                  hasActiveStatus={hasActiveStatus}
                  messageCount={messageCount}
                  selectedSession={selectedSession}
                  currentTime={currentTime}
                  onSessionClick={onSessionClick}
                  onDeleteSession={showDeleteSessionConfirmation}
                  handleTouchClick={handleTouchClick}
                  formatTimeAgo={formatTimeAgo}
                  onProjectSelect={onProjectSelect}
                  t={t}
                  editingSession={editingSession}
                  editingSessionName={editingSessionName}
                  onEditingSessionNameChange={onEditingSessionNameChange}
                  onUpdateSessionSummary={onUpdateSessionSummary}
                  onStartEditingSession={onStartEditingSession}
                  onCancelEditingSession={onCancelEditingSession}
                />
              );
            })
          )}

          {/* Load More Sessions */}
          {project.sessionMeta?.hasMore !== false && (
            <button
              className="w-full py-2 px-3 text-xs text-muted-foreground hover:text-foreground hover:bg-accent rounded-md transition-colors flex items-center justify-center gap-1 group"
              onClick={() => loadMoreSessions(project)}
              disabled={loadingSessions[project.name]}
            >
              {loadingSessions[project.name] ? (
                <div className="w-3 h-3 animate-spin rounded-full border border-muted-foreground border-t-transparent" />
              ) : (
                <>
                  <Plus className="w-3 h-3" />
                  <span>{t('sessions.loadMore')}</span>
                </>
              )}
            </button>
          )}

          {/* Mobile New Session Button */}
          <div className="md:hidden px-3 py-2">
            <button
              data-testid="new-session-button"
              className="w-full h-10 bg-primary text-primary-foreground rounded-lg flex items-center justify-center gap-2 text-sm font-medium active:scale-[0.98] transition-all duration-150"
              onClick={() => onNewSession(project)}
            >
              <Plus className="w-3 h-3" />
              {t('sessions.newSession')}
            </button>
          </div>

          {/* Desktop New Session Button */}
          <Button
            data-testid="new-session-button"
            variant="default"
            size="sm"
            className="hidden md:flex w-full justify-start gap-2 mt-1 h-8 text-xs font-medium bg-primary hover:bg-primary/90 text-primary-foreground transition-colors"
            onClick={() => onNewSession(project)}
          >
            <Plus className="w-3 h-3" />
            {t('sessions.newSession')}
          </Button>
        </div>
      )}
    </div>
  );
}

// Session Item Component - to be used within ProjectItem
function SessionItem({
  session,
  project,
  sessionName,
  sessionTime,
  sessionStatus,
  hasActiveStatus,
  messageCount,
  selectedSession,
  currentTime,
  onSessionClick,
  onDeleteSession,
  handleTouchClick,
  formatTimeAgo,
  onProjectSelect,
  t,
  editingSession,
  editingSessionName,
  onEditingSessionNameChange,
  onUpdateSessionSummary,
  onStartEditingSession,
  onCancelEditingSession
}) {
  const isCursorSession = session.__provider === 'cursor';
  const isCodexSession = session.__provider === 'codex';

  return (
    <div data-testid="session-item" className="group relative">
      {/* Active session status indicator */}
      {hasActiveStatus && (
        <div className="absolute left-0 top-1/2 transform -translate-y-1/2 -translate-x-1">
          <SessionStatusIndicator status={sessionStatus} size="sm" />
        </div>
      )}

      {/* Mobile Session Item */}
      <div className="md:hidden">
        <div
          className={cn(
            "p-2 mx-3 my-0.5 rounded-md bg-card border active:scale-[0.98] transition-all duration-150 relative",
            selectedSession?.id === session.id ? "bg-primary/5 border-primary/20" :
            sessionStatus === 'running' ? "border-blue-500/30 bg-blue-50/5 dark:bg-blue-900/5" :
            sessionStatus === 'waiting_input' ? "border-amber-500/30 bg-amber-50/5 dark:bg-amber-900/5" :
            "border-border/30"
          )}
          onClick={() => {
            onProjectSelect(project);
            onSessionClick(session, project.name);
          }}
          onTouchEnd={handleTouchClick(() => {
            onProjectSelect(project);
            onSessionClick(session, project.name);
          })}
        >
          <div className="flex items-center gap-2">
            <div className={cn(
              "w-5 h-5 rounded-md flex items-center justify-center flex-shrink-0",
              selectedSession?.id === session.id ? "bg-primary/10" : "bg-muted/50"
            )}>
              {isCursorSession ? (
                <CursorLogo className="w-3 h-3" />
              ) : isCodexSession ? (
                <CodexLogo className="w-3 h-3" />
              ) : (
                <ClaudeLogo className="w-3 h-3" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium truncate text-foreground">
                {sessionName}
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <Clock className="w-2.5 h-2.5 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                  {formatTimeAgo(sessionTime, currentTime, t)}
                </span>
                {messageCount > 0 && (
                  <Badge variant="secondary" className="text-xs px-1 py-0 ml-auto">
                    {messageCount}
                  </Badge>
                )}
                <span className="ml-1 opacity-70">
                  {isCursorSession ? (
                    <CursorLogo className="w-3 h-3" />
                  ) : isCodexSession ? (
                    <CodexLogo className="w-3 h-3" />
                  ) : (
                    <ClaudeLogo className="w-3 h-3" />
                  )}
                </span>
              </div>
            </div>
            {!isCursorSession && (
              <button
                className="w-5 h-5 rounded-md bg-red-50 dark:bg-red-900/20 flex items-center justify-center active:scale-95 transition-transform opacity-70 ml-1"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteSession(project.name, session.id, sessionName, session.__provider);
                }}
                onTouchEnd={handleTouchClick(() => onDeleteSession(project.name, session.id, sessionName, session.__provider))}
              >
                <Trash2 className="w-2.5 h-2.5 text-red-600 dark:text-red-400" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Desktop Session Item */}
      <div className="hidden md:block">
        <Button
          variant="ghost"
          className={cn(
            "w-full justify-start p-2 h-auto font-normal text-left hover:bg-accent/50 transition-colors duration-200",
            selectedSession?.id === session.id && "bg-accent text-accent-foreground"
          )}
          onClick={() => onSessionClick(session, project.name)}
          onTouchEnd={handleTouchClick(() => onSessionClick(session, project.name))}
        >
          <div className="flex items-start gap-2 min-w-0 w-full">
            {isCursorSession ? (
              <CursorLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            ) : isCodexSession ? (
              <CodexLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            ) : (
              <ClaudeLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium truncate text-foreground">
                {sessionName}
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <Clock className="w-2.5 h-2.5 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                  {formatTimeAgo(sessionTime, currentTime, t)}
                </span>
                {messageCount > 0 && (
                  <Badge variant="secondary" className="text-xs px-1 py-0 ml-auto group-hover:opacity-0 transition-opacity">
                    {messageCount}
                  </Badge>
                )}
                <span className="ml-1 opacity-70 group-hover:opacity-0 transition-opacity">
                  {isCursorSession ? (
                    <CursorLogo className="w-3 h-3" />
                  ) : isCodexSession ? (
                    <CodexLogo className="w-3 h-3" />
                  ) : (
                    <ClaudeLogo className="w-3 h-3" />
                  )}
                </span>
              </div>
            </div>
          </div>
        </Button>
        {!isCursorSession && (
          <div className="absolute right-2 top-1/2 transform -translate-y-1/2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all duration-200">
            {editingSession === session.id && !isCodexSession ? (
              <>
                <input
                  type="text"
                  value={editingSessionName}
                  onChange={(e) => onEditingSessionNameChange(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      onUpdateSessionSummary(project.name, session.id, editingSessionName);
                    } else if (e.key === 'Escape') {
                      onCancelEditingSession();
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-32 px-2 py-1 text-xs border border-border rounded bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                  autoFocus
                />
                <button
                  className="w-6 h-6 bg-green-50 hover:bg-green-100 dark:bg-green-900/20 dark:hover:bg-green-900/40 rounded flex items-center justify-center"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateSessionSummary(project.name, session.id, editingSessionName);
                  }}
                  title={t('tooltips.save')}
                >
                  <Check className="w-3 h-3 text-green-600 dark:text-green-400" />
                </button>
                <button
                  className="w-6 h-6 bg-gray-50 hover:bg-gray-100 dark:bg-gray-900/20 dark:hover:bg-gray-900/40 rounded flex items-center justify-center"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCancelEditingSession();
                  }}
                  title={t('tooltips.cancel')}
                >
                  <X className="w-3 h-3 text-gray-600 dark:text-gray-400" />
                </button>
              </>
            ) : (
              <>
                {!isCodexSession && (
                  <button
                    className="w-6 h-6 bg-gray-50 hover:bg-gray-100 dark:bg-gray-900/20 dark:hover:bg-gray-900/40 rounded flex items-center justify-center"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartEditingSession(session);
                    }}
                    title={t('tooltips.editSessionName')}
                  >
                    <Edit2 className="w-3 h-3 text-gray-600 dark:text-gray-400" />
                  </button>
                )}
                <button
                  className="w-6 h-6 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 rounded flex items-center justify-center"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteSession(project.name, session.id, sessionName, session.__provider);
                  }}
                  title={t('tooltips.deleteSession')}
                >
                  <Trash2 className="w-3 h-3 text-red-600 dark:text-red-400" />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default ProjectItem;