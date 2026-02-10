import React from 'react';
import { useTranslation } from 'react-i18next';
import Sidebar from './Sidebar';
import type { Project, Session } from '../types/domain';

interface MobileSidebarOverlayProps {
  currentVersion?: any;
  handleNewSession?: any;
  handleProjectDelete?: any;
  handleProjectSelect?: any;
  handleSessionDeleteWrapper?: any;
  handleSessionSelect?: any;
  handleSidebarRefresh?: string;
  isLoadingProjects?: boolean;
  isMobile?: boolean;
  isPWA?: boolean;
  latestVersion?: any;
  loadingProgress?: any[];
  projects?: Project[];
  releaseInfo?: any;
  selectedProject?: any;
  selectedSession?: any;
  setShowSettings?: any[];
  setShowVersionModal?: any;
  setSidebarOpen?: string;
  setSidebarVisible?: string;
  sidebarOpen?: string;
  updateAvailable?: any;
  wsLoadingProgress?: any[];
  activeSessions?: Record<string, any>;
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
  activeSessions
 }) => {
  const { t } = useTranslation('common');

  return (
    <div className={`fixed inset-0 z-50 flex transition-all duration-150 ease-out ${
      sidebarOpen ? 'opacity-100 visible' : 'opacity-0 invisible'
    }`}>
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
          onShowSettings={() => setShowSettings(true)}
          updateAvailable={updateAvailable}
          latestVersion={latestVersion}
          currentVersion={currentVersion}
          releaseInfo={releaseInfo}
          onShowVersionModal={() => setShowVersionModal(true)}
          isPWA={isPWA}
          isMobile={isMobile}
          onToggleSidebar={() => setSidebarVisible(false)}
          activeSessions={activeSessions}
        />
      </div>
    </div>
  );
}

export default MobileSidebarOverlay;