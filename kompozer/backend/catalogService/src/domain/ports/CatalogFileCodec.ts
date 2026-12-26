/**
 * Domain port for reading and writing the catalog spreadsheet file
 * (bulk import / export). Production implementation is ExcelJsCatalogCodec.
 *
 * parse() only maps the file onto canonical column keys: it rejects
 * unreadable files and malformed headers, but leaves per-cell validation to
 * the domain (see domain/services/catalogRow).
 */
import { Component } from '../entities/Component';

export type CatalogFileFormat = 'csv' | 'xlsx';

/** Canonical column keys of the catalog file. */
export type CatalogColumn =
  | 'category'
  | 'Type'
  | 'name'
  | 'description'
  | 'price'
  | 'isAvailable'
  | 'widthMm'
  | 'heightMm'
  | 'depthMm'
  | 'imageUrl';

export type CatalogCellValue = string | number | boolean | null;

export interface RawCatalogRow {
  rowNumber: number;                                         // 1-based, as shown by Excel (header is row 1)
  values:    Partial<Record<CatalogColumn, CatalogCellValue>>;
}

export interface CatalogFileCodec {
  parse(file: Buffer, format: CatalogFileFormat): Promise<RawCatalogRow[]>;
  serialize(components: Component[], format: CatalogFileFormat): Promise<Buffer>;
}
