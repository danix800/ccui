import { promises as fs, createReadStream } from 'fs';
import { homedir } from 'os';
import path from 'path';
import { createInterface } from 'readline';

import { messageIndexDb, db } from '@server/database/db';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface MessageData {
  id: string;
  role: string;
  content: string;
  created_at: string;
}

interface JSONLEntry {
  type: string;
  message?: {
    role: string;
    content: string;
  };
  uuid: string;
  timestamp: string;
}

interface IndexStats {
  totalMessages: number;
  totalSessions: number;
  totalProjects: number;
}

interface IndexStatus {
  status: string;
  last_message_id?: string;
  message_count?: number;
}

class MessageIndexer {
  private isIndexing: boolean;
  private indexInterval: NodeJS.Timeout | null;
  private readonly CLAUDE_PROJECTS_PATH: string;
  private readonly INDEX_INTERVAL: number;

  constructor() {
    this.isIndexing = false;
    this.indexInterval = null;
    this.CLAUDE_PROJECTS_PATH = path.join(homedir(), '.claude', 'projects');
    this.INDEX_INTERVAL = 5 * 60 * 1000; // 5 minutes
  }

  // Start the background indexer
  start(): void {
    if (process.env.NODE_ENV === 'test') {
      log.info('message indexer: disabled in test mode');
      return;
    }

    log.info('Starting message indexer service');

    // Initial index on startup
    this.runIndexing();

    // Schedule periodic indexing
    this.indexInterval = setInterval(() => {
      this.runIndexing();
    }, this.INDEX_INTERVAL);
  }

  // Stop the indexer
  stop(): void {
    if (this.indexInterval) {
      clearInterval(this.indexInterval);
      this.indexInterval = null;
    }
    log.info('Stopped message indexer service');
  }

  // Run indexing process
  async runIndexing(): Promise<void> {
    if (this.isIndexing) {
      log.debug('Indexing already in progress, skipping...');
      return;
    }

    this.isIndexing = true;
    const startTime = Date.now();

    try {
      log.info('Starting message indexing...');

      // Get all project directories
      const projects = await this.getProjectDirectories();

      let totalMessages = 0;
      let totalSessions = 0;

      for (const projectPath of projects) {
        const sessions = await this.getProjectSessions(projectPath);

        for (const sessionId of sessions) {
          const count = await this.indexSession(projectPath, sessionId);
          if (count > 0) {
            totalMessages += count;
            totalSessions++;
          }
        }
      }

      const duration = Date.now() - startTime;
      log.info(
        `Indexing completed: ${totalMessages} messages from ${totalSessions} sessions (${duration}ms)`
      );
    } catch (error) {
      log.error(`Indexing failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      this.isIndexing = false;
    }
  }

  // Get all project directories
  async getProjectDirectories(): Promise<string[]> {
    try {
      await fs.mkdir(this.CLAUDE_PROJECTS_PATH, { recursive: true });
      const entries = await fs.readdir(this.CLAUDE_PROJECTS_PATH, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(this.CLAUDE_PROJECTS_PATH, entry.name));
    } catch (error) {
      log.error(
        `Failed to read projects directory: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
      return [];
    }
  }

  // Get all sessions in a project
  // Sessions are JSONL files directly in the project directory (not in a sessions/ subdirectory)
  async getProjectSessions(projectPath: string): Promise<string[]> {
    try {
      const entries = await fs.readdir(projectPath, { withFileTypes: true });

      // Find all .jsonl files - these are the session files
      return entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
        .map((entry) => entry.name.replace('.jsonl', ''));
    } catch (error) {
      log.error(
        `Failed to read project directory: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
      return [];
    }
  }

  // Index a single session
  async indexSession(projectPath: string, sessionId: string): Promise<number> {
    // JSONL files are directly in the project directory, named as <sessionId>.jsonl
    const messagesFile = path.join(projectPath, `${sessionId}.jsonl`);

    try {
      // Check if file exists
      await fs.access(messagesFile);

      // Get index status
      const projectName = path.basename(projectPath);
      const status: IndexStatus | null = messageIndexDb.getIndexStatus(projectName, sessionId);

      // Read and parse JSONL file
      const messages = await this.readJSONLFile(messagesFile);

      // Filter out already indexed messages if incremental
      let messagesToIndex = messages;
      if (status && status.last_message_id) {
        const lastIndex = messages.findIndex((msg) => msg.id === status.last_message_id);
        if (lastIndex >= 0) {
          messagesToIndex = messages.slice(lastIndex + 1);
        }
      }

      if (messagesToIndex.length === 0) {
        return 0;
      }

      // Update status to indexing
      messageIndexDb.updateIndexStatus(projectName, sessionId, 'indexing');

      // Index messages in batch
      const indexed = messageIndexDb.indexMessages(sessionId, projectName, messagesToIndex);

      // Update status to completed
      const lastMessage = messagesToIndex[messagesToIndex.length - 1];
      messageIndexDb.updateIndexStatus(projectName, sessionId, 'completed', {
        lastMessageId: lastMessage.id,
        messageCount: (status?.message_count || 0) + indexed,
      });

      log.debug(`Indexed ${indexed} messages for session ${sessionId} in project ${projectName}`);

      return indexed;
    } catch (error) {
      const projectName = path.basename(projectPath);

      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // File doesn't exist, skip
        return 0;
      }

      log.error(
        `Failed to index session ${sessionId}: ${error instanceof Error ? error.message : 'Unknown error'}`
      );

      // Update status to failed
      messageIndexDb.updateIndexStatus(projectName, sessionId, 'failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });

      return 0;
    }
  }

  // Read and parse JSONL file
  async readJSONLFile(filePath: string): Promise<MessageData[]> {
    const messages: MessageData[] = [];
    const fileStream = createReadStream(filePath);
    const rl = createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    for await (const line of rl) {
      if (line.trim()) {
        try {
          const entry: JSONLEntry = JSON.parse(line);

          // Only index user and assistant messages
          // The format is: { type: "user"|"assistant", message: { role, content }, uuid, timestamp }
          if (entry.type === 'user' || entry.type === 'assistant') {
            const messageData = entry.message;
            if (messageData) {
              messages.push({
                id: entry.uuid,
                role: entry.type,
                content: messageData.content,
                created_at: entry.timestamp,
              });
            }
          }
        } catch (_error) {
          // Skip malformed lines
          log.warn(`Skipping malformed line in ${filePath}`);
        }
      }
    }

    return messages;
  }

  // Force reindex all messages
  async reindexAll(): Promise<void> {
    try {
      log.info('Starting full reindex...');

      // Clear existing index
      await this.clearIndex();

      // Run normal indexing
      await this.runIndexing();

      log.info('Full reindex completed');
    } catch (error) {
      log.error(`Full reindex failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      throw error;
    }
  }

  // Clear the entire index
  async clearIndex(): Promise<void> {
    db.exec('DELETE FROM message_index');
    db.exec('DELETE FROM messages_fts');
    db.exec('DELETE FROM index_status');
    log.info('Cleared message index');
  }

  // Get indexing statistics
  getStats(): IndexStats {
    return messageIndexDb.getIndexStats();
  }
}

// Create singleton instance
const indexer = new MessageIndexer();

export default indexer;
