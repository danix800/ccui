import React from 'react';
import ReactDOM from 'react-dom/client';

import App from '@/App';
import '@/index.css';
import '@excalidraw/excalidraw/index.css';
import 'katex/dist/katex.min.css';
import { createLogger } from '@/utils/logger';

const log = createLogger('main');

// Initialize i18n
import '@/i18n/config';

// Safely get root element with proper type assertion
const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element not found. Cannot start the application.');
}

async function main() {
  // Clean up stale service workers BEFORE rendering to prevent race conditions
  // where a cached SW intercepts API calls before being unregistered
  if ('serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((r) => r.unregister()));
    } catch (err) {
      log.warn('failed to unregister service workers', { err });
    }
  }

  ReactDOM.createRoot(rootElement!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

main();
