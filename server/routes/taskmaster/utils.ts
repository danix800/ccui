/**
 * TASKMASTER UTILITY FUNCTIONS
 * =============================
 *
 * Shared utility functions for TaskMaster routes
 */

/**
 * Validate project name format
 * @param {string} projectName - The project name to validate
 * @returns {boolean} - True if valid, false otherwise
 */
export function validateProjectName(projectName) {
    if (!projectName || typeof projectName !== 'string') {
        return false;
    }

    // Basic validation - can be extended as needed
    return projectName.trim().length > 0;
}

/**
 * Validate task ID format
 * @param {string} taskId - The task ID to validate
 * @returns {boolean} - True if valid, false otherwise
 */
export function validateTaskId(taskId) {
    if (!taskId || typeof taskId !== 'string') {
        return false;
    }

    // Basic validation - can be extended as needed
    return taskId.trim().length > 0;
}

/**
 * Format error response
 * @param {string} error - Error type
 * @param {string} message - Error message
 * @param {number} [code] - Optional error code
 * @returns {object} - Formatted error response
 */
export function formatErrorResponse(error, message, code = null) {
    const response = { error, message };
    if (code !== null) {
        response.code = code;
    }
    return response;
}

/**
 * Format success response
 * @param {object} data - Success data
 * @param {string} [message] - Optional success message
 * @returns {object} - Formatted success response
 */
export function formatSuccessResponse(data, message = null) {
    const response = {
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
 * @param {object} rawTask - Raw task data
 * @returns {object} - Normalized task object
 */
export function normalizeTask(rawTask) {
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
 * @param {string} status - Status to validate
 * @returns {boolean} - True if valid status
 */
export function isValidTaskStatus(status) {
    const validStatuses = ['pending', 'in-progress', 'done', 'review', 'deferred', 'cancelled'];
    return validStatuses.includes(status);
}

/**
 * Validate task priority
 * @param {string} priority - Priority to validate
 * @returns {boolean} - True if valid priority
 */
export function isValidTaskPriority(priority) {
    const validPriorities = ['low', 'medium', 'high', 'urgent'];
    return validPriorities.includes(priority);
}