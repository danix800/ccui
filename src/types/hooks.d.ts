export interface SessionData {
  isCursorSession: boolean;
  isCodexSession: boolean;
  isOpencodeSession: boolean;
  isDshSession: boolean;
  sessionDate: Date;
  sessionName: string;
  sessionTime: string;
  messageCount: number;
  sessionStatus?: 'running' | 'waiting_input' | 'idle' | 'completed' | 'error' | string;
  hasActiveStatus: boolean;
  diffInMinutes: number;
}

export interface CopyToastState {
  message: string;
}

export interface SessionDeleteConfirmation {
  projectName: string;
  sessionId: string;
  sessionTitle: string;
  provider?: string;
}

export interface DeleteMultiSessionsConfirmation {
  project: Project;
  sessionCount: number;
}

export interface ContextMenuState {
  project: Project;
  x: number;
  y: number;
}
