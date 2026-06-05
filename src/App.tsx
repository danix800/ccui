/*
 * App.tsx - Main Application Component with Session Protection System
 *
 * SESSION PROTECTION SYSTEM OVERVIEW:
 * ===================================
 *
 * Problem: Automatic project updates from WebSocket would refresh the sidebar and clear chat messages
 * during active conversations, creating a poor user experience.
 *
 * Solution: Track "active sessions" and pause project updates during conversations.
 *
 * How it works:
 * 1. When user sends message → session marked as "active"
 * 2. Project updates are skipped while session is active
 * 3. When conversation completes/aborts → session marked as "inactive"
 * 4. Project updates resume normally
 *
 * Handles both existing sessions (with real IDs) and new sessions (with temporary IDs).
 */

import { I18nextProvider } from 'react-i18next';
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';

import AppContent from '@/AppContent';
import ProtectedRoute from '@/components/ProtectedRoute';
import { AuthProvider } from '@/contexts/AuthContext';
import { MarkdownReaderProvider } from '@/contexts/MarkdownReaderContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { WebSocketProvider } from '@/contexts/WebSocketContext';
import { TaskMasterProvider } from '@/features/taskmaster/contexts/TaskMasterContext';
import { TasksSettingsProvider } from '@/features/taskmaster/contexts/TasksSettingsContext';
import i18n from '@/i18n/config';
import Hub from '@/pages/Hub';
import { TTSProvider } from '@/tts/TTSContext';

// Global interface extensions
declare global {
  interface Window {
    __ROUTER_BASENAME__?: string;
    refreshProjects?: () => void;
  }
}

// Root App component with router
function App(): JSX.Element {
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <AuthProvider>
          <WebSocketProvider>
            <TasksSettingsProvider>
              <TaskMasterProvider>
                <TTSProvider>
                  <MarkdownReaderProvider>
                    <ProtectedRoute>
                      <Router
                        basename={window.__ROUTER_BASENAME__ || ''}
                        future={{
                          v7_startTransition: true,
                          v7_relativeSplatPath: true,
                        }}
                      >
                        <Routes>
                          {/* S5b — Conductor Hub stands outside the chat layout. */}
                          <Route path="/hub" element={<Hub />} />
                          {/* Use a layout route so AppContent does not unmount between "/" and "/session/:sessionId". */}
                          <Route path="/" element={<AppContent />}>
                            <Route index element={<></>} />
                            <Route path="session/:sessionId" element={<></>} />
                          </Route>
                        </Routes>
                      </Router>
                    </ProtectedRoute>
                  </MarkdownReaderProvider>
                </TTSProvider>
              </TaskMasterProvider>
            </TasksSettingsProvider>
          </WebSocketProvider>
        </AuthProvider>
      </ThemeProvider>
    </I18nextProvider>
  );
}

export default App;
