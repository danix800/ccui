import React from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import './index.css';
import 'katex/dist/katex.min.css';

// Initialize i18n
import './i18n/config.js';

// Clean up stale service workers on app load to prevent caching issues after builds
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations: readonly ServiceWorkerRegistration[]) => {
      registrations.forEach((registration: ServiceWorkerRegistration) => {
        registration.unregister();
      });
    })
    .catch((err: Error) => {
      console.warn('Failed to unregister service workers:', err);
    });
}

// Safely get root element with proper type assertion
const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element not found. Cannot start the application.');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
