/**
 * Hook for organizing Sidebar component props
 * Groups sidebar-related props for both desktop and mobile sidebars
 */
export function useSidebarProps({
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
  setSidebarVisible
}) {
  const sidebarProps = {
    projects,
    selectedProject,
    selectedSession,
    onProjectSelect: handleProjectSelect,
    onSessionSelect: handleSessionSelect,
    onNewSession: handleNewSession,
    onSessionDelete: handleSessionDeleteWrapper,
    onProjectDelete: handleProjectDelete,
    isLoading: isLoadingProjects,
    loadingProgress: loadingProgress || wsLoadingProgress,
    onRefresh: handleSidebarRefresh,
    onShowSettings: () => setShowSettings(true),
    updateAvailable,
    latestVersion,
    currentVersion,
    releaseInfo,
    onShowVersionModal: () => setShowVersionModal(true),
    isPWA,
    isMobile,
    onToggleSidebar: () => setSidebarVisible(false)
  };

  return { sidebarProps };
}