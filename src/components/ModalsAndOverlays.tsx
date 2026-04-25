/**
 * ModalsAndOverlays.jsx - Modals and overlay components
 */

import { X } from 'lucide-react';
import React from 'react';

import CodeEditor from '@/components/CodeEditor';
import ImageViewer from '@/components/ImageViewer';
import StandaloneShell from '@/components/StandaloneShell';
import PRDEditor from '@/features/taskmaster/components/PRDEditor';
import TaskDetail from '@/features/taskmaster/components/TaskDetail';
import { isRecord } from '@shared/utils/record';

import type { FloatingTerminalProps } from '@/components/FloatingTerminal';
import type { UnifiedImage } from '@/hooks/useImageOperations';

const FloatingTerminal = React.lazy(() => import('@/components/FloatingTerminal'));

function getPath(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  return typeof value.path === 'string' ? value.path : undefined;
}

interface ModalsAndOverlaysProps {
  // Editor state
  editingFile?: unknown | null;
  // Other props
  selectedProject?: FloatingTerminalProps['project'];
  // Task state
  shouldShowTasksTab?: boolean;
  // Terminal state
  showFloatingTerminal?: boolean;
  allImages?: UnifiedImage[];
  currentProject?: unknown | null;
  editingImage?: unknown | null;
  editorExpanded?: boolean;
  editorWidth?: string;
  floatingTerminalMode?: string;
  handleCloseEditor?: () => void;
  handleClosePRDEditor?: () => void;
  handleImageNavigate?: React.ComponentProps<typeof ImageViewer>['onNavigate'];
  handleMouseDown?: React.MouseEventHandler<HTMLDivElement>;
  handlePRDSave?: React.ComponentProps<typeof PRDEditor>['onSave'];
  handleTaskClick?: unknown;
  handleTaskDetailClose?: React.ComponentProps<typeof TaskDetail>['onClose'];
  handleTaskStatusChange?: unknown;
  handleToggleEditorExpand?: React.ComponentProps<typeof CodeEditor>['onToggleExpand'];
  isMobile?: boolean;
  prdNotification?: string | null;
  resizeRef?: React.RefObject<HTMLDivElement>;
  selectedPRD?: { isExisting?: boolean; name?: string; path?: string; content?: string } | null;
  selectedSession?: FloatingTerminalProps['session'];
  selectedTask?: unknown | null;
  setShowFloatingTerminal?: (show: boolean) => void;
  showPRDEditor?: boolean;
  showTaskDetail?: boolean;
}

const ModalsAndOverlays: React.FC<ModalsAndOverlaysProps> = ({
  // Editor state
  editingFile,
  editingImage,
  allImages,
  editorWidth,
  editorExpanded,
  resizeRef,
  handleCloseEditor,
  handleToggleEditorExpand,
  handleMouseDown,
  handleImageNavigate,

  // Task state
  shouldShowTasksTab,
  showTaskDetail,
  selectedTask,
  handleTaskDetailClose,
  handleTaskStatusChange,
  handleTaskClick,
  showPRDEditor,
  currentProject,
  selectedPRD,
  handleClosePRDEditor,
  handlePRDSave,
  prdNotification,

  // Terminal state
  showFloatingTerminal,
  setShowFloatingTerminal,
  floatingTerminalMode,

  // Other props
  selectedProject,
  selectedSession,
  isMobile,
}) => {
  const editingImageFile = editingImage as React.ComponentProps<typeof ImageViewer>['file'];

  return (
    <>
      {/* Code Editor Right Sidebar - Desktop only, Mobile uses modal */}
      {editingFile && !isMobile && (
        <>
          {/* Resize Handle - Hidden when expanded */}
          {!editorExpanded && (
            <div
              ref={resizeRef}
              onMouseDown={handleMouseDown}
              className="flex-shrink-0 w-1 bg-gray-200 dark:bg-gray-700 hover:bg-blue-500 dark:hover:bg-blue-600 cursor-col-resize transition-colors relative group"
              title="Drag to resize"
            >
              {/* Visual indicator on hover */}
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-1 bg-blue-500 dark:bg-blue-600 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
          )}

          {/* Editor Sidebar */}
          <div
            className={`flex-shrink-0 border-l border-gray-200 dark:border-gray-700 h-full overflow-hidden ${editorExpanded ? 'flex-1' : ''}`}
            style={editorExpanded ? {} : { width: `${editorWidth}px` }}
          >
            <CodeEditor
              file={editingFile as React.ComponentProps<typeof CodeEditor>['file']}
              onClose={handleCloseEditor}
              projectPath={selectedProject?.path}
              isSidebar={true}
              isExpanded={editorExpanded}
              onToggleExpand={handleToggleEditorExpand}
            />
          </div>
        </>
      )}

      {/* Code Editor Modal for Mobile */}
      {editingFile && isMobile && (
        <CodeEditor
          file={editingFile as React.ComponentProps<typeof CodeEditor>['file']}
          onClose={handleCloseEditor}
          projectPath={selectedProject?.path}
          isSidebar={false}
        />
      )}

      {/* Image Viewer Modal */}
      {editingImage && allImages && (
        <ImageViewer
          file={editingImageFile}
          onClose={handleCloseEditor}
          onNavigate={handleImageNavigate}
          allImages={allImages}
          currentIndex={
            editingImageFile
              ? allImages.findIndex((img) => {
                  if (editingImageFile.src && img.type === 'data-url') {
                    return img.src === editingImageFile.src;
                  }
                  if (img.type === 'file') {
                    return img.filePath === editingImageFile.path;
                  }
                  return false;
                })
              : -1
          }
          totalImages={allImages.length}
        />
      )}

      {/* Task Detail Modal */}
      {shouldShowTasksTab && showTaskDetail && selectedTask && (
        <TaskDetail
          task={selectedTask as React.ComponentProps<typeof TaskDetail>['task']}
          isOpen={showTaskDetail}
          onClose={handleTaskDetailClose}
          onStatusChange={
            handleTaskStatusChange as React.ComponentProps<typeof TaskDetail>['onStatusChange']
          }
          onTaskClick={handleTaskClick as React.ComponentProps<typeof TaskDetail>['onTaskClick']}
        />
      )}

      {/* PRD Editor Modal */}
      {showPRDEditor && currentProject && (
        <PRDEditor
          project={currentProject as React.ComponentProps<typeof PRDEditor>['project']}
          projectPath={getPath(currentProject)}
          onClose={handleClosePRDEditor}
          isNewFile={!selectedPRD?.isExisting}
          file={{
            name: selectedPRD?.name || 'prd.txt',
            path: selectedPRD?.path || '',
          }}
          initialContent={selectedPRD?.content || ''}
          onSave={handlePRDSave}
        />
      )}

      {/* PRD Notification */}
      {prdNotification && (
        <div className="fixed bottom-4 right-4 z-50 animate-in slide-in-from-bottom-2 duration-300">
          <div className="bg-green-600 text-white px-4 py-3 rounded-lg shadow-lg flex items-center gap-3">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
            <span className="font-medium">{prdNotification}</span>
          </div>
        </div>
      )}

      {/* Floating Terminal */}
      {!isMobile && showFloatingTerminal && selectedProject && (
        <React.Suspense fallback={<div className="animate-pulse h-64 bg-gray-800/50 rounded" />}>
          <FloatingTerminal
            project={selectedProject}
            session={selectedSession}
            isPlainShell={floatingTerminalMode === 'shell'}
            visible={showFloatingTerminal}
            onClose={() => setShowFloatingTerminal?.(false)}
            title={floatingTerminalMode === 'shell' ? 'Terminal' : 'Claude CLI'}
          />
        </React.Suspense>
      )}

      {/* Floating Terminal - Mobile fullscreen */}
      {isMobile && showFloatingTerminal && selectedProject && (
        <div className="fixed inset-0 z-50 bg-gray-900 flex flex-col">
          <div className="flex items-center justify-between px-3 py-2 bg-gray-800 border-b border-gray-700">
            <span className="text-sm text-gray-200">Terminal</span>
            <button
              onClick={() => setShowFloatingTerminal?.(false)}
              className="p-1 text-gray-400 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <StandaloneShell
              project={selectedProject}
              session={selectedSession ?? undefined}
              isPlainShell={floatingTerminalMode === 'shell'}
              showHeader={false}
              minimal={true}
              className="h-full"
            />
          </div>
        </div>
      )}
    </>
  );
};

export default ModalsAndOverlays;
