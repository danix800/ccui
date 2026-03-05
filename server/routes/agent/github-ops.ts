import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';

import { Octokit } from '@octokit/rest';

import { normalizeGitHubUrl, parseGitHubUrl } from './shared.js';

import type { UnknownRecord } from '../../utils/unknown-record.js';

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

function getErrorStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  const status = error.status;
  return typeof status === 'number' ? status : undefined;
}

// Types for GitHub workflow
interface GitHubWorkflowOptions {
  githubUrl?: string;
  projectPath: string;
  githubToken?: string | null;
  branchName: string;
  message: string;
  createBranch: boolean;
  createPR: boolean;
  writer?: {
    send: (data: unknown) => void;
  } | null;
}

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

interface GitHubWorkflowResult {
  branchInfo?: BranchInfo | null;
  prInfo?: PullRequestInfo | null;
}

/**
 * Get the remote URL of a git repository
 * @param repoPath - Path to the git repository
 * @returns Remote URL of the repository
 */
export async function getGitRemoteUrl(repoPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const gitProcess = spawn('git', ['config', '--get', 'remote.origin.url'], {
      cwd: repoPath,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    gitProcess.stdout.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    gitProcess.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    gitProcess.on('close', (code: number | null) => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error(`Failed to get git remote: ${stderr}`));
      }
    });

    gitProcess.on('error', (error: Error) => {
      reject(new Error(`Failed to execute git: ${error.message}`));
    });
  });
}

/**
 * Get recent commit messages from a repository
 * @param projectPath - Path to the git repository
 * @param limit - Number of commits to retrieve (default: 5)
 * @returns Array of commit messages
 */
export async function getCommitMessages(projectPath: string, limit: number = 5): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const gitProcess = spawn('git', ['log', `-${limit}`, '--pretty=format:%s'], {
      cwd: projectPath,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    gitProcess.stdout.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    gitProcess.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    gitProcess.on('close', (code: number | null) => {
      if (code === 0) {
        const messages = stdout
          .trim()
          .split('\n')
          .filter((msg) => msg.length > 0);
        resolve(messages);
      } else {
        reject(new Error(`Failed to get commit messages: ${stderr}`));
      }
    });

    gitProcess.on('error', (error: Error) => {
      reject(new Error(`Failed to execute git: ${error.message}`));
    });
  });
}

/**
 * Create a new branch on GitHub using the API
 * @param octokit - Octokit instance
 * @param owner - Repository owner
 * @param repo - Repository name
 * @param branchName - Name of the new branch
 * @param baseBranch - Base branch to branch from (default: 'main')
 */
export async function createGitHubBranch(
  octokit: Octokit,
  owner: string,
  repo: string,
  branchName: string,
  baseBranch: string = 'main'
): Promise<void> {
  try {
    // Get the SHA of the base branch
    const { data: ref } = await octokit.git.getRef({
      owner,
      repo,
      ref: `heads/${baseBranch}`,
    });

    const baseSha = ref.object.sha;

    // Create the new branch
    await octokit.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${branchName}`,
      sha: baseSha,
    });

    console.log(`✅ Created branch '${branchName}' on GitHub`);
  } catch (error: unknown) {
    const errorMessage = getErrorMessage(error);
    if (getErrorStatus(error) === 422 && errorMessage.includes('Reference already exists')) {
      console.log(`ℹ️ Branch '${branchName}' already exists on GitHub`);
    } else {
      throw error;
    }
  }
}

/**
 * Create a pull request on GitHub
 * @param octokit - Octokit instance
 * @param owner - Repository owner
 * @param repo - Repository name
 * @param branchName - Head branch name
 * @param title - PR title
 * @param body - PR body/description
 * @param baseBranch - Base branch (default: 'main')
 * @returns PR number and URL
 */
export async function createGitHubPR(
  octokit: Octokit,
  owner: string,
  repo: string,
  branchName: string,
  title: string,
  body: string,
  baseBranch: string = 'main'
): Promise<{ number: number; url: string }> {
  const { data: pr } = await octokit.pulls.create({
    owner,
    repo,
    title,
    head: branchName,
    base: baseBranch,
    body,
  });

  console.log(`✅ Created pull request #${pr.number}: ${pr.html_url}`);

  return {
    number: pr.number,
    url: pr.html_url,
  };
}

/**
 * Clone a GitHub repository to a directory
 * @param githubUrl - GitHub repository URL
 * @param githubToken - Optional GitHub token for private repos
 * @param projectPath - Path for cloning the repository
 * @returns Path to the cloned repository
 */
export async function cloneGitHubRepo(
  githubUrl: string,
  githubToken: string | null = null,
  projectPath: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    (async () => {
      try {
        // Validate GitHub URL
        if (!githubUrl || !githubUrl.includes('github.com')) {
          throw new Error('Invalid GitHub URL');
        }

        const cloneDir = path.resolve(projectPath);

        // Check if directory already exists
        try {
          await fs.access(cloneDir);
          // Directory exists - check if it's a git repo with the same URL
          try {
            const existingUrl = await getGitRemoteUrl(cloneDir);
            const normalizedExisting = normalizeGitHubUrl(existingUrl);
            const normalizedRequested = normalizeGitHubUrl(githubUrl);

            if (normalizedExisting === normalizedRequested) {
              console.log('✅ Repository already exists at path with correct URL');
              return resolve(cloneDir);
            } else {
              throw new Error(
                `Directory ${cloneDir} already exists with a different repository (${existingUrl}). Expected: ${githubUrl}`
              );
            }
          } catch (_gitError) {
            throw new Error(
              `Directory ${cloneDir} already exists but is not a valid git repository or git command failed`
            );
          }
        } catch (_accessError) {
          // Directory doesn't exist - proceed with clone
        }

        // Ensure parent directory exists
        await fs.mkdir(path.dirname(cloneDir), { recursive: true });

        // Prepare the git clone URL with authentication if token is provided
        let cloneUrl = githubUrl;
        if (githubToken) {
          // Convert HTTPS URL to authenticated URL
          // Example: https://github.com/user/repo -> https://token@github.com/user/repo
          cloneUrl = githubUrl.replace('https://github.com', `https://${githubToken}@github.com`);
        }

        console.log('🔄 Cloning repository:', githubUrl);
        console.log('📁 Destination:', cloneDir);

        // Execute git clone
        const gitProcess = spawn('git', ['clone', '--depth', '1', cloneUrl, cloneDir], {
          stdio: ['pipe', 'pipe', 'pipe'],
        });

        let stderr = '';

        gitProcess.stdout.on('data', (_data: Buffer) => {
          // stdout not used, only stderr for errors
        });

        gitProcess.stderr.on('data', (data: Buffer) => {
          stderr += data.toString();
          console.log('Git stderr:', data.toString());
        });

        gitProcess.on('close', (code: number | null) => {
          if (code === 0) {
            console.log('✅ Repository cloned successfully');
            resolve(cloneDir);
          } else {
            console.error('❌ Git clone failed:', stderr);
            reject(new Error(`Git clone failed: ${stderr}`));
          }
        });

        gitProcess.on('error', (error: Error) => {
          reject(new Error(`Failed to execute git: ${error.message}`));
        });
      } catch (error) {
        reject(error);
      }
    })();
  });
}

/**
 * Create and checkout a new Git branch locally
 * @param projectPath - Path to the git repository
 * @param branchName - Name of the branch to create
 */
export async function createLocalBranch(projectPath: string, branchName: string): Promise<void> {
  console.log('🔄 Creating local branch...');
  const checkoutProcess = spawn('git', ['checkout', '-b', branchName], {
    cwd: projectPath,
    stdio: 'pipe',
  });

  await new Promise<void>((resolve, reject) => {
    let stderr = '';
    checkoutProcess.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    checkoutProcess.on('close', (code: number | null) => {
      if (code === 0) {
        console.log(`✅ Created and checked out local branch '${branchName}'`);
        resolve();
      } else {
        // Branch might already exist locally, try to checkout
        if (stderr.includes('already exists')) {
          console.log(`ℹ️ Branch '${branchName}' already exists locally, checking out...`);
          const checkoutExisting = spawn('git', ['checkout', branchName], {
            cwd: projectPath,
            stdio: 'pipe',
          });
          checkoutExisting.on('close', (checkoutCode: number | null) => {
            if (checkoutCode === 0) {
              console.log(`✅ Checked out existing branch '${branchName}'`);
              resolve();
            } else {
              reject(new Error(`Failed to checkout existing branch: ${stderr}`));
            }
          });
        } else {
          reject(new Error(`Failed to create branch: ${stderr}`));
        }
      }
    });
  });
}

/**
 * Push a branch to the remote repository
 * @param projectPath - Path to the git repository
 * @param branchName - Name of the branch to push
 */
export async function pushBranch(projectPath: string, branchName: string): Promise<void> {
  console.log('🔄 Pushing branch to remote...');
  const pushProcess = spawn('git', ['push', '-u', 'origin', branchName], {
    cwd: projectPath,
    stdio: 'pipe',
  });

  await new Promise<void>((resolve, reject) => {
    let stderr = '';

    pushProcess.stdout.on('data', (_data: Buffer) => {
      // stdout not used, only stderr for errors
    });

    pushProcess.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    pushProcess.on('close', (code: number | null) => {
      if (code === 0) {
        console.log(`✅ Pushed branch '${branchName}' to remote`);
        resolve();
      } else {
        // Check if branch exists on remote but has different commits
        if (stderr.includes('already exists') || stderr.includes('up-to-date')) {
          console.log(`ℹ️ Branch '${branchName}' already exists on remote, using existing branch`);
          resolve();
        } else {
          reject(new Error(`Failed to push branch: ${stderr}`));
        }
      }
    });
  });
}

/**
 * Handle complete GitHub branch/PR creation workflow
 * @param options - Configuration options
 * @returns Branch and PR info
 */
export async function handleGitHubWorkflow(
  options: GitHubWorkflowOptions
): Promise<GitHubWorkflowResult> {
  const {
    githubUrl,
    projectPath,
    githubToken,
    branchName,
    message,
    createBranch,
    createPR,
    writer,
  } = options;

  let branchInfo: BranchInfo | null = null;
  let prInfo: PullRequestInfo | null = null;

  try {
    console.log('🔄 Starting GitHub branch/PR creation workflow...');

    if (!githubToken) {
      throw new Error(
        'GitHub token required for branch/PR creation. Please configure a GitHub token in settings.'
      );
    }

    // Initialize Octokit
    const octokit = new Octokit({ auth: githubToken });

    // Get GitHub URL - either from parameter or from git remote
    let repoUrl = githubUrl;
    if (!repoUrl) {
      console.log('🔍 Getting GitHub URL from git remote...');
      try {
        repoUrl = await getGitRemoteUrl(projectPath);
        if (!repoUrl.includes('github.com')) {
          throw new Error('Project does not have a GitHub remote configured');
        }
        console.log(`✅ Found GitHub remote: ${repoUrl}`);
      } catch (error: unknown) {
        throw new Error(`Failed to get GitHub remote URL: ${getErrorMessage(error)}`);
      }
    }

    // Parse GitHub URL to get owner and repo
    const { owner, repo } = parseGitHubUrl(repoUrl);
    console.log(`📦 Repository: ${owner}/${repo}`);

    console.log(`🌿 Using branch name: ${branchName}`);

    if (createBranch) {
      // Create and checkout the new branch locally
      await createLocalBranch(projectPath, branchName);

      // Push the branch to remote
      await pushBranch(projectPath, branchName);

      branchInfo = {
        name: branchName,
        url: `https://github.com/${owner}/${repo}/tree/${branchName}`,
      };
    }

    if (createPR) {
      // Get commit messages to generate PR description
      console.log('🔄 Generating PR title and description...');
      const commitMessages = await getCommitMessages(projectPath, 5);

      // Use the first commit message as the PR title, or fallback to the agent message
      const prTitle = commitMessages.length > 0 ? commitMessages[0] : message;

      // Generate PR body from commit messages
      let prBody = '## Changes\n\n';
      if (commitMessages.length > 0) {
        prBody += commitMessages.map((msg) => `- ${msg}`).join('\n');
      } else {
        prBody += `Agent task: ${message}`;
      }
      prBody += '\n\n---\n*This pull request was automatically created by Claude Code UI Agent.*';

      console.log(`📝 PR Title: ${prTitle}`);

      // Create the pull request
      console.log('🔄 Creating pull request...');
      prInfo = await createGitHubPR(octokit, owner, repo, branchName, prTitle, prBody, 'main');
    }

    // Send branch/PR info in response if streaming
    if (writer && writer.send) {
      if (branchInfo) {
        writer.send({
          type: 'github-branch',
          branch: branchInfo,
        });
      }
      if (prInfo) {
        writer.send({
          type: 'github-pr',
          pullRequest: prInfo,
        });
      }
    }

    return { branchInfo, prInfo };
  } catch (error: unknown) {
    console.error('❌ GitHub branch/PR creation error:', error);
    const errorMessage = getErrorMessage(error);

    // Send error but don't fail the entire request
    if (writer && writer.send) {
      writer.send({
        type: 'github-error',
        error: errorMessage,
      });
    }

    // Return error info for non-streaming response
    return {
      branchInfo: { name: branchName, url: '', error: errorMessage },
      prInfo: { number: 0, url: '', error: errorMessage },
    };
  }
}
