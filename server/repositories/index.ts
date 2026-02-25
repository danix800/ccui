/**
 * Repository Factory and Exports
 *
 * Central export point for all repository instances.
 * Provides easy access to data access layer abstractions.
 */

// Import all repository implementations
import { BaseRepository } from './base.js';
import masterMessagesRepository from './master-messages.js';
import messageRepository from './message.js';
import orchestrationRepository from './orchestration.js';
import sessionRepository from './session.js';

// Export base class for extending
export { BaseRepository };

// Export repository instances
export { sessionRepository, messageRepository, masterMessagesRepository, orchestrationRepository };

// Export convenience object for easy destructuring
export const repositories = {
  session: sessionRepository,
  message: messageRepository,
  masterMessages: masterMessagesRepository,
  orchestration: orchestrationRepository,
};

// Repository type for the factory function
export type RepositoryType = 'session' | 'message' | 'masterMessages' | 'orchestration';

export type RepositoryInstance =
  | typeof sessionRepository
  | typeof messageRepository
  | typeof masterMessagesRepository
  | typeof orchestrationRepository;

// Repository factory function (for future use if needed)
export function createRepository(type: RepositoryType, ..._args: unknown[]): RepositoryInstance {
  switch (type) {
    case 'session':
      return sessionRepository;
    case 'message':
      return messageRepository;
    case 'masterMessages':
      return masterMessagesRepository;
    case 'orchestration':
      return orchestrationRepository;
    default:
      throw new Error(`Unknown repository type: ${type}`);
  }
}

// Default export is the repositories object
export default repositories;
