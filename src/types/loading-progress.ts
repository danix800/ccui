export interface LoadingProgress {
  /**
   * Legacy discriminator used by some UI code paths.
   * The canonical inbound WS event is `WsEvent` with `type: 'system.progress'`.
   */
  type?: 'loading_progress';
  loadId?: string;
  message?: string;
  phase?: string;
  current: number;
  total: number;
  currentProject?: string;
}
