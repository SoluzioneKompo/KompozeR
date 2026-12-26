/** Catalog domain contracts for product listing and administrative operations. */
import type { Category } from '@/types/cad';

/** Component type (mirror of backend catalogService ComponentType enum). */
export type ComponentType =
  | 'PIEDINO'
  | 'MONTANTE'
  | 'RIPIANO'
  | 'TERMINALE'
  | 'MENSOLA'
  | 'RIPIANO_BORDO'
  | 'RIPIANO_INTERMEDIO';

export interface CatalogItem {
  id: string;
  sku: string;
  name: string;
  description: string;
  category: Category;
  Type: ComponentType;
  price: number;
  isAvailable: boolean;
  imageUrl: string;
  dimensions?: {
    widthMm: number;
    heightMm: number;
    depthMm: number;
  };
  version: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CatalogListDto {
  items: CatalogItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** File formats accepted by the bulk catalog import/export. */
export type CatalogFileFormat = 'xlsx' | 'csv';

/** Outcome of a catalog import (or of its dry-run preview). Lists hold SKUs. */
export interface CatalogImportSummary {
  dryRun: boolean;
  created: string[];
  updated: string[];
  removed: string[];
  unchanged: number;
  total: number;
}

/** One validation problem of an import file ("row 12.price", "header", "file"). */
export interface CatalogImportError {
  field: string;
  reason: string;
}
