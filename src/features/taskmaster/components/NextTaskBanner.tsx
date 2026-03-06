import React from 'react';

import { NextTaskBannerContent } from '@/components/NextTaskBannerContent';
import CreateTaskModal from '@/features/taskmaster/components/CreateTaskModal';
import { TaskCompletionBanner } from '@/features/taskmaster/components/TaskCompletionBanner';
import TaskDetail from '@/features/taskmaster/components/TaskDetail';
import { TaskMasterCLIModal } from '@/features/taskmaster/components/TaskMasterCLIModal';
import { TaskMasterSetupBanner } from '@/features/taskmaster/components/TaskMasterSetupBanner';
import TemplateSelector from '@/features/taskmaster/components/TemplateSelector';
import { useTaskMaster } from '@/features/taskmaster/contexts/useTaskMaster';
import { useNextTaskBanner } from '@/features/taskmaster/hooks/useNextTaskBanner';

interface NextTaskBannerProps {
  className?: string;
  onShowAllTasks?: () => void;
  onStartTask?: () => void;
}

const NextTaskBanner: React.FC<NextTaskBannerProps> = ({
  onShowAllTasks,
  onStartTask,
  className = '',
}: NextTaskBannerProps) => {
  const {
    nextTask,
    tasks,
    currentProject,
    isLoadingTasks,
    projectTaskMaster,
    refreshTasks,
    refreshProjects,
  } = useTaskMaster();
  const {
    showTaskOptions,
    setShowTaskOptions,
    showCreateTaskModal,
    setShowCreateTaskModal,
    showTemplateSelector,
    setShowTemplateSelector,
    showCLI,
    setShowCLI,
    showTaskDetail,
    setShowTaskDetail,
    isLoading,
    handleCreateManualTask,
    handleParsePRD,
  } = useNextTaskBanner(
    currentProject,
    async () => {
      await refreshProjects();
    },
    refreshTasks
  );

  // Don't show if no project or still loading
  if (!currentProject || isLoadingTasks) {
    return null;
  }

  let bannerContent;

  // Show setup message only if no tasks exist AND TaskMaster is not configured
  if ((!tasks || tasks.length === 0) && !projectTaskMaster?.hasTaskmaster) {
    bannerContent = (
      <TaskMasterSetupBanner
        className={className}
        showTaskOptions={showTaskOptions}
        setShowTaskOptions={setShowTaskOptions}
        projectTaskMaster={projectTaskMaster || undefined}
        isLoading={isLoading}
        setShowCLI={setShowCLI}
        handleCreateManualTask={handleCreateManualTask}
        handleParsePRD={handleParsePRD}
      />
    );
  } else if (nextTask) {
    // Show next task if available
    bannerContent = (
      <NextTaskBannerContent
        className={className}
        nextTask={nextTask}
        onStartTask={onStartTask}
        setShowTaskDetail={setShowTaskDetail}
        onShowAllTasks={onShowAllTasks}
      />
    );
  } else if (tasks && tasks.length > 0) {
    // Show completion message only if there are tasks and all are done
    bannerContent = (
      <TaskCompletionBanner className={className} tasks={tasks} onShowAllTasks={onShowAllTasks} />
    );
  } else {
    // TaskMaster is configured but no tasks exist - don't show anything in chat
    bannerContent = null;
  }

  return (
    <>
      {bannerContent}

      {/* Create Task Modal */}
      {showCreateTaskModal && (
        <CreateTaskModal
          currentProject={currentProject}
          onClose={() => setShowCreateTaskModal(false)}
          onTaskCreated={() => {
            refreshTasks();
            setShowCreateTaskModal(false);
          }}
        />
      )}

      {/* Template Selector Modal */}
      {showTemplateSelector && (
        <TemplateSelector
          currentProject={currentProject}
          onClose={() => setShowTemplateSelector(false)}
          onTemplateApplied={() => {
            refreshTasks();
            setShowTemplateSelector(false);
          }}
        />
      )}

      {/* TaskMaster CLI Setup Modal */}
      <TaskMasterCLIModal
        showCLI={showCLI}
        setShowCLI={setShowCLI}
        currentProject={currentProject}
      />

      {/* Task Detail Modal */}
      {showTaskDetail && nextTask && (
        <TaskDetail
          task={nextTask}
          isOpen={showTaskDetail}
          onClose={() => setShowTaskDetail(false)}
          onStatusChange={() => refreshTasks?.()}
          onTaskClick={null} // Disable dependency navigation in NextTaskBanner for now
        />
      )}
    </>
  );
};

export default NextTaskBanner;
