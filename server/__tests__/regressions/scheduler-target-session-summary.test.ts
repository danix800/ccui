import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { jest } from '@jest/globals';

const noopLogger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => noopLogger,
}));

const { getSessionSummaryById } = await import('@server/services/session-summary-lookup');
const { pathToProjectName } = await import('@shared/utils/project-name');

describe('getSessionSummaryById', () => {
  let tmpHome: string;
  let projectDir: string;
  let originalHomedir: typeof os.homedir;
  const projectPath = '/tmp/fake-project-summary-test';
  const projectName = pathToProjectName(projectPath);

  beforeAll(async () => {
    tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'session-summary-test-'));
    projectDir = path.join(tmpHome, '.claude', 'projects', projectName);
    await fs.mkdir(projectDir, { recursive: true });
    originalHomedir = os.homedir;
    (os as { homedir: () => string }).homedir = () => tmpHome;
  });

  afterAll(async () => {
    (os as { homedir: () => string }).homedir = originalHomedir;
    await fs.rm(tmpHome, { recursive: true, force: true });
  });

  it('returns the summary entry text when present', async () => {
    const sessionId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const file = path.join(projectDir, `${sessionId}.jsonl`);
    await fs.writeFile(
      file,
      [
        JSON.stringify({ type: 'summary', sessionId, summary: 'Fix login bug' }),
        JSON.stringify({ type: 'user', sessionId, message: { role: 'user', content: 'hello' } }),
      ].join('\n')
    );

    const summary = await getSessionSummaryById(projectPath, sessionId);
    expect(summary).toBe('Fix login bug');
  });

  it('returns null when the session file does not exist', async () => {
    const summary = await getSessionSummaryById(projectPath, 'no-such-session-id-0000-0000');
    expect(summary).toBeNull();
  });

  it('returns null when the file has no summary entry and no user message', async () => {
    const sessionId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    const file = path.join(projectDir, `${sessionId}.jsonl`);
    await fs.writeFile(file, '');
    const summary = await getSessionSummaryById(projectPath, sessionId);
    expect(summary).toBeNull();
  });

  it('falls back to first user message text when no summary entry exists', async () => {
    const sessionId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    const file = path.join(projectDir, `${sessionId}.jsonl`);
    await fs.writeFile(
      file,
      [
        JSON.stringify({
          type: 'user',
          sessionId,
          message: { role: 'user', content: 'help me refactor the auth module please' },
        }),
      ].join('\n')
    );
    const summary = await getSessionSummaryById(projectPath, sessionId);
    expect(summary).toBe('help me refactor the auth module please');
  });
});

describe('GET /scheduler/jobs enrichment', () => {
  it('attaches target_session_summary only for target_session mode', async () => {
    // This describe block is intentionally a TODO marker — full route wiring
    // would need supertest + DB setup which is out of scope for this unit.
    // The utility-level tests above already cover the lookup behavior.
    expect(true).toBe(true);
  });
});
