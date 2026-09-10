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
 *
 * PUBLIC-SHARE ROUTE (P3-3):
 * ==========================
 * `/share/:token` is intentionally mounted OUTSIDE <ProtectedRoute> so that
 * unauthenticated visitors can view a read-only session snapshot. The route
 * tree is exported as `<AppRoutes>` to make routing unit-testable without
 * spinning up the full provider stack.
 */

import { I18nextProvider } from 'react-i18next';
import { BrowserRouter as Router, Route, Routes, useNavigate } from 'react-router-dom';

import AppContent from '@/AppContent';
import InboxToastHost from '@/components/inbox/InboxToast';
import ProtectedRoute from '@/components/ProtectedRoute';
import { AuthProvider } from '@/contexts/AuthContext';
import { MarkdownReaderProvider } from '@/contexts/MarkdownReaderContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { WebSocketProvider } from '@/contexts/WebSocketContext';
import { TaskMasterProvider } from '@/features/taskmaster/contexts/TaskMasterContext';
import { TasksSettingsProvider } from '@/features/taskmaster/contexts/TasksSettingsContext';
import i18n from '@/i18n/config';
import Hub from '@/pages/Hub';
import Inbox from '@/pages/Inbox';
import PublicPresentationPage from '@/pages/PublicPresentationPage';
import { TTSProvider } from '@/tts/TTSContext';

import type { InboxItem } from '@/types/inbox';

// Global interface extensions
declare global {
  interface Window {
    __ROUTER_BASENAME__?: string;
    refreshProjects?: () => void;
  }
}

// Override-6 (G6 plan): InboxToastHost must mount globally so toasts fire
// from any route. It needs `useNavigate`, so wrap in a tiny inline component
// that lives INSIDE <Router> but OUTSIDE <Routes>.
function InboxToastMount(): JSX.Element {
  const navigate = useNavigate();
  return (
    <InboxToastHost
      onClickItem={(item: InboxItem) => {
        if (item.target_session_exists) {
          navigate(`/session/${encodeURIComponent(item.target_session_id)}`);
        }
      }}
    />
  );
}

/**
 * ProtectedApp — everything the authenticated user sees. Wraps the
 * pre-existing route tree in <ProtectedRoute> so login/setup/onboarding
 * gates continue to apply exactly as before. The extra InboxToastMount
 * inside this branch is intentional: toasts don't make sense on the
 * public share page.
 */
function ProtectedApp(): JSX.Element {
  return (
    <ProtectedRoute>
      <>
        <Routes>
          {/* S5b — Conductor Hub stands outside the chat layout. */}
          <Route path="/hub" element={<Hub />} />
          {/* S6 — Triage Inbox stands outside the chat layout. */}
          <Route path="/inbox" element={<Inbox />} />
          {/* Use a layout route so AppContent does not unmount between "/" and "/session/:sessionId". */}
          <Route path="/" element={<AppContent />}>
            <Route index element={<></>} />
            <Route path="session/:sessionId" element={<></>} />
          </Route>
        </Routes>
        {/* Override-6: toast host persists across route changes. */}
        <InboxToastMount />
      </>
    </ProtectedRoute>
  );
}

/**
 * AppRoutes — top-level route tree used by <App/>. Exported so route
 * wiring can be tested with a MemoryRouter without booting the full
 * provider stack. The public `/share/:token` route MUST be listed
 * before the catch-all so it doesn't fall into <ProtectedApp/>.
 */
export function AppRoutes(): JSX.Element {
  return (
    <Routes>
      {/* Public read-only session viewer — unauthenticated. */}
      <Route path="/share/:token" element={<PublicPresentationPage />} />
      {/* Everything else goes through the auth gate. */}
      <Route path="/*" element={<ProtectedApp />} />
    </Routes>
  );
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
                    <Router
                      basename={window.__ROUTER_BASENAME__ || ''}
                      future={{
                        v7_startTransition: true,
                        v7_relativeSplatPath: true,
                      }}
                    >
                      <AppRoutes />
                    </Router>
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
