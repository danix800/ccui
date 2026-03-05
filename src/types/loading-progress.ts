export interface LoadingProgress {
  /**
   * Legacy discriminator used by some UI code paths.
   * The canonical inbound WS event is `WsEvent` with `type: 'system.progress'`.
   */
  type?: 'loading_progress';
  loadId?: string;
  message?: string;
  phase?: string;
  step?: string;
  progress?: number;
  current: number;
  total: number;
  /**
   * @deprecated Use `step` instead.
   */
  currentProject?: string;
}
