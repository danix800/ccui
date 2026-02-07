/**
 * Services Module
 *
 * Central export point for all service layer modules.
 * Services provide business logic between routes and data access.
 *
 * @module services
 */

import sessionService, { SessionService } from './session-service.js';
import projectService, { ProjectService } from './project-service.js';
import messageService, { MessageService } from './message-service.js';
import indexer from './indexer.js';
import { CodexOutputParser } from './codexOutputParser.js';

/**
 * Service container for dependency injection
 */
const services = {
  session: sessionService,
  project: projectService,
  message: messageService,
  indexer: indexer
};

/**
 * Gets a service by name
 *
 * @param {string} name - Service name ('session', 'project', 'message', 'indexer')
 * @returns {Object} Service instance
 * @throws {Error} If service name is unknown
 *
 * @example
 * const sessionSvc = getService('session');
 * const sessions = await sessionSvc.listSessions('my-project');
 */
function getService(name) {
  const service = services[name.toLowerCase()];
  if (!service) {
    const available = Object.keys(services).join(', ');
    throw new Error(`Unknown service: '${name}'. Available services: ${available}`);
  }
  return service;
}

/**
 * Lists all available service names
 *
 * @returns {string[]} Array of service names
 */
function listServices() {
  return Object.keys(services);
}

// Export singleton instances
export {
  sessionService,
  projectService,
  messageService,
  indexer
};

// Export classes for custom instantiation or testing
export {
  SessionService,
  ProjectService,
  MessageService,
  CodexOutputParser
};

// Export factory functions
export {
  getService,
  listServices
};

// Default export with all services
export default {
  session: sessionService,
  project: projectService,
  message: messageService,
  indexer: indexer,
  getService,
  listServices,
  // Classes for testing/custom instantiation
  SessionService,
  ProjectService,
  MessageService,
  CodexOutputParser
};
