/**
 * ModalsAndOverlays.jsx - Modals and overlay components
 */

import React from 'react';
import CodeEditor from './CodeEditor';
import ImageViewer from './ImageViewer';
import TaskDetail from '../features/taskmaster/components/TaskDetail';
import PRDEditor from '../features/taskmaster/components/PRDEditor';
import FloatingTerminal from './FloatingTerminal';
import type { Project, Session, Task } from '../types/components';
import type { FileItem } from '../features/taskmaster/types';

interface ModalsAndOverlaysProps {
  // Editor state
  editingFile?: any;
  // Other props
  selectedProject?: any;
  // Task state
  shouldShowTasksTab?: any;
  // Terminal state
  showFloatingTerminal?: any;
  allImages?: any[];
  currentProject?: any;
  editingImage?: any;
  editorExpanded?: any;
  editorWidth?: string;
  floatingTerminalMode?: any;
  handleCloseEditor?: any;
  handleClosePRDEditor?: any;
  handleImageNavigate?: any;
  handleMouseDown?: any;
  handlePRDSave?: any;
  handleTaskClick?: any;
  handleTaskDetailClose?: any;
  handleTaskStatusChange?: any;
  handleToggleEditorExpand?: any;
  isMobile?: boolean;
  prdNotification?: any;
  resizeRef?: React.RefObject<HTMLDivElement>;
  selectedPRD?: any;
  selectedSession?: any;
  selectedTask?: any;
  setShowFloatingTerminal?: any;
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
              file={editingFile}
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
          file={editingFile}
          onClose={handleCloseEditor}
          projectPath={selectedProject?.path}
          isSidebar={false}
        />
      )}

      {/* Image Viewer Modal */}
      {editingImage && allImages && (
        <ImageViewer
          file={editingImage}
          onClose={handleCloseEditor}
          onNavigate={handleImageNavigate}
          currentIndex={allImages.findIndex((img) => img === editingImage.path)}
          totalImages={allImages.length}
        />
      )}

      {/* Task Detail Modal */}
      {shouldShowTasksTab && showTaskDetail && selectedTask && (
        <TaskDetail
          task={selectedTask}
          isOpen={showTaskDetail}
          onClose={handleTaskDetailClose}
          onStatusChange={handleTaskStatusChange}
          onTaskClick={handleTaskClick}
        />
      )}

      {/* PRD Editor Modal */}
      {showPRDEditor && currentProject && (
        <PRDEditor
          project={currentProject}
          projectPath={currentProject?.fullPath || currentProject?.path}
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
        <FloatingTerminal
          project={selectedProject}
          session={selectedSession}
          isPlainShell={floatingTerminalMode === 'shell'}
          visible={showFloatingTerminal}
          onClose={() => setShowFloatingTerminal(false)}
          title={floatingTerminalMode === 'shell' ? 'Terminal' : 'Claude CLI'}
        />
      )}
    </>
  );
};

export default ModalsAndOverlays;
