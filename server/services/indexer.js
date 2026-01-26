import { promises as fs } from 'fs';
import path from 'path';
import { messageIndexDb, db } from '../database/db.js';
import { createReadStream } from 'fs';
import { createInterface } from 'readline';
import { homedir } from 'os';

// ANSI color codes for logging
const colors = {
  reset: '\x1b[0m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  dim: '\x1b[2m',
};

const c = {
  info: (text) => `${colors.cyan}[INFO]${colors.reset} ${text}`,
  warn: (text) => `${colors.yellow}[WARN]${colors.reset} ${text}`,
  success: (text) => `${colors.green}[OK]${colors.reset} ${text}`,
  error: (text) => `${colors.red}[ERROR]${colors.reset} ${text}`,
  debug: (text) => `${colors.dim}[DEBUG]${colors.reset} ${text}`,
};

class MessageIndexer {
  constructor() {
    this.isIndexing = false;
    this.indexInterval = null;
    this.CLAUDE_PROJECTS_PATH = path.join(homedir(), '.claude', 'projects');
    this.INDEX_INTERVAL = 5 * 60 * 1000; // 5 minutes
  }

  // Start the background indexer
  start() {
    console.log(c.info('Starting message indexer service'));

    // Initial index on startup
    this.runIndexing();

    // Schedule periodic indexing
    this.indexInterval = setInterval(() => {
      this.runIndexing();
    }, this.INDEX_INTERVAL);
  }

  // Stop the indexer
  stop() {
    if (this.indexInterval) {
      clearInterval(this.indexInterval);
      this.indexInterval = null;
    }
    console.log(c.info('Stopped message indexer service'));
  }

  // Run indexing process
  async runIndexing() {
    if (this.isIndexing) {
      console.log(c.debug('Indexing already in progress, skipping...'));
      return;
    }

    this.isIndexing = true;
    const startTime = Date.now();

    try {
      console.log(c.info('Starting message indexing...'));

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
      console.log(c.success(`Indexing completed: ${totalMessages} messages from ${totalSessions} sessions (${duration}ms)`));

    } catch (error) {
      console.error(c.error(`Indexing failed: ${error.message}`));
    } finally {
      this.isIndexing = false;
    }
  }

  // Get all project directories
  async getProjectDirectories() {
    try {
      const entries = await fs.readdir(this.CLAUDE_PROJECTS_PATH, { withFileTypes: true });
      return entries
        .filter(entry => entry.isDirectory())
        .map(entry => path.join(this.CLAUDE_PROJECTS_PATH, entry.name));
    } catch (error) {
      console.error(c.error(`Failed to read projects directory: ${error.message}`));
      return [];
    }
  }

  // Get all sessions in a project
  // Sessions are JSONL files directly in the project directory (not in a sessions/ subdirectory)
  async getProjectSessions(projectPath) {
    try {
      const entries = await fs.readdir(projectPath, { withFileTypes: true });

      // Find all .jsonl files - these are the session files
      return entries
        .filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
        .map(entry => entry.name.replace('.jsonl', ''));
    } catch (error) {
      console.error(c.error(`Failed to read project directory: ${error.message}`));
      return [];
    }
  }

  // Index a single session
  async indexSession(projectPath, sessionId) {
    // JSONL files are directly in the project directory, named as <sessionId>.jsonl
    const messagesFile = path.join(projectPath, `${sessionId}.jsonl`);

    try {
      // Check if file exists
      await fs.access(messagesFile);

      // Get index status
      const projectName = path.basename(projectPath);
      const status = messageIndexDb.getIndexStatus(projectName, sessionId);

      // Read and parse JSONL file
      const messages = await this.readJSONLFile(messagesFile);

      // Filter out already indexed messages if incremental
      let messagesToIndex = messages;
      if (status && status.last_message_id) {
        const lastIndex = messages.findIndex(msg => msg.id === status.last_message_id);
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
        messageCount: (status?.message_count || 0) + indexed
      });

      console.log(c.debug(`Indexed ${indexed} messages for session ${sessionId} in project ${projectName}`));

      return indexed;

    } catch (error) {
      const projectName = path.basename(projectPath);

      if (error.code === 'ENOENT') {
        // File doesn't exist, skip
        return 0;
      }

      console.error(c.error(`Failed to index session ${sessionId}: ${error.message}`));

      // Update status to failed
      messageIndexDb.updateIndexStatus(projectName, sessionId, 'failed', {
        error: error.message
      });

      return 0;
    }
  }

  // Read and parse JSONL file
  async readJSONLFile(filePath) {
    const messages = [];
    const fileStream = createReadStream(filePath);
    const rl = createInterface({
      input: fileStream,
      crlfDelay: Infinity
    });

    for await (const line of rl) {
      if (line.trim()) {
        try {
          const entry = JSON.parse(line);

          // Only index user and assistant messages
          // The format is: { type: "user"|"assistant", message: { role, content }, uuid, timestamp }
          if (entry.type === 'user' || entry.type === 'assistant') {
            const messageData = entry.message;
            if (messageData) {
              messages.push({
                id: entry.uuid,
                role: entry.type,
                content: messageData.content,
                created_at: entry.timestamp
              });
            }
          }
        } catch (error) {
          // Skip malformed lines
          console.warn(c.warn(`Skipping malformed line in ${filePath}`));
        }
      }
    }

    return messages;
  }

  // Force reindex all messages
  async reindexAll() {
    try {
      console.log(c.info('Starting full reindex...'));

      // Clear existing index
      await this.clearIndex();

      // Run normal indexing
      await this.runIndexing();

      console.log(c.success('Full reindex completed'));
    } catch (error) {
      console.error(c.error(`Full reindex failed: ${error.message}`));
      throw error;
    }
  }

  // Clear the entire index
  async clearIndex() {
    db.exec('DELETE FROM message_index');
    db.exec('DELETE FROM messages_fts');
    db.exec('DELETE FROM index_status');
    console.log(c.info('Cleared message index'));
  }

  // Get indexing statistics
  getStats() {
    return messageIndexDb.getIndexStats();
  }
}

// Create singleton instance
const indexer = new MessageIndexer();

export default indexer;