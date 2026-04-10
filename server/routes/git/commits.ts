import { promises as fs } from 'fs';
import path from 'path';

import express from 'express';

import { queryClaudeSDK } from '@server/claude-sdk';
import { spawnCursor } from '@server/cursor-cli';
import {
  getActualProjectPath,
  validateGitRepository,
  execAsync,
  GIT_READONLY_ENV,
} from '@server/routes/git/shared';
import { createLogger } from '@server/utils/logger';
import { isRecord } from '@shared/utils/record';

import type { Request, Response } from 'express';

const router = express.Router();

const log = createLogger(import.meta.url);

function safeJsonParse(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}

function getMessageType(payload: unknown): string | undefined {
  if (!isRecord(payload)) return undefined;
  return typeof payload.type === 'string' ? payload.type : undefined;
}

function appendClaudeResponseText(payload: unknown, append: (text: string) => void): void {
  if (!isRecord(payload)) return;
  if (payload.type !== 'claude-response') return;
  if (!isRecord(payload.data)) return;

  const message = isRecord(payload.data.message) ? payload.data.message : payload.data;
  if (!isRecord(message)) return;
  if (!Array.isArray(message.content)) return;

  for (const item of message.content) {
    if (!isRecord(item)) continue;
    if (item.type !== 'text') continue;
    if (typeof item.text !== 'string') continue;
    append(item.text);
  }
}

function appendCursorOutputText(payload: unknown, append: (text: string) => void): void {
  if (!isRecord(payload)) return;
  if (payload.type !== 'cursor-output') return;
  if (typeof payload.output !== 'string') return;
  append(payload.output);
}

function appendDirectText(payload: unknown, append: (text: string) => void): void {
  if (!isRecord(payload)) return;
  if (payload.type !== 'text') return;
  if (typeof payload.text !== 'string') return;
  append(payload.text);
}

// Create initial commit
router.post('/initial-commit', async (req: Request, res: Response) => {
  const { project } = req.body as { project?: string };

  if (!project) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Validate git repository
    await validateGitRepository(projectPath);

    // Check if there are already commits
    try {
      await execAsync('git rev-parse HEAD', { cwd: projectPath, env: GIT_READONLY_ENV });
      return res
        .status(400)
        .json({ error: 'Repository already has commits. Use regular commit instead.' });
    } catch (_error) {
      // No HEAD - this is good, we can create initial commit
    }

    // Add all files
    await execAsync('git add .', { cwd: projectPath });

    // Create initial commit
    const { stdout } = await execAsync('git commit -m "Initial commit"', { cwd: projectPath });

    res.json({ success: true, output: stdout, message: 'Initial commit created successfully' });
  } catch (error) {
    log.error('Git initial commit error:', { err: error });

    // Handle the case where there's nothing to commit
    if (error instanceof Error && error.message.includes('nothing to commit')) {
      return res.status(400).json({
        error: 'Nothing to commit',
        details: 'No files found in the repository. Add some files first.',
      });
    }

    res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

// Commit changes
router.post('/commit', async (req: Request, res: Response) => {
  const { project, message, files } = req.body as {
    project?: string;
    message?: string;
    files?: string[];
  };

  if (!project || !message || !files || files.length === 0) {
    return res.status(400).json({ error: 'Project name, commit message, and files are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Validate git repository
    await validateGitRepository(projectPath);

    // Stage selected files
    for (const file of files) {
      await execAsync(`git add "${file}"`, { cwd: projectPath });
    }

    // Commit with message
    const { stdout } = await execAsync(`git commit -m "${message.replace(/"/g, '\\"')}"`, {
      cwd: projectPath,
    });

    res.json({ success: true, output: stdout });
  } catch (error) {
    log.error('Git commit error:', { err: error });
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

interface RefInfo {
  type: 'head' | 'branch' | 'remote' | 'tag';
  name: string;
}

function parseRefs(refString: string): RefInfo[] {
  if (!refString.trim()) return [];

  const refs: RefInfo[] = [];

  for (const part of refString.split(',')) {
    const token = part.trim();
    if (!token) continue;

    if (token.startsWith('HEAD -> ')) {
      refs.push({ type: 'head', name: 'HEAD' });
      refs.push({ type: 'branch', name: token.slice('HEAD -> '.length) });
    } else if (token === 'HEAD') {
      refs.push({ type: 'head', name: 'HEAD' });
    } else if (token.startsWith('tag: ')) {
      refs.push({ type: 'tag', name: token.slice('tag: '.length) });
    } else if (token.includes('/')) {
      refs.push({ type: 'remote', name: token });
    } else {
      refs.push({ type: 'branch', name: token });
    }
  }

  return refs;
}

// Get recent commits
router.get('/commits', async (req: Request, res: Response) => {
  const { project, limit = 10 } = req.query as {
    project?: string;
    limit?: string | number;
  };

  if (!project) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Get commit log with stats
    const { stdout } = await execAsync(
      `git log --pretty=format:'%H|%an|%ae|%ad|%D|%s' --date=relative -n ${limit}`,
      { cwd: projectPath, env: GIT_READONLY_ENV }
    );

    const commits = stdout
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        const [hash, author, email, date, refNames, ...messageParts] = line.split('|');
        return {
          hash,
          author,
          email,
          date,
          refs: parseRefs(refNames ?? ''),
          message: messageParts.join('|'),
          stats: '', // Will be populated below
        };
      });

    // Get stats for each commit
    for (const commit of commits) {
      try {
        const { stdout: stats } = await execAsync(`git show --stat --format='' ${commit.hash}`, {
          cwd: projectPath,
          env: GIT_READONLY_ENV,
        });
        commit.stats = stats.trim().split('\n').pop() || ''; // Get the summary line
      } catch (_error) {
        commit.stats = '';
      }
    }

    res.json({ commits });
  } catch (error) {
    log.error('Git commits error:', { err: error });
    res.json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

// Get diff for a specific commit
router.get('/commit-diff', async (req: Request, res: Response) => {
  const { project, commit } = req.query as {
    project?: string;
    commit?: string;
  };

  if (!project || !commit) {
    return res.status(400).json({ error: 'Project name and commit hash are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Get diff for the commit
    const { stdout } = await execAsync(`git show ${commit}`, {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });

    res.json({ diff: stdout });
  } catch (error) {
    log.error('Git commit diff error:', { err: error });
    res.json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

// Generate commit message based on staged changes using AI
router.post('/generate-commit-message', async (req: Request, res: Response) => {
  const {
    project,
    files,
    provider = 'claude',
  } = req.body as {
    project?: string;
    files?: string[];
    provider?: string;
  };

  if (!project || !files || files.length === 0) {
    return res.status(400).json({ error: 'Project name and files are required' });
  }

  // Validate provider
  if (!['claude', 'cursor'].includes(provider)) {
    return res.status(400).json({ error: 'provider must be "claude" or "cursor"' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Get diff for selected files
    let diffContext = '';
    for (const file of files) {
      try {
        const { stdout } = await execAsync(`git diff HEAD -- "${file}"`, {
          cwd: projectPath,
          env: GIT_READONLY_ENV,
        });
        if (stdout) {
          diffContext += `\n--- ${file} ---\n${stdout}`;
        }
      } catch (error) {
        log.error(`Error getting diff for ${file}:`, { err: error });
      }
    }

    // If no diff found, might be untracked files
    if (!diffContext.trim()) {
      // Try to get content of untracked files
      for (const file of files) {
        try {
          const filePath = path.join(projectPath, file);
          const stats = await fs.stat(filePath);

          if (!stats.isDirectory()) {
            const content = await fs.readFile(filePath, 'utf-8');
            diffContext += `\n--- ${file} (new file) ---\n${content.substring(0, 1000)}\n`;
          } else {
            diffContext += `\n--- ${file} (new directory) ---\n`;
          }
        } catch (error) {
          log.error(`Error reading file ${file}:`, { err: error });
        }
      }
    }

    // Generate commit message using AI
    const message = await generateCommitMessageWithAI(files, diffContext, provider, projectPath);

    res.json({ message });
  } catch (error) {
    log.error('Generate commit message error:', { err: error });
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

interface Writer {
  send: (data: unknown) => void;
  setSessionId?: (sessionId: string) => void;
}

/**
 * Generates a commit message using AI (Claude SDK or Cursor CLI)
 */
async function generateCommitMessageWithAI(
  files: string[],
  diffContext: string,
  provider: string,
  projectPath: string
): Promise<string> {
  // Create the prompt
  const prompt = `Generate a conventional commit message for these changes.

REQUIREMENTS:
- Format: type(scope): subject
- Include body explaining what changed and why
- Types: feat, fix, docs, style, refactor, perf, test, build, ci, chore
- Subject under 50 chars, body wrapped at 72 chars
- Focus on user-facing changes, not implementation details
- Consider what's being added AND removed
- Return ONLY the commit message (no markdown, explanations, or code blocks)

FILES CHANGED:
${files.map((f) => `- ${f}`).join('\n')}

DIFFS:
${diffContext.substring(0, 4000)}

Generate the commit message:`;

  try {
    // Create a simple writer that collects the response
    let responseText = '';
    const writer: Writer = {
      send: (data: unknown) => {
        try {
          const parsed = typeof data === 'string' ? safeJsonParse(data) : data;
          const type = getMessageType(parsed);
          log.debug('Writer received message type', { type });

          // Handle different message formats from Claude SDK and Cursor CLI
          // Claude SDK sends: {type: 'claude-response', data: {message: {content: [...]}}}
          appendClaudeResponseText(parsed, (text) => {
            log.debug('Extracted text chunk', { preview: text.substring(0, 100) });
            responseText += text;
          });
          appendCursorOutputText(parsed, (text) => {
            log.debug('Cursor output', { preview: text.substring(0, 100) });
            responseText += text;
          });
          appendDirectText(parsed, (text) => {
            log.debug('Direct text', { preview: text.substring(0, 100) });
            responseText += text;
          });
        } catch (e) {
          // Ignore parse errors
          log.error('Error parsing writer data:', { err: e });
        }
      },
      setSessionId: () => {}, // No-op for this use case
    };

    log.info('Calling AI agent', { provider });
    log.debug('Prompt prepared', { promptLength: prompt.length });

    // Call the appropriate agent
    if (provider === 'claude') {
      await queryClaudeSDK(
        prompt,
        {
          cwd: projectPath,
          permissionMode: 'bypassPermissions',
          model: 'sonnet',
        },
        writer
      );
    } else if (provider === 'cursor') {
      await spawnCursor(
        prompt,
        {
          cwd: projectPath,
          skipPermissions: true,
        },
        writer
      );
    }

    log.debug('Total response text collected', { length: responseText.length });
    log.debug('Response preview', { preview: responseText.substring(0, 200) });

    // Clean up the response
    const cleanedMessage = cleanCommitMessage(responseText);
    log.debug('Cleaned message', { preview: cleanedMessage.substring(0, 200) });

    return cleanedMessage || 'chore: update files';
  } catch (error) {
    log.error('Error generating commit message with AI:', { err: error });
    // Fallback to simple message
    return `chore: update ${files.length} file${files.length !== 1 ? 's' : ''}`;
  }
}

/**
 * Cleans the AI-generated commit message by removing markdown, code blocks, and extra formatting
 */
function cleanCommitMessage(text: string): string {
  if (!text || !text.trim()) {
    return '';
  }

  let cleaned = text.trim();

  // Remove markdown code blocks
  cleaned = cleaned.replace(/```[a-z]*\n/g, '');
  cleaned = cleaned.replace(/```/g, '');

  // Remove markdown headers
  cleaned = cleaned.replace(/^#+\s*/gm, '');

  // Remove leading/trailing quotes
  cleaned = cleaned.replace(/^["']|["']$/g, '');

  // If there are multiple lines, take everything (subject + body)
  // Just clean up extra blank lines
  cleaned = cleaned.replace(/\n{3,}/g, '\n\n');

  // Remove any explanatory text before the actual commit message
  // Look for conventional commit pattern and start from there
  const conventionalCommitMatch = cleaned.match(
    /(feat|fix|docs|style|refactor|perf|test|build|ci|chore)(\(.+?\))?:.+/s
  );
  if (conventionalCommitMatch) {
    cleaned = cleaned.substring(cleaned.indexOf(conventionalCommitMatch[0]));
  }

  return cleaned.trim();
}

export default router;
