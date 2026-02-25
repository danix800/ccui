/**
 * Global window extensions and declarations
 */

// Extend the Window interface to include custom global functions
declare global {
  interface Window {
    refreshProjects?: () => void;
    [key: string]: unknown;
  }
}

export {};
