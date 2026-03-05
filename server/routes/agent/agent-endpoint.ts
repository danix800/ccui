import crypto from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { CODEX_MODELS } from '../../../shared/modelConstants.js';
import { queryClaudeSDK } from '../../claude-sdk.js';
import { spawnCursor } from '../../cursor-cli.js';
import { githubTokensDb } from '../../database/db.js';
import { queryCodex } from '../../openai-codex.js';
import { addProjectManually } from '../../projects.js';

import { cloneGitHubRepo, handleGitHubWorkflow } from './github-ops.js';
import { validateBranchName, autogenerateBranchName, cleanupProject } from './shared.js';
import { SSEStreamWriter, ResponseCollector } from './stream-handlers.js';

import type { MessageWriter } from '../../claude-sdk.js';
import type { UnknownRecord } from '../../utils/unknown-record.js';
import type { Request, Response } from 'express';

// Types for request body
interface AgentRequestBody {
  githubUrl?: string;
  projectPath?: string;
  message: string;
  provider?: 'claude' | 'cursor' | 'codex';
  model?: string;
  githubToken?: string;
  branchName?: string;
  stream?: boolean | string;
  cleanup?: boolean | string;
  createBranch?: boolean | string;
  createPR?: boolean | string;
}

// Types for Express request with user
interface AuthenticatedRequest extends Request {
  user: {
    id: number;
    username: string;
  };
  body: AgentRequestBody;
}

// Types for response data
interface BranchInfo {
  name: string;
  url: string;
  error?: string;
}

interface PullRequestInfo {
  number: number;
  url: string;
  error?: string;
}

interface AgentResponse {
  success: boolean;
  sessionId?: string;
  messages?: unknown[];
  tokens?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
    totalTokens: number;
  };
  projectPath?: string;
  branch?: BranchInfo;
  pullRequest?: PullRequestInfo;
  error?: string;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

type AgentWriter = MessageWriter & {
  isSSEStreamWriter?: boolean;
  end?: () => void;
};

function isSSEWriter(
  writer: SSEStreamWriter | ResponseCollector | null
): writer is SSEStreamWriter {
  return isRecord(writer) && writer.isSSEStreamWriter === true;
}

function createCollectorWriter(collector: ResponseCollector): AgentWriter {
  type CollectorMessage = Parameters<ResponseCollector['send']>[0];

  return {
    send: (data: unknown): void => {
      if (typeof data === 'string') {
        collector.send(data);
        return;
      }

      if (isRecord(data)) {
        collector.send(data as CollectorMessage);
        return;
      }

      collector.send(String(data));
    },
    setSessionId: (sessionId: string): void => collector.setSessionId(sessionId),
    getSessionId: (): string | null => collector.getSessionId(),
  };
}

/**
 * Main agent endpoint handler - POST /api/agent
 *
 * Trigger an AI agent (Claude, Cursor, or Codex) to work on a project.
 * Supports automatic GitHub branch and pull request creation after successful completion.
 */
export async function handleAgentRequest(
  req: AuthenticatedRequest,
  res: Response<AgentResponse>
): Promise<void> {
  const {
    githubUrl,
    projectPath,
    message,
    provider = 'claude',
    model,
    githubToken,
    branchName,
  } = req.body;

  // Parse stream and cleanup as booleans (handle string "true"/"false" from curl)
  const stream =
    req.body.stream === undefined ? true : req.body.stream === true || req.body.stream === 'true';
  const cleanup =
    req.body.cleanup === undefined
      ? true
      : req.body.cleanup === true || req.body.cleanup === 'true';

  // If branchName is provided, automatically enable createBranch
  const createBranch = branchName
    ? true
    : req.body.createBranch === true || req.body.createBranch === 'true';
  const createPR = req.body.createPR === true || req.body.createPR === 'true';

  // Validate inputs
  if (!githubUrl && !projectPath) {
    res.status(400).json({ success: false, error: 'Either githubUrl or projectPath is required' });
    return;
  }

  if (!message || !message.trim()) {
    res.status(400).json({ success: false, error: 'message is required' });
    return;
  }

  if (!['claude', 'cursor', 'codex'].includes(provider)) {
    res
      .status(400)
      .json({ success: false, error: 'provider must be "claude", "cursor", or "codex"' });
    return;
  }

  // Validate GitHub branch/PR creation requirements
  // Allow branch/PR creation with projectPath as long as it has a GitHub remote
  if ((createBranch || createPR) && !githubUrl && !projectPath) {
    res.status(400).json({
      success: false,
      error:
        'createBranch and createPR require either githubUrl or projectPath with a GitHub remote',
    });
    return;
  }

  let finalProjectPath: string | null = null;
  let writer: SSEStreamWriter | ResponseCollector | null = null;

  try {
    // Determine the final project path
    if (githubUrl) {
      // Clone repository (to projectPath if provided, otherwise generate path)
      const tokenToUse = githubToken || githubTokensDb.getActiveGithubToken(req.user.id);

      let targetPath: string;
      if (projectPath) {
        targetPath = projectPath;
      } else {
        // Generate a unique path for cloning
        const repoHash = crypto
          .createHash('md5')
          .update(githubUrl + Date.now())
          .digest('hex');
        targetPath = path.join(os.homedir(), '.claude', 'external-projects', repoHash);
      }

      finalProjectPath = await cloneGitHubRepo(githubUrl.trim(), tokenToUse, targetPath);
    } else {
      // Use existing project path
      finalProjectPath = path.resolve(projectPath!);

      // Verify the path exists
      try {
        await fs.access(finalProjectPath);
      } catch (_error) {
        throw new Error(`Project path does not exist: ${finalProjectPath}`);
      }
    }

    // Register the project (or use existing registration)
    let project: { path: string };
    try {
      project = await addProjectManually(finalProjectPath);
      console.log('📦 Project registered:', project);
    } catch (error: unknown) {
      // If project already exists, that's fine - continue with the existing registration
      const errorMessage = getErrorMessage(error);
      if (errorMessage.includes('Project already configured')) {
        console.log('📦 Using existing project registration for:', finalProjectPath);
        project = { path: finalProjectPath };
      } else {
        throw error;
      }
    }

    // Set up writer based on streaming mode
    if (stream) {
      // Set up SSE headers for streaming
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering

      writer = new SSEStreamWriter(res);

      // Send initial status
      writer.send({
        type: 'status',
        message: githubUrl ? 'Repository cloned and session started' : 'Session started',
        projectPath: finalProjectPath,
      });
    } else {
      // Non-streaming mode: collect messages
      writer = new ResponseCollector();

      // Collect initial status message
      writer.send({
        type: 'status',
        message: githubUrl ? 'Repository cloned and session started' : 'Session started',
        projectPath: finalProjectPath,
      });
    }

    const providerWriter: AgentWriter = stream
      ? (writer as SSEStreamWriter)
      : createCollectorWriter(writer as ResponseCollector);

    // Start the appropriate session
    if (provider === 'claude') {
      console.log('🤖 Starting Claude SDK session');

      await queryClaudeSDK(
        message.trim(),
        {
          cwd: finalProjectPath,
          sessionId: undefined, // New session
          model: model,
          permissionMode: 'bypassPermissions', // Bypass all permissions for API calls
        },
        providerWriter
      );
    } else if (provider === 'cursor') {
      console.log('🖱️ Starting Cursor CLI session');

      await spawnCursor(
        message.trim(),
        {
          projectPath: finalProjectPath,
          cwd: finalProjectPath,
          sessionId: undefined, // New session
          model: model || undefined,
          skipPermissions: true, // Bypass permissions for Cursor
        },
        providerWriter
      );
    } else if (provider === 'codex') {
      console.log('🤖 Starting Codex SDK session');

      await queryCodex(
        message.trim(),
        {
          projectPath: finalProjectPath,
          cwd: finalProjectPath,
          sessionId: undefined,
          model: model || CODEX_MODELS.DEFAULT,
          permissionMode: 'bypassPermissions',
        },
        providerWriter
      );
    }

    // Handle GitHub branch and PR creation after successful agent completion
    let branchInfo: BranchInfo | null = null;
    let prInfo: PullRequestInfo | null = null;

    if (createBranch || createPR) {
      // Get GitHub token
      const tokenToUse = githubToken || githubTokensDb.getActiveGithubToken(req.user.id);

      // Use provided branch name or auto-generate from message
      const finalBranchName = branchName || autogenerateBranchName(message);
      if (branchName) {
        console.log(`🌿 Using provided branch name: ${finalBranchName}`);

        // Validate custom branch name
        const validation = validateBranchName(finalBranchName);
        if (!validation.valid) {
          throw new Error(`Invalid branch name: ${validation.error}`);
        }
      } else {
        console.log(`🌿 Auto-generated branch name: ${finalBranchName}`);
      }

      const result = await handleGitHubWorkflow({
        githubUrl,
        projectPath: finalProjectPath,
        githubToken: tokenToUse,
        branchName: finalBranchName,
        message,
        createBranch,
        createPR,
        writer: isSSEWriter(writer) ? writer : null,
      });

      branchInfo = result.branchInfo ?? null;
      prInfo = result.prInfo ?? null;
    }

    // Handle response based on streaming mode
    if (stream) {
      // Streaming mode: end the SSE stream
      writer!.end();
    } else {
      // Non-streaming mode: send filtered messages and token summary as JSON
      const collector = writer as ResponseCollector;
      const assistantMessages = collector.getAssistantMessages();
      const tokenSummary = collector.getTotalTokens();

      const response: AgentResponse = {
        success: true,
        sessionId: collector.getSessionId() || undefined,
        messages: assistantMessages,
        tokens: tokenSummary,
        projectPath: finalProjectPath,
      };

      // Add branch/PR info if created
      if (branchInfo) {
        response.branch = branchInfo;
      }
      if (prInfo) {
        response.pullRequest = prInfo;
      }

      res.json(response);
    }

    // Clean up if requested
    if (cleanup && githubUrl) {
      // Only cleanup if we cloned a repo (not for existing project paths)
      const sessionIdForCleanup = writer!.getSessionId();
      setTimeout(() => {
        cleanupProject(finalProjectPath!, sessionIdForCleanup);
      }, 5000);
    }
  } catch (error: unknown) {
    console.error('❌ External session error:', error);
    const errorMessage = getErrorMessage(error);

    // Clean up on error
    if (finalProjectPath && cleanup && githubUrl) {
      const sessionIdForCleanup = writer ? writer.getSessionId() : null;
      cleanupProject(finalProjectPath, sessionIdForCleanup);
    }

    if (stream) {
      // For streaming, send error event and stop
      if (!writer) {
        // Set up SSE headers if not already done
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        writer = new SSEStreamWriter(res);
      }

      if (!res.writableEnded) {
        writer.send({
          type: 'error',
          error: errorMessage,
          message: `Failed: ${errorMessage}`,
        });
        writer.end();
      }
    } else if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: errorMessage,
      });
    }
  }
}
