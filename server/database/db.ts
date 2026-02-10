// Main database entry point - re-exports all modular database operations
// This file maintains backward compatibility by re-exporting all functions from sub-modules

// Import and re-export connection and initialization
export { db, initializeDatabase } from './connection.js';

// Import and re-export all database modules
export { userDb } from './users.js';
export type { User } from './users.js';
export { apiKeysDb } from './api-keys.js';
export { credentialsDb, githubTokensDb } from './credentials.js';
export { sessionMetadataDb, messageIndexDb } from './sessions.js';
export { masterMessagesDb } from './master-messages.js';
export { orchestrationTasksDb } from './orchestration.js';
