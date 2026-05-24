// Main database entry point - re-exports all modular database operations
// This file maintains backward compatibility by re-exporting all functions from sub-modules

// Import and re-export connection and initialization
export { db, initializeDatabase } from '@server/database/connection';

// Import and re-export all database modules
export { userDb } from '@server/database/users';
export type { User, NtfyConfig } from '@server/database/users';
export { apiKeysDb } from '@server/database/api-keys';
export { credentialsDb, githubTokensDb } from '@server/database/credentials';
export { sessionMetadataDb, messageIndexDb } from '@server/database/sessions';
export { masterMessagesDb } from '@server/database/master-messages';
export { orchestrationTasksDb } from '@server/database/orchestration';
export { notebookDb } from '@server/database/notebooks';
export type { Notebook, NotebookListItem } from '@server/database/notebooks';
export { default as turnReviewDb } from '@server/database/turn-reviews';
export type { TurnReview, TurnRating } from '@server/database/turn-reviews';
export { bookmarkDb } from '@server/database/bookmarks';
export type { Bookmark } from '@server/database/bookmarks';
export { harnessDb } from '@server/harness/database/harness-db';
export type {
  CreateFeatureListInput,
  UpdateFeatureInput,
} from '@server/harness/database/harness-db';
