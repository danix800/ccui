import React, { useState } from 'react';
import { cn } from '../../../lib/utils';
import { api } from '../../../utils/api';
import { useTaskMaster } from '../contexts/TaskMasterContext';
import TaskHeader from '../../../components/task/TaskHeader';
import TaskMetadata from '../../../components/task/TaskMetadata';
import TaskContent from '../../../components/task/TaskContent';
import SubtaskList from '../../../components/task/SubtaskList';
import type { Task, TaskMasterTaskStatus } from '../types';
import type { Project } from '@/types/components';

interface EditedTask {
  id?: number | string;
  title?: string;
  description?: string;
  details?: string;
  status?: string;
  priority?: string;
  dependencies?: (string | number)[];
  [key: string]: unknown;
}

interface TaskMasterTask {
  id: number | string;
  title: string;
  description?: string;
  details?: string;
  status: string;
  priority: string;
  dependencies?: (string | number)[];
  subtasks?: TaskMasterTask[];
  [key: string]: unknown;
}

interface TaskDetailProps {
  className?: string;
  isOpen?: boolean;
  onClose?: () => void;
  onEdit?: (task: EditedTask) => void;
  onStatusChange?: (taskId: string | number, newStatus: TaskMasterTaskStatus) => void;
  onTaskClick?: ((taskId: string | number) => void) | null;
  task?: TaskMasterTask;
}

const TaskDetail: React.FC<TaskDetailProps> = ({
  task,
  onClose,
  onEdit,
  onStatusChange,
  onTaskClick,
  isOpen = true,
  className = '',
}: TaskDetailProps) => {
  const [editMode, setEditMode] = useState<boolean>(false);
  const [editedTask, setEditedTask] = useState<EditedTask>((task as EditedTask) || {});
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const { currentProject, refreshTasks } = useTaskMaster();

  if (!isOpen || !task) return null;

  const handleSave = async (): Promise<void> => {
    if (!currentProject) return;

    setIsSaving(true);
    try {
      // Only include changed fields
      const updates: Record<string, string | undefined> = {};
      if (editedTask.title !== task.title) updates.title = editedTask.title;
      if (editedTask.description !== task.description) updates.description = editedTask.description;
      if (editedTask.details !== task.details) updates.details = editedTask.details;

      if (Object.keys(updates).length > 0) {
        const response = await api.taskmaster.updateTask(
          currentProject.name,
          String(task.id),
          updates
        );

        if (response.ok) {
          // Refresh tasks to get updated data
          refreshTasks?.();
          onEdit?.(editedTask);
          setEditMode(false);
        } else {
          const error = await response.json();
          console.error('Failed to update task:', error);
          alert(`Failed to update task: ${error.message}`);
        }
      } else {
        setEditMode(false);
      }
    } catch (error) {
      console.error('Error updating task:', error);
      alert('Error updating task. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleStatusChange = async (newStatus: TaskMasterTaskStatus): Promise<void> => {
    if (!currentProject) return;

    try {
      const response = await api.taskmaster.updateTask(currentProject.name, String(task.id), {
        status: newStatus,
      });

      if (response.ok) {
        refreshTasks?.();
        onStatusChange?.(task.id, newStatus);
      } else {
        const error = await response.json();
        console.error('Failed to update task status:', error);
        alert(`Failed to update task status: ${error.message}`);
      }
    } catch (error) {
      console.error('Error updating task status:', error);
      alert('Error updating task status. Please try again.');
    }
  };

  const handleEditModeToggle = async (): Promise<void> => {
    if (editMode) {
      setEditMode(false);
      setEditedTask(task as EditedTask);
    } else {
      setEditMode(true);
    }
  };

  const handleCancelEdit = async (): Promise<void> => {
    setEditMode(false);
    setEditedTask(task as EditedTask);
  };

  return (
    <div className="modal-backdrop fixed inset-0 flex items-center justify-center z-[100] md:p-4 bg-black/50">
      <div
        className={cn(
          'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 md:rounded-lg shadow-xl',
          'w-full md:max-w-4xl h-full md:h-[90vh] flex flex-col',
          className
        )}
      >
        {/* Header */}
        <TaskHeader
          task={task as never}
          editMode={editMode}
          editedTask={editedTask as never}
          isSaving={isSaving}
          onEdit={setEditedTask as never}
          onSave={handleSave}
          onCancelEdit={handleCancelEdit}
          onClose={onClose}
        />

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 min-h-0">
          {/* Status and Metadata Row */}
          <TaskMetadata
            task={task as never}
            onTaskClick={
              onTaskClick ? (t: { id: string | number }) => onTaskClick(t.id) : undefined
            }
          />

          {/* Task Content */}
          <TaskContent
            task={task as never}
            editMode={editMode}
            editedTask={editedTask as never}
            onEdit={setEditedTask as never}
          />

          {/* Subtasks */}
          <SubtaskList subtasks={task.subtasks} />
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-4 md:p-6 border-t border-gray-200 dark:border-gray-700 flex-shrink-0">
          <div className="text-sm text-gray-500 dark:text-gray-400">Task ID: {task.id}</div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-md transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TaskDetail;
