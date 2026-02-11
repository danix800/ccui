import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

// Type definitions
interface GitConfig {
  git_name: string | null;
  git_email: string | null;
}

interface ExecResult {
  stdout: string;
  stderr: string;
}

/**
 * Read git configuration from system's global git config
 * @returns Promise that resolves to git configuration
 */
export async function getSystemGitConfig(): Promise<GitConfig> {
  try {
    const [nameResult, emailResult]: ExecResult[] = await Promise.all([
      execAsync('git config --global user.name').catch(
        (): ExecResult => ({ stdout: '', stderr: '' })
      ),
      execAsync('git config --global user.email').catch(
        (): ExecResult => ({ stdout: '', stderr: '' })
      ),
    ]);

    return {
      git_name: nameResult.stdout.trim() || null,
      git_email: emailResult.stdout.trim() || null,
    };
  } catch (_error) {
    return { git_name: null, git_email: null };
  }
}
