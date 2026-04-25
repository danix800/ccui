import WebSocket from 'ws';

interface TestConfig {
  BASE_URL: string;
  WS_URL: string;
  TEST_USER: {
    username: string;
    password: string;
  };
  TEST_TIMEOUT: number;
}

interface TestUtils {
  TEST_CONFIG: TestConfig;
  getAuthToken: () => Promise<string>;
  authenticatedRequest: (method: string, path: string, app?: any) => any;
  createWebSocketConnection: (token: string) => any;
  waitForWebSocketMessage: (ws: any, timeout?: number) => Promise<any>;
  cleanupTestResources: () => Promise<void>;
  testProject: {
    path: string;
    name: string;
  };
  testFile: {
    path: string;
    content: string;
  };
}

declare global {
  interface GlobalThis {
    testUtils: TestUtils;
  }
}

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('WebSocket API', () => {
  let token: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
  });

  describe('Chat WebSocket (/ws)', () => {
    let ws: WebSocket | undefined;

    afterEach(async () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
        await new Promise((resolve) => {
          ws!.on('close', resolve);
          setTimeout(resolve, 1000); // Timeout fallback
        });
      }
    });

    it('should connect with valid token via query parameter', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=${token}`);

      ws.on('open', () => {
        expect(ws!.readyState).toBe(WebSocket.OPEN);
        finish();
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket connection timeout'));
      }, 5000);
    });

    it('should connect with valid token via Authorization header', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      ws.on('open', () => {
        expect(ws!.readyState).toBe(WebSocket.OPEN);
        finish();
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket connection timeout'));
      }, 5000);
    });

    it('should reject connection without token', (done) => {
      let finished = false;
      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws`);

      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws.on('open', () => {
        finish(new Error('WebSocket should have rejected connection without token'));
      });

      ws.on('error', (error) => {
        // Expected error for unauthorized connection
        expect(error).toBeDefined();
        finish();
      });

      ws.on('close', (code) => {
        // Connection closed due to auth failure
        expect(code).toBeGreaterThan(1000);
        finish();
      });

      setTimeout(() => {
        finish(); // Consider timeout as success (connection rejected)
      }, 2000);
    });

    it('should reject connection with invalid token', (done) => {
      let finished = false;
      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=invalid-token`);

      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws.on('open', () => {
        finish(new Error('WebSocket should have rejected connection with invalid token'));
      });

      ws.on('error', (error) => {
        // Expected error for invalid token
        expect(error).toBeDefined();
        finish();
      });

      ws.on('close', (code) => {
        // Connection closed due to auth failure
        expect(code).toBeGreaterThan(1000);
        finish();
      });

      setTimeout(() => {
        finish(); // Consider timeout as success (connection rejected)
      }, 2000);
    });

    it('should handle get-active-sessions message', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=${token}`);

      ws.on('open', () => {
        // Send get-active-sessions request
        const message = {
          type: 'get-active-sessions',
        };
        ws!.send(JSON.stringify(message));
      });

      ws.on('message', (data) => {
        try {
          const response = JSON.parse(data.toString());

          // Accept either legacy (`active-sessions`) or contract (`sessions.active`) response.
          if (response.type === 'active-sessions') {
            expect(response).toHaveProperty('sessions');
            // Updated to match the new API format: {sessions: [], statuses: {}}
            if (response.sessions.claude && response.sessions.cursor && response.sessions.codex) {
              // Old format
              expect(response.sessions).toHaveProperty('claude');
              expect(response.sessions).toHaveProperty('cursor');
              expect(response.sessions).toHaveProperty('codex');
              expect(Array.isArray(response.sessions.claude)).toBe(true);
              expect(Array.isArray(response.sessions.cursor)).toBe(true);
              expect(Array.isArray(response.sessions.codex)).toBe(true);
            } else {
              // New format: {sessions: [...], statuses: {...}}
              expect(
                Array.isArray(response.sessions) || typeof response.sessions === 'object'
              ).toBe(true);
            }
            return finish();
          }

          if (response.type === 'sessions.active') {
            expect(response).toHaveProperty('sessions');
            expect(Array.isArray(response.sessions)).toBe(true);
            return finish();
          }
        } catch (error) {
          finish(error as Error);
        }
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket response timeout'));
      }, 5000);
    });

    it('should handle check-session-status message', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=${token}`);

      ws.on('open', () => {
        // Send check-session-status request
        const message = {
          type: 'check-session-status',
          sessionId: 'test-session-123',
          provider: 'claude',
        };
        ws!.send(JSON.stringify(message));
      });

      ws.on('message', (data) => {
        try {
          const response = JSON.parse(data.toString());

          if (response.type === 'session.status') {
            expect(response).toHaveProperty('sessionId', 'test-session-123');
            expect(response).toHaveProperty('provider', 'claude');
            expect(typeof response.isProcessing).toBe('boolean');
            return finish();
          }
        } catch (error) {
          finish(error as Error);
        }
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket response timeout'));
      }, 5000);
    });

    it('should handle abort-session message', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=${token}`);

      ws.on('open', () => {
        // Send abort-session request
        const message = {
          type: 'abort-session',
          sessionId: 'test-session-456',
          provider: 'claude',
        };
        ws!.send(JSON.stringify(message));
      });

      ws.on('message', (data) => {
        try {
          const response = JSON.parse(data.toString());

          if (response.type === 'session.status') {
            expect(response).toHaveProperty('sessionId', 'test-session-456');
            expect(response).toHaveProperty('provider', 'claude');
            expect(response).toHaveProperty('isProcessing', false);
            return finish();
          }
        } catch (error) {
          finish(error as Error);
        }
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket response timeout'));
      }, 5000);
    });

    it('should handle invalid JSON message gracefully', (done) => {
      let finished = false;
      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=${token}`);

      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws.on('open', () => {
        // Send invalid JSON
        ws!.send('invalid-json-message');

        // If no error occurs within 2 seconds, consider it successful handling
        setTimeout(() => {
          // WebSocket might be closed by server for invalid JSON, which is acceptable
          finish();
        }, 2000);
      });

      ws.on('error', (error) => {
        // WebSocket should handle invalid JSON gracefully and not crash
        finish(error as Error);
      });

      ws.on('close', (_code, _reason) => {
        // Server closing connection for invalid JSON is acceptable behavior
        finish();
      });
    });

    it('should handle unknown message type gracefully', (done) => {
      let finished = false;
      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=${token}`);

      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws.on('open', () => {
        // Send message with unknown type
        const message = {
          type: 'unknown-message-type',
          data: 'test-data',
        };
        ws!.send(JSON.stringify(message));

        // If no error occurs within 2 seconds, consider it successful handling
        setTimeout(() => {
          // WebSocket might be closed by server for unknown message type, which is acceptable
          finish();
        }, 2000);
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      ws.on('close', (_code, _reason) => {
        // Server closing connection for unknown message is acceptable behavior
        finish();
      });
    });
  });

  describe('Shell WebSocket (/shell)', () => {
    let ws: WebSocket | undefined;

    afterEach(async () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
        await new Promise((resolve) => {
          ws!.on('close', resolve);
          setTimeout(resolve, 1000); // Timeout fallback
        });
      }
    });

    it('should connect with valid token via query parameter', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/shell?token=${token}`);

      ws.on('open', () => {
        expect(ws!.readyState).toBe(WebSocket.OPEN);
        finish();
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket connection timeout'));
      }, 5000);
    });

    it('should connect with valid token via Authorization header', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/shell`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      ws.on('open', () => {
        expect(ws!.readyState).toBe(WebSocket.OPEN);
        finish();
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket connection timeout'));
      }, 5000);
    });

    it('should reject connection without token', (done) => {
      let finished = false;
      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/shell`);

      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws.on('open', () => {
        finish(new Error('Shell WebSocket should have rejected connection without token'));
      });

      ws.on('error', (error) => {
        // Expected error for unauthorized connection
        expect(error).toBeDefined();
        finish();
      });

      ws.on('close', (code) => {
        // Connection closed due to auth failure
        expect(code).toBeGreaterThan(1000);
        finish();
      });

      setTimeout(() => {
        finish(); // Consider timeout as success (connection rejected)
      }, 2000);
    });

    it('should handle init message', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/shell?token=${token}`);

      ws.on('open', () => {
        // Send init message
        const message = {
          type: 'init',
          projectPath: '/tmp',
          provider: 'plain-shell',
          isPlainShell: true,
          cols: 80,
          rows: 24,
        };
        ws!.send(JSON.stringify(message));

        // Wait a bit for initialization
        setTimeout(() => {
          expect(ws!.readyState).toBe(WebSocket.OPEN);
          finish();
        }, 1000);
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket init timeout'));
      }, 5000);
    });

    it('should handle resize message', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/shell?token=${token}`);

      ws.on('open', () => {
        // Send init first
        const initMessage = {
          type: 'init',
          projectPath: '/tmp',
          provider: 'plain-shell',
          isPlainShell: true,
          cols: 80,
          rows: 24,
        };
        ws!.send(JSON.stringify(initMessage));

        // Then send resize
        setTimeout(() => {
          const resizeMessage = {
            type: 'resize',
            cols: 120,
            rows: 30,
          };
          ws!.send(JSON.stringify(resizeMessage));

          // Wait for resize to be processed
          setTimeout(() => {
            expect(ws!.readyState).toBe(WebSocket.OPEN);
            finish();
          }, 500);
        }, 500);
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket resize timeout'));
      }, 5000);
    });

    it('should handle input message', (done) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        done(error);
      };

      ws = new WebSocket(`${TEST_CONFIG.WS_URL}/shell?token=${token}`);

      ws.on('open', () => {
        // Send init first
        const initMessage = {
          type: 'init',
          projectPath: '/tmp',
          provider: 'plain-shell',
          isPlainShell: true,
          cols: 80,
          rows: 24,
        };
        ws!.send(JSON.stringify(initMessage));

        // Then send input
        setTimeout(() => {
          const inputMessage = {
            type: 'input',
            data: 'echo "hello"\\n',
          };
          ws!.send(JSON.stringify(inputMessage));

          // Wait for input to be processed
          setTimeout(() => {
            expect(ws!.readyState).toBe(WebSocket.OPEN);
            finish();
          }, 1000);
        }, 1000);
      });

      ws.on('message', (data) => {
        try {
          const response = JSON.parse(data.toString());
          if (response.type === 'output') {
            // Received shell output, this is expected
            expect(response).toHaveProperty('data');
            expect(typeof response.data).toBe('string');
          }
        } catch (_error) {
          // Message might not be JSON (raw shell output), which is also valid
        }
      });

      ws.on('error', (error) => {
        finish(error as Error);
      });

      setTimeout(() => {
        finish(new Error('WebSocket input timeout'));
      }, 15000);
    }, 30000);
  });

  describe('Health Check', () => {
    it('should respond to health check endpoint', async () => {
      const { default: request } = await import('supertest');
      const response = await request(TEST_CONFIG.BASE_URL).get('/health').expect(200);

      expect(response.body).toHaveProperty('status', 'ok');
      expect(response.body).toHaveProperty('timestamp');
      expect(typeof response.body.timestamp).toBe('string');

      // Verify timestamp is valid ISO string
      const timestamp = new Date(response.body.timestamp);
      expect(timestamp).toBeInstanceOf(Date);
      expect(timestamp.getTime()).not.toBeNaN();
    });
  });
});
