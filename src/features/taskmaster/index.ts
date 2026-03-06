// Taskmaster feature public API

export const FEATURE_NAME = 'taskmaster';

// Main components
export { default as TaskList } from '@/features/taskmaster/components/TaskList';
export { default as CreateTaskModal } from '@/features/taskmaster/components/CreateTaskModal';
export { default as GenerateTasksModal } from '@/features/taskmaster/components/GenerateTasksModal';
export { default as TaskCard } from '@/features/taskmaster/components/TaskCard';
export { default as TaskDetail } from '@/features/taskmaster/components/TaskDetail';
export { default as TaskIndicator } from '@/features/taskmaster/components/TaskIndicator';
export { default as TaskMasterStatus } from '@/features/taskmaster/components/TaskMasterStatus';
export { default as TaskMasterSetupBanner } from '@/features/taskmaster/components/TaskMasterSetupBanner';
export { default as TaskMasterSetupWizard } from '@/features/taskmaster/components/TaskMasterSetupWizard';
export { default as TasksSettings } from '@/features/taskmaster/components/TasksSettings';
export { default as NextTaskBanner } from '@/features/taskmaster/components/NextTaskBanner';
export { default as TaskCompletionBanner } from '@/features/taskmaster/components/TaskCompletionBanner';

// PRD Editor components
export { default as PRDEditor } from '@/features/taskmaster/components/PRDEditor';
export { default as PRDEditorHeader } from '@/features/taskmaster/components/PRDEditorHeader';
export { default as PRDEditorFooter } from '@/features/taskmaster/components/PRDEditorFooter';
export { default as TemplateSelector } from '@/features/taskmaster/components/TemplateSelector';

// Hooks
export {
  useTaskState,
  useTaskFiltering,
  useTaskMasterSetup,
} from '@/features/taskmaster/hooks/useTaskOperations';
export {
  usePRDTemplates,
  usePRDConflictDetector,
  usePRDFileOperations,
  usePRDEditor,
} from '@/features/taskmaster/hooks/usePRDOperations';
export { useNextTaskBanner } from '@/features/taskmaster/hooks/useNextTaskBanner';

// Contexts
export { TaskMasterProvider } from '@/features/taskmaster/contexts/TaskMasterContext';
export { useTaskMaster } from '@/features/taskmaster/contexts/useTaskMaster';
export { TasksSettingsProvider } from '@/features/taskmaster/contexts/TasksSettingsContext';
export { useTasksSettings } from '@/features/taskmaster/contexts/useTasksSettings';

// Services
export { TaskMasterProjectService } from '@/features/taskmaster/services/taskMasterProjectService';
export { TaskMasterTaskService } from '@/features/taskmaster/services/taskMasterTaskService';
