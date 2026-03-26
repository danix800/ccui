import { resolve } from 'path';

import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command: _command, mode }) => {
  // Load env file based on `mode` in the current working directory.
  const env = loadEnv(mode, process.cwd(), '');

  // Use process.env.PORT if available (set by dev-manager.js), otherwise fall back to env file
  const serverPort = process.env.PORT || env.PORT || 3001;
  const clientPort = process.env.VITE_PORT || env.VITE_PORT || '5173';

  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': resolve(__dirname, './src'),
        '@root': resolve(__dirname, '.'),
        '@shared': resolve(__dirname, './shared'),
      },
    },
    server: {
      port: parseInt(clientPort),
      proxy: {
        // Editor proxy needs WebSocket support for code-server
        '/api/editor/proxy': {
          target: `http://localhost:${serverPort}`,
          ws: true,
        },
        '/api': `http://localhost:${serverPort}`,
        '/ws': {
          target: `ws://localhost:${serverPort}`,
          ws: true,
        },
        '/shell': {
          target: `ws://localhost:${serverPort}`,
          ws: true,
        },
        '/asr': {
          target: `ws://localhost:${serverPort}`,
          ws: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-codemirror': [
              '@uiw/react-codemirror',
              '@codemirror/lang-css',
              '@codemirror/lang-html',
              '@codemirror/lang-javascript',
              '@codemirror/lang-json',
              '@codemirror/lang-markdown',
              '@codemirror/lang-python',
              '@codemirror/theme-one-dark',
            ],
            'vendor-xterm': [
              '@xterm/xterm',
              '@xterm/addon-fit',
              '@xterm/addon-clipboard',
              '@xterm/addon-webgl',
            ],
          },
        },
      },
    },
  };
});
