import React from 'react';
import { useTranslation } from 'react-i18next';

import Sidebar from '@/components/Sidebar';

import type { SessionStatus } from '@/features/chat/hooks/useSessions';
import type { ReleaseInfo } from '@/types/hooks';
import type { LoadingProgress } from '@/types/loading-progress';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface MobileSidebarOverlayProps {
  currentVersion?: string;
  handleNewSession?: (projectName: string) => void;
  handleProjectDelete?: (projectName: string) => void;
  handleProjectSelect?: (project: ProjectViewModel) => void;
  handleSessionDeleteWrapper?: (sessionId: string) => void;
  handleSessionSelect?: (session: SessionListItem) => void;
  handleSidebarRefresh?: () => void;
  isLoadingProjects?: boolean;
  isMobile?: boolean;
  isPWA?: boolean;
  latestVersion?: string;
  loadingProgress?: LoadingProgress;
  projects?: ProjectViewModel[];
  releaseInfo?: ReleaseInfo | null;
  selectedProject?: ProjectViewModel | null;
  selectedSession?: SessionListItem | null;
  setShowSettings?: (show: boolean) => void;
  setShowVersionModal?: (show: boolean) => void;
  setSidebarOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setSidebarVisible?: (visible: boolean) => void;
  sidebarOpen: boolean;
  updateAvailable?: boolean;
  wsLoadingProgress?: LoadingProgress;
  activeSessions: Record<string, SessionStatus>;
  onAcknowledgeSession?: (sessionId: string) => void;
  additionalSessions: Record<string, SessionListItem[]>;
  loadingSessions: Record<string, boolean>;
  initialSessionsLoaded: Record<string, boolean>;
  currentTime: Date;
  loadMoreSessions: (project: ProjectViewModel) => Promise<void>;
}

/**
 * Mobile sidebar overlay component
 * Shows sidebar in a modal overlay for mobile devices
 */
const MobileSidebarOverlay: React.FC<MobileSidebarOverlayProps> = ({
  sidebarOpen,
  setSidebarOpen,
  projects,
  selectedProject,
  selectedSession,
  handleProjectSelect,
  handleSessionSelect,
  handleNewSession,
  handleSessionDeleteWrapper,
  handleProjectDelete,
  isLoadingProjects,
  loadingProgress,
  wsLoadingProgress,
  handleSidebarRefresh,
  setShowSettings,
  updateAvailable,
  latestVersion,
  currentVersion,
  releaseInfo,
  setShowVersionModal,
  isPWA,
  isMobile,
  setSidebarVisible,
  activeSessions,
  onAcknowledgeSession,
  additionalSessions,
  loadingSessions,
  initialSessionsLoaded,
  currentTime,
  loadMoreSessions,
}) => {
  const { t } = useTranslation('common');

  return (
    <div
      className={`fixed inset-0 z-50 flex transition-all duration-150 ease-out ${
        sidebarOpen ? 'opacity-100 visible' : 'opacity-0 invisible'
      }`}
    >
      <button
        className="fixed inset-0 bg-background/80 backdrop-blur-sm transition-opacity duration-150 ease-out"
        onClick={(e) => {
          e.stopPropagation();
          setSidebarOpen(false);
        }}
        onTouchStart={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setSidebarOpen(false);
        }}
        aria-label={t('versionUpdate.ariaLabels.closeSidebar')}
      />
      <div
        className={`relative w-[85vw] max-w-sm sm:w-80 h-full bg-card border-r border-border transform transition-transform duration-150 ease-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <Sidebar
          projects={projects}
          selectedProject={selectedProject}
          selectedSession={selectedSession}
          onProjectSelect={handleProjectSelect}
          onSessionSelect={handleSessionSelect}
          onNewSession={handleNewSession}
          onSessionDelete={handleSessionDeleteWrapper}
          onProjectDelete={handleProjectDelete}
          isLoading={isLoadingProjects}
          loadingProgress={loadingProgress || wsLoadingProgress}
          onRefresh={handleSidebarRefresh}
          onShowSettings={() => setShowSettings?.(true)}
          updateAvailable={updateAvailable}
          latestVersion={latestVersion}
          currentVersion={currentVersion}
          releaseInfo={releaseInfo}
          onShowVersionModal={() => setShowVersionModal?.(true)}
          isPWA={isPWA}
          isMobile={isMobile}
          onToggleSidebar={() => setSidebarVisible && setSidebarVisible(false)}
          activeSessions={activeSessions as Record<string, SessionStatus>}
          onAcknowledgeSession={onAcknowledgeSession}
          additionalSessions={additionalSessions}
          loadingSessions={loadingSessions}
          initialSessionsLoaded={initialSessionsLoaded}
          currentTime={currentTime}
          loadMoreSessions={loadMoreSessions}
        />
      </div>
    </div>
  );
};

export default MobileSidebarOverlay;
