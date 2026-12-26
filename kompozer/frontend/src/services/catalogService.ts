/** Catalog API client for browsing, filtering, and admin catalog management. */
import { http } from './httpClient';
import type { CatalogItem, CatalogListDto, CatalogImportSummary, CatalogFileFormat } from '@/types/catalog';

export interface CatalogListParams {
  search?: string;
  category?: string;
  available?: boolean;
  page?: number;
  limit?: number;
}

export interface CreateCatalogComponentInput {
  name: string;
  description: string;
  category: string;
  Type: string;
  price: number;
  isAvailable: boolean;
  imageUrl: string;
  dimensions: {
    widthMm: number;
    heightMm: number;
    depthMm: number;
  };
}

export interface UpdateCatalogComponentInput {
  expectedVersion: number;
  name?: string;
  description?: string;
  price?: number;
  isAvailable?: boolean;
  imageUrl?: string;
}

export const catalogService = {
  list(params: CatalogListParams = {}): Promise<CatalogListDto> {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.category) query.set('category', params.category);
    if (params.available !== undefined) query.set('available', String(params.available));
    if (params.page) query.set('page', String(params.page));
    if (params.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return http.get<CatalogListDto>(`/catalog${qs ? `?${qs}` : ''}`);
  },

  get(id: string): Promise<CatalogItem> {
    return http.get<CatalogItem>(`/catalog/${id}`);
  },

  create(input: CreateCatalogComponentInput): Promise<CatalogItem> {
    return http.post<CatalogItem>('/catalog', input);
  },

  update(id: string, input: UpdateCatalogComponentInput): Promise<CatalogItem> {
    return http.put<CatalogItem>(`/catalog/${id}`, input);
  },

  remove(id: string): Promise<void> {
    return http.delete<void>(`/catalog/${id}`);
  },

  /** Uploads a .csv/.xlsx catalog file. dryRun=true only previews; false replaces the whole catalog. */
  importFile(file: File, dryRun: boolean): Promise<CatalogImportSummary> {
    const formData = new FormData();
    formData.append('file', file);
    return http.upload<CatalogImportSummary>(`/catalog/import?dryRun=${dryRun}`, formData);
  },

  /** Downloads the whole catalog as a single file in the same format accepted by importFile. */
  exportFile(format: CatalogFileFormat): Promise<{ blob: Blob; filename: string | null }> {
    return http.download(`/catalog/export?format=${format}`);
  },
};
