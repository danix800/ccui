/**
 * Base Repository Interface
 *
 * Provides common interface patterns for data access abstraction.
 * All specific repositories should extend this class and implement the abstract methods.
 */

import type { UnknownRecord } from '../../shared/models/core/common.js';

export type QueryOptions = {
  limit?: number;
  offset?: number;
} & UnknownRecord;

export interface Repository<T, ID = string | number> {
  findById(id: ID): Promise<T | null>;
  findAll(options?: QueryOptions): Promise<T[]>;
  create(data: Partial<T>): Promise<T>;
  update(id: ID, data: Partial<T>): Promise<boolean>;
  delete(id: ID): Promise<boolean>;
  count(options?: QueryOptions): Promise<number>;
  exists(id: ID): Promise<boolean>;
}

export abstract class BaseRepository<T = UnknownRecord, ID = string | number> implements Repository<
  T,
  ID
> {
  protected tableName: string;

  constructor(tableName: string) {
    this.tableName = tableName;
  }

  /**
   * Find a single record by ID
   * @param id - The record ID
   * @returns The record or null if not found
   */
  abstract findById(id: ID): Promise<T | null>;

  /**
   * Find all records with optional filtering
   * @param options - Query options (limit, offset, filters, etc.)
   * @returns Array of records
   */
  abstract findAll(options?: QueryOptions): Promise<T[]>;

  /**
   * Create a new record
   * @param data - The data to create
   * @returns The created record
   */
  abstract create(data: Partial<T>): Promise<T>;

  /**
   * Update an existing record
   * @param id - The record ID
   * @param data - The data to update
   * @returns True if updated, false if not found
   */
  abstract update(id: ID, data: Partial<T>): Promise<boolean>;

  /**
   * Delete a record
   * @param id - The record ID
   * @returns True if deleted, false if not found
   */
  abstract delete(id: ID): Promise<boolean>;

  /**
   * Count records with optional filtering
   * @param options - Query options for filtering
   * @returns The count of records
   */
  abstract count(options?: QueryOptions): Promise<number>;

  /**
   * Check if a record exists
   * @param id - The record ID
   * @returns True if exists, false otherwise
   */
  async exists(id: ID): Promise<boolean> {
    const record = await this.findById(id);
    return record !== null;
  }
}

export default BaseRepository;
