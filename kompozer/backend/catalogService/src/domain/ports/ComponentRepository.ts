/**
 * Domain port (interface) for component persistence.
 * Defines the contract for any storage implementation.
 * Production implementation is MongoCatalogRepository; tests use fakes.
 *
 * findAll returns paged items plus raw total count.
 *
 * [DS] update must enforce optimistic concurrency:
 * update only when doc.version === component.version - 1,
 * otherwise throw VersionConflictError.
 */
import { Component }       from '../entities/Component';
import { ComponentFilter } from './ComponentFilter';

export interface FindAllResult {
  items: Component[];
  total: number;
}

/**
 * Full-catalog replacement plan produced by ReplaceCatalog.
 * upserts: components to insert or overwrite (matched by id).
 * removeIds: components to delete.
 */
export interface CatalogReplacement {
  upserts:   Component[];
  removeIds: string[];
}

export interface ComponentRepository {
  save(component: Component): Promise<void>;
  findById(id: string): Promise<Component | null>;
  findBySku(sku: string): Promise<Component | null>;
  findAll(filter: ComponentFilter): Promise<FindAllResult>;
  update(component: Component): Promise<void>;
  delete(id: string): Promise<void>;
  /** Every component, unfiltered and unpaged (bulk import/export). */
  findAllUnpaged(): Promise<Component[]>;
  /** Applies a full-catalog replacement, atomically where the store supports it. */
  replaceAll(replacement: CatalogReplacement): Promise<void>;
}
