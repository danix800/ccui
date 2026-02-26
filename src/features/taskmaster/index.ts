// Taskmaster feature public API

export const FEATURE_NAME = 'taskmaster';

// Main components
export { default as TaskList } from './components/TaskList';
export { default as CreateTaskModal } from './components/CreateTaskModal';
export { default as GenerateTasksModal } from './components/GenerateTasksModal';
export { default as TaskCard } from './components/TaskCard';
export { default as TaskDetail } from './components/TaskDetail';
export { default as TaskIndicator } from './components/TaskIndicator';
export { default as TaskMasterStatus } from './components/TaskMasterStatus';
export { default as TaskMasterSetupBanner } from './components/TaskMasterSetupBanner';
export { default as TaskMasterSetupWizard } from './components/TaskMasterSetupWizard';
export { default as TasksSettings } from './components/TasksSettings';
export { default as NextTaskBanner } from './components/NextTaskBanner';
export { default as TaskCompletionBanner } from './components/TaskCompletionBanner';

// PRD Editor components
export { default as PRDEditor } from './components/PRDEditor';
export { default as PRDEditorHeader } from './components/PRDEditorHeader';
export { default as PRDEditorFooter } from './components/PRDEditorFooter';
export { default as TemplateSelector } from './components/TemplateSelector';

// Hooks
export { useTaskState, useTaskFiltering, useTaskMasterSetup } from './hooks/useTaskOperations';
export {
  usePRDTemplates,
  usePRDConflictDetector,
  usePRDFileOperations,
  usePRDEditor,
} from './hooks/usePRDOperations';
export { useNextTaskBanner } from './hooks/useNextTaskBanner';

// Contexts
export { TaskMasterProvider } from './contexts/TaskMasterContext';
export { useTaskMaster } from './contexts/useTaskMaster';
export { TasksSettingsProvider } from './contexts/TasksSettingsContext';
export { useTasksSettings } from './contexts/useTasksSettings';

// Services
export { TaskMasterProjectService } from './services/taskMasterProjectService';
export { TaskMasterTaskService } from './services/taskMasterTaskService';
