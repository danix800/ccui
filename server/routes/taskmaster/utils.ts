/**
 * TASKMASTER UTILITY FUNCTIONS
 * =============================
 *
 * Shared utility functions for TaskMaster routes
 */

export interface NormalizedTask {
    id: string;
    title: string;
    description: string;
    status: string;
    priority: string;
    dependencies: string[];
    createdAt: string;
    updatedAt: string;
    details: string;
    testStrategy: string;
    subtasks: any[];
}

export interface RawTask {
    id: string;
    title?: string;
    description?: string;
    status?: string;
    priority?: string;
    dependencies?: string[];
    createdAt?: string;
    created?: string;
    updatedAt?: string;
    updated?: string;
    details?: string;
    testStrategy?: string;
    test_strategy?: string;
    subtasks?: any[];
}

export interface ErrorResponse {
    error: string;
    message: string;
    code?: number;
}

export interface SuccessResponse {
    [key: string]: any;
    timestamp: string;
    message?: string;
}

/**
 * Validate project name format
 * @param projectName - The project name to validate
 * @returns True if valid, false otherwise
 */
export function validateProjectName(projectName: string | null | undefined): boolean {
    if (!projectName || typeof projectName !== 'string') {
        return false;
    }

    // Basic validation - can be extended as needed
    return projectName.trim().length > 0;
}

/**
 * Validate task ID format
 * @param taskId - The task ID to validate
 * @returns True if valid, false otherwise
 */
export function validateTaskId(taskId: string | null | undefined): boolean {
    if (!taskId || typeof taskId !== 'string') {
        return false;
    }

    // Basic validation - can be extended as needed
    return taskId.trim().length > 0;
}

/**
 * Format error response
 * @param error - Error type
 * @param message - Error message
 * @param code - Optional error code
 * @returns Formatted error response
 */
export function formatErrorResponse(error: string, message: string, code?: number): ErrorResponse {
    const response: ErrorResponse = { error, message };
    if (code !== undefined) {
        response.code = code;
    }
    return response;
}

/**
 * Format success response
 * @param data - Success data
 * @param message - Optional success message
 * @returns Formatted success response
 */
export function formatSuccessResponse(data: Record<string, any>, message?: string): SuccessResponse {
    const response: SuccessResponse = {
        ...data,
        timestamp: new Date().toISOString()
    };

    if (message) {
        response.message = message;
    }

    return response;
}

/**
 * Parse task data and ensure required fields
 * @param rawTask - Raw task data
 * @returns Normalized task object
 */
export function normalizeTask(rawTask: RawTask): NormalizedTask {
    return {
        id: rawTask.id,
        title: rawTask.title || 'Untitled Task',
        description: rawTask.description || '',
        status: rawTask.status || 'pending',
        priority: rawTask.priority || 'medium',
        dependencies: rawTask.dependencies || [],
        createdAt: rawTask.createdAt || rawTask.created || new Date().toISOString(),
        updatedAt: rawTask.updatedAt || rawTask.updated || new Date().toISOString(),
        details: rawTask.details || '',
        testStrategy: rawTask.testStrategy || rawTask.test_strategy || '',
        subtasks: rawTask.subtasks || []
    };
}

/**
 * Validate task status
 * @param status - Status to validate
 * @returns True if valid status
 */
export function isValidTaskStatus(status: string): boolean {
    const validStatuses = ['pending', 'in-progress', 'done', 'review', 'deferred', 'cancelled'];
    return validStatuses.includes(status);
}

/**
 * Validate task priority
 * @param priority - Priority to validate
 * @returns True if valid priority
 */
export function isValidTaskPriority(priority: string): boolean {
    const validPriorities = ['low', 'medium', 'high', 'urgent'];
    return validPriorities.includes(priority);
}