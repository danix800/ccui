import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import os from 'os';
import { Octokit } from '@octokit/rest';
import { normalizeGitHubUrl, parseGitHubUrl } from './shared.js';

/**
 * Get the remote URL of a git repository
 * @param {string} repoPath - Path to the git repository
 * @returns {Promise<string>} - Remote URL of the repository
 */
export async function getGitRemoteUrl(repoPath) {
  return new Promise((resolve, reject) => {
    const gitProcess = spawn('git', ['config', '--get', 'remote.origin.url'], {
      cwd: repoPath,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';

    gitProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    gitProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    gitProcess.on('close', (code) => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error(`Failed to get git remote: ${stderr}`));
      }
    });

    gitProcess.on('error', (error) => {
      reject(new Error(`Failed to execute git: ${error.message}`));
    });
  });
}

/**
 * Get recent commit messages from a repository
 * @param {string} projectPath - Path to the git repository
 * @param {number} limit - Number of commits to retrieve (default: 5)
 * @returns {Promise<string[]>} - Array of commit messages
 */
export async function getCommitMessages(projectPath, limit = 5) {
  return new Promise((resolve, reject) => {
    const gitProcess = spawn('git', ['log', `-${limit}`, '--pretty=format:%s'], {
      cwd: projectPath,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';

    gitProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    gitProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    gitProcess.on('close', (code) => {
      if (code === 0) {
        const messages = stdout.trim().split('\n').filter(msg => msg.length > 0);
        resolve(messages);
      } else {
        reject(new Error(`Failed to get commit messages: ${stderr}`));
      }
    });

    gitProcess.on('error', (error) => {
      reject(new Error(`Failed to execute git: ${error.message}`));
    });
  });
}

/**
 * Create a new branch on GitHub using the API
 * @param {Octokit} octokit - Octokit instance
 * @param {string} owner - Repository owner
 * @param {string} repo - Repository name
 * @param {string} branchName - Name of the new branch
 * @param {string} baseBranch - Base branch to branch from (default: 'main')
 * @returns {Promise<void>}
 */
export async function createGitHubBranch(octokit, owner, repo, branchName, baseBranch = 'main') {
  try {
    // Get the SHA of the base branch
    const { data: ref } = await octokit.git.getRef({
      owner,
      repo,
      ref: `heads/${baseBranch}`
    });

    const baseSha = ref.object.sha;

    // Create the new branch
    await octokit.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${branchName}`,
      sha: baseSha
    });

    console.log(`✅ Created branch '${branchName}' on GitHub`);
  } catch (error) {
    if (error.status === 422 && error.message.includes('Reference already exists')) {
      console.log(`ℹ️ Branch '${branchName}' already exists on GitHub`);
    } else {
      throw error;
    }
  }
}

/**
 * Create a pull request on GitHub
 * @param {Octokit} octokit - Octokit instance
 * @param {string} owner - Repository owner
 * @param {string} repo - Repository name
 * @param {string} branchName - Head branch name
 * @param {string} title - PR title
 * @param {string} body - PR body/description
 * @param {string} baseBranch - Base branch (default: 'main')
 * @returns {Promise<{number: number, url: string}>} - PR number and URL
 */
export async function createGitHubPR(octokit, owner, repo, branchName, title, body, baseBranch = 'main') {
  const { data: pr } = await octokit.pulls.create({
    owner,
    repo,
    title,
    head: branchName,
    base: baseBranch,
    body
  });

  console.log(`✅ Created pull request #${pr.number}: ${pr.html_url}`);

  return {
    number: pr.number,
    url: pr.html_url
  };
}

/**
 * Clone a GitHub repository to a directory
 * @param {string} githubUrl - GitHub repository URL
 * @param {string} githubToken - Optional GitHub token for private repos
 * @param {string} projectPath - Path for cloning the repository
 * @returns {Promise<string>} - Path to the cloned repository
 */
export async function cloneGitHubRepo(githubUrl, githubToken = null, projectPath) {
  return new Promise(async (resolve, reject) => {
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
            throw new Error(`Directory ${cloneDir} already exists with a different repository (${existingUrl}). Expected: ${githubUrl}`);
          }
        } catch (gitError) {
          throw new Error(`Directory ${cloneDir} already exists but is not a valid git repository or git command failed`);
        }
      } catch (accessError) {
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
        stdio: ['pipe', 'pipe', 'pipe']
      });

      let stdout = '';
      let stderr = '';

      gitProcess.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      gitProcess.stderr.on('data', (data) => {
        stderr += data.toString();
        console.log('Git stderr:', data.toString());
      });

      gitProcess.on('close', (code) => {
        if (code === 0) {
          console.log('✅ Repository cloned successfully');
          resolve(cloneDir);
        } else {
          console.error('❌ Git clone failed:', stderr);
          reject(new Error(`Git clone failed: ${stderr}`));
        }
      });

      gitProcess.on('error', (error) => {
        reject(new Error(`Failed to execute git: ${error.message}`));
      });
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Create and checkout a new Git branch locally
 * @param {string} projectPath - Path to the git repository
 * @param {string} branchName - Name of the branch to create
 * @returns {Promise<void>}
 */
export async function createLocalBranch(projectPath, branchName) {
  console.log('🔄 Creating local branch...');
  const checkoutProcess = spawn('git', ['checkout', '-b', branchName], {
    cwd: projectPath,
    stdio: 'pipe'
  });

  await new Promise((resolve, reject) => {
    let stderr = '';
    checkoutProcess.stderr.on('data', (data) => { stderr += data.toString(); });
    checkoutProcess.on('close', (code) => {
      if (code === 0) {
        console.log(`✅ Created and checked out local branch '${branchName}'`);
        resolve();
      } else {
        // Branch might already exist locally, try to checkout
        if (stderr.includes('already exists')) {
          console.log(`ℹ️ Branch '${branchName}' already exists locally, checking out...`);
          const checkoutExisting = spawn('git', ['checkout', branchName], {
            cwd: projectPath,
            stdio: 'pipe'
          });
          checkoutExisting.on('close', (checkoutCode) => {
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
 * @param {string} projectPath - Path to the git repository
 * @param {string} branchName - Name of the branch to push
 * @returns {Promise<void>}
 */
export async function pushBranch(projectPath, branchName) {
  console.log('🔄 Pushing branch to remote...');
  const pushProcess = spawn('git', ['push', '-u', 'origin', branchName], {
    cwd: projectPath,
    stdio: 'pipe'
  });

  await new Promise((resolve, reject) => {
    let stderr = '';
    let stdout = '';
    pushProcess.stdout.on('data', (data) => { stdout += data.toString(); });
    pushProcess.stderr.on('data', (data) => { stderr += data.toString(); });
    pushProcess.on('close', (code) => {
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
 * @param {Object} options - Configuration options
 * @returns {Promise<{branchInfo?: Object, prInfo?: Object}>}
 */
export async function handleGitHubWorkflow(options) {
  const {
    githubUrl,
    projectPath,
    githubToken,
    branchName,
    message,
    createBranch,
    createPR,
    writer
  } = options;

  let branchInfo = null;
  let prInfo = null;

  try {
    console.log('🔄 Starting GitHub branch/PR creation workflow...');

    if (!githubToken) {
      throw new Error('GitHub token required for branch/PR creation. Please configure a GitHub token in settings.');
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
      } catch (error) {
        throw new Error(`Failed to get GitHub remote URL: ${error.message}`);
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
        url: `https://github.com/${owner}/${repo}/tree/${branchName}`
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
        prBody += commitMessages.map(msg => `- ${msg}`).join('\n');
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
          branch: branchInfo
        });
      }
      if (prInfo) {
        writer.send({
          type: 'github-pr',
          pullRequest: prInfo
        });
      }
    }

    return { branchInfo, prInfo };

  } catch (error) {
    console.error('❌ GitHub branch/PR creation error:', error);

    // Send error but don't fail the entire request
    if (writer && writer.send) {
      writer.send({
        type: 'github-error',
        error: error.message
      });
    }

    // Return error info for non-streaming response
    return {
      branchInfo: { error: error.message },
      prInfo: { error: error.message }
    };
  }
}