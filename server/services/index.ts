/**
 * Services Module
 *
 * Central export point for all service layer modules.
 * Services provide business logic between routes and data access.
 *
 * @module services
 */

import { CodexOutputParser } from '@server/services/codexOutputParser';
import indexer from '@server/services/indexer';
import messageService, { MessageService } from '@server/services/message-service';
import projectService, { ProjectService } from '@server/services/project-service';
import sessionService, { SessionService } from '@server/services/session-service';

type ServiceName = 'session' | 'project' | 'message' | 'indexer';

interface ServiceContainer {
  session: SessionService;
  project: ProjectService;
  message: MessageService;
  indexer: typeof indexer;
}

/**
 * Service container for dependency injection
 */
const services: ServiceContainer = {
  session: sessionService,
  project: projectService,
  message: messageService,
  indexer: indexer,
};

/**
 * Gets a service by name
 *
 * @param name - Service name ('session', 'project', 'message', 'indexer')
 * @returns Service instance
 * @throws Error If service name is unknown
 *
 * @example
 * const sessionSvc = getService('session');
 * const sessions = await sessionSvc.listSessions('my-project');
 */
function getService(name: ServiceName): ServiceContainer[ServiceName] {
  const service = services[name.toLowerCase() as ServiceName];
  if (!service) {
    const available = Object.keys(services).join(', ');
    throw new Error(`Unknown service: '${name}'. Available services: ${available}`);
  }
  return service;
}

/**
 * Lists all available service names
 *
 * @returns Array of service names
 */
function listServices(): ServiceName[] {
  return Object.keys(services) as ServiceName[];
}

// Export singleton instances
export { sessionService, projectService, messageService, indexer };

// Export classes for custom instantiation or testing
export { SessionService, ProjectService, MessageService, CodexOutputParser };

// Export factory functions
export { getService, listServices };

interface DefaultExport {
  session: SessionService;
  project: ProjectService;
  message: MessageService;
  indexer: typeof indexer;
  getService: typeof getService;
  listServices: typeof listServices;
  // Classes for testing/custom instantiation
  SessionService: typeof SessionService;
  ProjectService: typeof ProjectService;
  MessageService: typeof MessageService;
  CodexOutputParser: typeof CodexOutputParser;
}

// Default export with all services
const defaultExport: DefaultExport = {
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
  CodexOutputParser,
};

export default defaultExport;
