/**
 * Base Repository Interface
 *
 * Provides common interface patterns for data access abstraction.
 * All specific repositories should extend this class and implement the abstract methods.
 */
class BaseRepository {
  constructor(tableName) {
    this.tableName = tableName;
  }

  /**
   * Find a single record by ID
   * @param {string|number} id - The record ID
   * @returns {Promise<Object|null>} The record or null if not found
   */
  async findById(id) {
    throw new Error('findById method must be implemented by subclass');
  }

  /**
   * Find all records with optional filtering
   * @param {Object} options - Query options (limit, offset, filters, etc.)
   * @returns {Promise<Array>} Array of records
   */
  async findAll(options = {}) {
    throw new Error('findAll method must be implemented by subclass');
  }

  /**
   * Create a new record
   * @param {Object} data - The data to create
   * @returns {Promise<Object>} The created record
   */
  async create(data) {
    throw new Error('create method must be implemented by subclass');
  }

  /**
   * Update an existing record
   * @param {string|number} id - The record ID
   * @param {Object} data - The data to update
   * @returns {Promise<boolean>} True if updated, false if not found
   */
  async update(id, data) {
    throw new Error('update method must be implemented by subclass');
  }

  /**
   * Delete a record
   * @param {string|number} id - The record ID
   * @returns {Promise<boolean>} True if deleted, false if not found
   */
  async delete(id) {
    throw new Error('delete method must be implemented by subclass');
  }

  /**
   * Count records with optional filtering
   * @param {Object} options - Query options for filtering
   * @returns {Promise<number>} The count of records
   */
  async count(options = {}) {
    throw new Error('count method must be implemented by subclass');
  }

  /**
   * Check if a record exists
   * @param {string|number} id - The record ID
   * @returns {Promise<boolean>} True if exists, false otherwise
   */
  async exists(id) {
    const record = await this.findById(id);
    return record !== null;
  }
}

export default BaseRepository;