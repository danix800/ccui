import { useState, useEffect, useCallback } from 'react';

import { authenticatedFetch, api } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { PRDFileLoader } from '@/utils/PRDFileLoader';
import { pathToProjectName } from '@shared/utils/project-name';

const log = createLogger('usePRDOperations');

import type { PRDFile } from '@/features/taskmaster/types';
import type { ProjectViewModel } from '@shared/models';

// Default PRD template
export const PRD_TEMPLATE = `# Product Requirements Document - Example ProjectViewModel

## 1. Overview
**Product Name:** AI-Powered Task Manager
**Version:** 1.0
**Date:** 2024-12-27
**Author:** Development Team

This document outlines the requirements for building an AI-powered task management application that integrates with development workflows and provides intelligent task breakdown and prioritization.

## 2. Objectives
- Create an intuitive task management system that works seamlessly with developer tools
- Provide AI-powered task generation from high-level requirements
- Enable real-time collaboration and progress tracking
- Integrate with popular development environments (VS Code, Cursor, etc.)

### Success Metrics
- User adoption rate > 80% within development teams
- Task completion rate improvement of 25%
- Time-to-delivery reduction of 15%

## 3. User Stories

### Core Functionality
- As a project manager, I want to create PRDs that automatically generate detailed tasks so I can save time on project planning
- As a developer, I want to see my next task clearly highlighted so I can maintain focus
- As a team lead, I want to track progress across multiple projects so I can provide accurate status updates
- As a developer, I want tasks to be broken down into implementable subtasks so I can work more efficiently

### AI Integration
- As a user, I want to describe a feature in natural language and get detailed implementation tasks so I can start working immediately
- As a project manager, I want the AI to analyze task complexity and suggest appropriate time estimates
- As a developer, I want intelligent task prioritization based on dependencies and deadlines

### Collaboration
- As a team member, I want to see real-time updates when tasks are completed so I can coordinate my work
- As a stakeholder, I want to view project progress through intuitive dashboards
- As a developer, I want to add implementation notes to tasks for future reference

## 4. Functional Requirements

### Task Management
- Create, edit, and delete tasks with rich metadata (priority, status, dependencies, estimates)
- Hierarchical task structure with subtasks and sub-subtasks
- Real-time status updates and progress tracking
- Dependency management with circular dependency detection
- Bulk operations (move, update status, assign)

### AI Features
- Natural language PRD parsing to generate structured tasks
- Intelligent task breakdown with complexity analysis
- Automated subtask generation with implementation details
- Smart dependency suggestion
- Progress prediction based on historical data

### Integration Features
- VS Code/Cursor extension for in-editor task management
- Git integration for linking commits to tasks
- API for third-party tool integration
- Webhook support for external notifications
- CLI tool for command-line task management

### User Interface
- Responsive web application (desktop and mobile)
- Multiple view modes (Kanban, list, calendar)
- Dark/light theme support
- Drag-and-drop task organization
- Advanced filtering and search capabilities
- Keyboard shortcuts for power users

## 5. Technical Requirements

### Frontend
- React.js with TypeScript for type safety
- Modern UI framework (Tailwind CSS)
- State management (Context API or Redux)
- Real-time updates via WebSockets
- Progressive Web App (PWA) support
- Accessibility compliance (WCAG 2.1 AA)

### Backend
- Node.js with Express.js framework
- RESTful API design with OpenAPI documentation
- Real-time communication via Socket.io
- Background job processing
- Rate limiting and security middleware

### AI Integration
- Integration with multiple AI providers (OpenAI, Anthropic, etc.)
- Fallback model support
- Context-aware prompt engineering
- Token usage optimization
- Model response caching

### Database
- Primary: PostgreSQL for relational data
- Cache: Redis for session management and real-time features
- Full-text search capabilities
- Database migrations and seeding
- Backup and recovery procedures

### Infrastructure
- Docker containerization
- Cloud deployment (AWS/GCP/Azure)
- Auto-scaling capabilities
- Monitoring and logging (structured logging)
- CI/CD pipeline with automated testing

## 6. Non-Functional Requirements

### Performance
- Page load time < 2 seconds
- API response time < 500ms for 95% of requests
- Support for 1000+ concurrent users
- Efficient handling of large task lists (10,000+ tasks)

### Security
- JWT-based authentication with refresh tokens
- Role-based access control (RBAC)
- Data encryption at rest and in transit
- Regular security audits and penetration testing
- GDPR and privacy compliance

### Reliability
- 99.9% uptime SLA
- Graceful error handling and recovery
- Data backup every 6 hours with point-in-time recovery
- Disaster recovery plan with RTO < 4 hours

### Scalability
- Horizontal scaling for both frontend and backend
- Database read replicas for query optimization
- CDN for static asset delivery
- Microservices architecture for future expansion

## 7. User Experience Design

### Information Architecture
- Intuitive navigation with breadcrumbs
- Context-aware menus and actions
- Progressive disclosure of complex features
- Consistent design patterns throughout

### Interaction Design
- Smooth animations and transitions
- Immediate feedback for user actions
- Undo/redo functionality for critical operations
- Smart defaults and auto-save features

### Visual Design
- Modern, clean interface with plenty of whitespace
- Consistent color scheme and typography
- Clear visual hierarchy with proper contrast ratios
- Iconography that supports comprehension

## 8. Integration Requirements

### Development Tools
- VS Code extension with task panel and quick actions
- Cursor IDE integration with AI task suggestions
- Terminal CLI for command-line workflow
- Browser extension for web-based tools

### Third-Party Services
- GitHub/GitLab integration for issue sync
- Slack/Discord notifications
- Calendar integration (Google Calendar, Outlook)
- Time tracking tools (Toggl, Harvest)

### APIs and Webhooks
- RESTful API with comprehensive documentation
- GraphQL endpoint for complex queries
- Webhook system for external integrations
- SDK development for major programming languages

## 9. Implementation Phases

### Phase 1: Core MVP (8-10 weeks)
- Basic task management (CRUD operations)
- Simple AI task generation
- Web interface with essential features
- User authentication and basic permissions

### Phase 2: Enhanced Features (6-8 weeks)
- Advanced AI features (complexity analysis, subtask generation)
- Real-time collaboration
- Mobile-responsive design
- Integration with one development tool (VS Code)

### Phase 3: Enterprise Features (4-6 weeks)
- Advanced user management and permissions
- API and webhook system
- Performance optimization
- Comprehensive testing and security audit

### Phase 4: Ecosystem Expansion (4-6 weeks)
- Additional tool integrations
- Mobile app development
- Advanced analytics and reporting
- Third-party marketplace preparation

## 10. Risk Assessment

### Technical Risks
- AI model reliability and cost management
- Real-time synchronization complexity
- Database performance with large datasets
- Integration complexity with multiple tools

### Business Risks
- User adoption in competitive market
- AI provider dependency
- Data privacy and security concerns
- Feature scope creep and timeline delays

### Mitigation Strategies
- Implement robust error handling and fallback systems
- Develop comprehensive testing strategy
- Create detailed documentation and user guides
- Establish clear project scope and change management process

## 11. Success Criteria

### Development Milestones
- Alpha version with core features completed
- Beta version with selected user group feedback
- Production-ready version with full feature set
- Post-launch iterations based on user feedback

### Business Metrics
- User engagement and retention rates
- Task completion and productivity metrics
- Customer satisfaction scores (NPS > 50)
- Revenue targets and subscription growth

## 12. Appendices

### Glossary
- **PRD**: Product Requirements Document
- **AI**: Artificial Intelligence
- **CRUD**: Create, Read, Update, Delete
- **API**: Application Programming Interface
- **CI/CD**: Continuous Integration/Continuous Deployment

### References
- Industry best practices for task management
- AI integration patterns and examples
- Security and compliance requirements
- Performance benchmarking data

---

**Document Control:**
- Version: 1.0
- Last Updated: December 27, 2024
- Next Review: January 15, 2025
- Approved By: Product Owner, Technical Lead`;

/**
 * Type definitions for PRD operations
 */

/** PRD item structure as returned by the API */
export interface PRDItem {
  name: string;
  path?: string;
  content?: string;
  size?: number;
  modified?: string;
  created?: string;
  isExisting?: boolean;
}

/** Template types enum */
export type TemplateName = 'default' | string;

/** File operation callbacks */
export type OnSaveCallback = () => void | Promise<void>;

/** PRD Templates hook return type */
export interface PRDTemplatesHook {
  selectedTemplate: string;
  setSelectedTemplate: (template: string) => void;
  getTemplate: (templateName?: TemplateName) => string;
  initializeWithTemplate: (templateName?: TemplateName) => string;
  applyTemplate: (templateName?: TemplateName) => string;
  generateDefaultFileName: () => string;
  PRD_TEMPLATE: string;
}

/** PRD Conflict Detector hook return type */
export interface PRDConflictDetectorHook {
  existingPRDs: PRDItem[];
  setExistingPRDs: React.Dispatch<React.SetStateAction<PRDItem[]>>;
  loading: boolean;
  error: string | null;
  hasConflict: (fileName: string) => boolean;
  getConflictSuggestions: (fileName: string) => string[];
  refreshPRDs: () => Promise<void>;
}

/** PRD File Operations hook parameters */
export interface PRDFileOperationsParams {
  project?: ProjectViewModel | null;
  file?: PRDFile;
  onSave?: OnSaveCallback;
  existingPRDs: PRDItem[];
  setExistingPRDs: React.Dispatch<React.SetStateAction<PRDItem[]>>;
}

/** PRD File Operations hook return type */
export interface PRDFileOperationsHook {
  saving: boolean;
  saveSuccess: boolean;
  showOverwriteConfirm: boolean;
  setShowOverwriteConfirm: React.Dispatch<React.SetStateAction<boolean>>;
  handleSave: (content: string, fileName: string) => Promise<void>;
  handleDownload: (content: string, fileName: string) => void;
  handleConfirmOverwrite: (content: string, fileName: string) => Promise<void>;
}

/** PRD Editor hook parameters */
export interface PRDEditorParams {
  file: PRDFile;
  projectPath?: string;
  project?: ProjectViewModel | null;
  initialContent?: string;
  isNewFile?: boolean;
}

/** PRD Editor hook return type */
export interface PRDEditorHook {
  content: string;
  setContent: React.Dispatch<React.SetStateAction<string>>;
  loading: boolean;
  fileName: string;
  setFileName: React.Dispatch<React.SetStateAction<string>>;
  existingPRDs: PRDItem[];
  setExistingPRDs: React.Dispatch<React.SetStateAction<PRDItem[]>>;
  PRD_TEMPLATE: string;
}

/**
 * Hook for managing PRD templates and template-related operations
 * Handles template initialization and provides template utilities
 */
export function usePRDTemplates(): PRDTemplatesHook {
  const [selectedTemplate, setSelectedTemplate] = useState<string>('default');

  // Get template by name
  const getTemplate = useCallback((templateName: TemplateName = 'default'): string => {
    switch (templateName) {
      case 'default':
        return PRD_TEMPLATE;
      default:
        return PRD_TEMPLATE;
    }
  }, []);

  // Initialize content with template
  const initializeWithTemplate = useCallback(
    (templateName: TemplateName = 'default'): string => {
      return getTemplate(templateName);
    },
    [getTemplate]
  );

  // Apply template to existing content (could be used for template switching)
  const applyTemplate = useCallback(
    (templateName: TemplateName = 'default'): string => {
      const template = getTemplate(templateName);
      setSelectedTemplate(templateName);
      return template;
    },
    [getTemplate]
  );

  // Generate default filename based on current date
  const generateDefaultFileName = useCallback((): string => {
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0]; // YYYY-MM-DD
    return `prd-${dateStr}`;
  }, []);

  return {
    selectedTemplate,
    setSelectedTemplate,
    getTemplate,
    initializeWithTemplate,
    applyTemplate,
    generateDefaultFileName,
    PRD_TEMPLATE,
  };
}

/**
 * Hook for managing PRD conflict detection and resolution
 * Handles fetching existing PRDs and detecting potential conflicts
 */
export function usePRDConflictDetector(
  project: ProjectViewModel | null | undefined
): PRDConflictDetectorHook {
  const [existingPRDs, setExistingPRDs] = useState<PRDItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch existing PRDs for conflict detection
  useEffect(() => {
    const fetchExistingPRDs = async () => {
      if (!project?.path) {
        log.debug('No project path available', { project });
        return;
      }

      try {
        setLoading(true);
        setError(null);
        log.debug('Fetching PRDs for project', { projectPath: project.path });

        const response = await api.get(
          `/taskmaster/prd/${encodeURIComponent(pathToProjectName(project.path))}`
        );

        if (response.ok) {
          const data = await response.json();
          log.debug('Fetched existing PRDs', { prds: data.prds });
          setExistingPRDs(data.prds || []);
        } else {
          log.debug('Failed to fetch PRDs', {
            status: response.status,
            statusText: response.statusText,
          });
          setError(`Failed to fetch PRDs: ${response.status} ${response.statusText}`);
        }
      } catch (error) {
        log.error('Error fetching existing PRDs', { err: error });
        setError(error instanceof Error ? error.message : 'Unknown error occurred');
      } finally {
        setLoading(false);
      }
    };

    fetchExistingPRDs();
  }, [project, project?.path]);

  /**
   * Check if a filename would conflict with existing PRDs
   * @param fileName - Filename to check
   * @returns True if conflict exists
   */
  const hasConflict = (fileName: string): boolean => {
    if (!fileName || !existingPRDs.length) return false;

    return existingPRDs.some(
      (prd) => prd.name && prd.name.toLowerCase() === fileName.toLowerCase()
    );
  };

  /**
   * Get suggestions for resolving filename conflicts
   * @param fileName - Original filename
   * @returns Array of suggested filenames
   */
  const getConflictSuggestions = (fileName: string): string[] => {
    if (!hasConflict(fileName)) return [];

    const suggestions: string[] = [];
    const base = fileName.replace(/[-_]\d+$/, ''); // Remove existing number suffix

    for (let i = 1; i <= 5; i++) {
      const suggestion = `${base}-${i}`;
      if (!hasConflict(suggestion)) {
        suggestions.push(suggestion);
      }
    }

    return suggestions;
  };

  /**
   * Refresh the list of existing PRDs
   */
  const refreshPRDs = async (): Promise<void> => {
    if (!project?.path) return;

    try {
      setLoading(true);
      setError(null);

      const response = await api.get(
        `/taskmaster/prd/${encodeURIComponent(pathToProjectName(project.path))}`
      );

      if (response.ok) {
        const data = await response.json();
        setExistingPRDs(data.prds || []);
      } else {
        setError(`Failed to refresh PRDs: ${response.status} ${response.statusText}`);
      }
    } catch (error) {
      log.error('Error refreshing PRDs', { err: error });
      setError(error instanceof Error ? error.message : 'Unknown error occurred');
    } finally {
      setLoading(false);
    }
  };

  return {
    existingPRDs,
    setExistingPRDs,
    loading,
    error,
    hasConflict,
    getConflictSuggestions,
    refreshPRDs,
  };
}

/**
 * Hook for PRD file operations
 * Handles saving, downloading, and overwrite confirmation
 */
export function usePRDFileOperations({
  project,
  file,
  onSave,
  existingPRDs: _existingPRDs,
  setExistingPRDs,
}: PRDFileOperationsParams): PRDFileOperationsHook {
  const [saving, setSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState<boolean>(false);

  const handleSave = async (content: string, fileName: string): Promise<void> => {
    if (!content.trim()) {
      alert('Please add content before saving.');
      return;
    }

    if (!fileName.trim()) {
      alert('Please provide a filename for the PRD.');
      return;
    }

    // Check if file already exists
    const fullFileName =
      fileName.endsWith('.txt') || fileName.endsWith('.md') ? fileName : `${fileName}.txt`;
    const existingFile = _existingPRDs.find((prd: PRDItem) => prd.name === fullFileName);

    log.debug('Save check', {
      fullFileName,
      existingPRDs: _existingPRDs,
      existingFile,
      isExisting: file?.isExisting,
      fileObject: file,
      shouldShowModal: existingFile && !file?.isExisting,
    });

    if (existingFile && !file?.isExisting) {
      log.debug('Showing overwrite confirmation modal');
      // Show confirmation modal for overwrite
      setShowOverwriteConfirm(true);
      return;
    }

    await performSave(content, fileName);
  };

  const performSave = async (content: string, fileName: string): Promise<void> => {
    setSaving(true);
    try {
      // Ensure filename has .txt extension
      const fullFileName =
        fileName.endsWith('.txt') || fileName.endsWith('.md') ? fileName : `${fileName}.txt`;

      const response = await authenticatedFetch(
        `/api/taskmaster/prd/${encodeURIComponent(project?.name || '')}`,
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: fullFileName,
            content,
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || `Save failed: ${response.status}`);
      }

      // Show success feedback
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);

      // Update existing PRDs list
      const response2 = await api.get(`/taskmaster/prd/${encodeURIComponent(project?.name || '')}`);
      if (response2.ok) {
        const data = await response2.json();
        setExistingPRDs(data.prds || []);
      }

      // Call the onSave callback if provided (for UI updates)
      if (onSave) {
        await onSave();
      }
    } catch (error) {
      log.error('Error saving PRD', { err: error });
      alert(`Error saving PRD: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = (content: string, fileName: string): void => {
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const downloadFileName = fileName ? `${fileName}.txt` : 'prd.txt';
    a.download = downloadFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleConfirmOverwrite = async (content: string, fileName: string): Promise<void> => {
    setShowOverwriteConfirm(false);
    await performSave(content, fileName);
  };

  return {
    saving,
    saveSuccess,
    showOverwriteConfirm,
    setShowOverwriteConfirm,
    handleSave,
    handleDownload,
    handleConfirmOverwrite,
  };
}

/**
 * Main PRD Editor hook - composes templates and conflict detection
 * Used by PRDEditor component
 */
export function usePRDEditor({
  file,
  projectPath: _projectPath,
  project,
  initialContent = '',
  isNewFile = false,
}: PRDEditorParams): PRDEditorHook {
  const [content, setContent] = useState<string>(initialContent);
  const [loading, setLoading] = useState<boolean>(!isNewFile);
  const [fileName, setFileName] = useState<string>('');

  // Use extracted hooks and utilities
  const {
    PRD_TEMPLATE: template,
    initializeWithTemplate,
    generateDefaultFileName,
  } = usePRDTemplates();
  const { existingPRDs, setExistingPRDs } = usePRDConflictDetector(project);

  // Initialize filename and load content
  useEffect(() => {
    const initializeEditor = async () => {
      // Set initial filename using extracted utility
      const initialFileName = PRDFileLoader.extractFileName(file, generateDefaultFileName);
      setFileName(initialFileName);

      // Load content
      if (isNewFile) {
        const templateContent = initializeWithTemplate();
        setContent(templateContent);
        setLoading(false);
        return;
      }

      // Load content from file using extracted utility
      setLoading(true);
      const { content: loadedContent, error } = await PRDFileLoader.loadContent(file, template);

      setContent(loadedContent);
      if (error) {
        log.error('File loading error', { err: error });
      }
      setLoading(false);
    };

    initializeEditor();
  }, [file, _projectPath, isNewFile, template, initializeWithTemplate, generateDefaultFileName]);

  return {
    content,
    setContent,
    loading,
    fileName,
    setFileName,
    existingPRDs,
    setExistingPRDs,
    PRD_TEMPLATE: template,
  };
}
