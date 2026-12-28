/**
 * CatalogFileCodec implementation for .xlsx (via exceljs) and .csv.
 *
 * Single source of truth for the catalog file layout: import (parse) and
 * export (serialize) share CATALOG_COLUMNS, so an exported file can be
 * edited and re-imported as is.
 *
 * Headers are matched case-insensitively and in any order. Legacy columns
 * (sku, version, compatibleWith — present in older exports) are ignored;
 * any other unknown column is rejected so typos surface immediately.
 *
 * CSV is parsed by hand on purpose: exceljs' CSV reader coerces values
 * (dates, numbers) and would mangle Italian-formatted cells like "19,90".
 * Import auto-detects "," or ";" as delimiter; export writes ";" with a
 * decimal comma and a UTF-8 BOM, which is what Excel in Italian expects.
 */
import ExcelJS from 'exceljs';
import { Component }        from '../../domain/entities/Component';
import { InvalidFileError, ValidationError } from '../../domain/entities/errors';
import {
  CatalogCellValue,
  CatalogColumn,
  CatalogFileCodec,
  CatalogFileFormat,
  RawCatalogRow,
} from '../../domain/ports/CatalogFileCodec';

export const CATALOG_COLUMNS: readonly CatalogColumn[] = [
  'category',
  'Type',
  'name',
  'description',
  'price',
  'isAvailable',
  'widthMm',
  'heightMm',
  'depthMm',
  'imageUrl',
];

const OPTIONAL_COLUMNS = new Set<CatalogColumn>(['description', 'imageUrl']);
const IGNORED_COLUMNS  = new Set(['sku', 'version', 'compatiblewith']);
const COLUMN_BY_HEADER = new Map(CATALOG_COLUMNS.map((c) => [c.toLowerCase(), c]));

const CSV_EXPORT_DELIMITER = ';';
const UTF8_BOM = '﻿';

// ─── Header mapping ──────────────────────────────────────────────────────────

/** Maps header cells to canonical columns; index = position in the row. */
function mapHeaders(headers: string[]): (CatalogColumn | null)[] {
  const errors: { field: string; reason: string }[] = [];
  const seen = new Set<CatalogColumn>();

  const mapping = headers.map((raw) => {
    const header = raw.trim();
    const key = header.toLowerCase();
    if (!header || IGNORED_COLUMNS.has(key)) return null;
    const column = COLUMN_BY_HEADER.get(key);
    if (!column) {
      errors.push({ field: 'header', reason: `unknown column "${header}"` });
      return null;
    }
    if (seen.has(column)) {
      errors.push({ field: 'header', reason: `duplicate column "${header}"` });
      return null;
    }
    seen.add(column);
    return column;
  });

  for (const column of CATALOG_COLUMNS) {
    if (!seen.has(column) && !OPTIONAL_COLUMNS.has(column)) {
      errors.push({ field: 'header', reason: `missing column "${column}"` });
    }
  }

  if (errors.length > 0) throw new ValidationError('Invalid catalog file header', errors);
  return mapping;
}

function toRawRow(rowNumber: number, cells: CatalogCellValue[], mapping: (CatalogColumn | null)[]): RawCatalogRow {
  const values: RawCatalogRow['values'] = {};
  mapping.forEach((column, index) => {
    if (column) values[column] = cells[index] ?? null;
  });
  return { rowNumber, values };
}

// ─── CSV ─────────────────────────────────────────────────────────────────────

/** Picks the delimiter that occurs more often (outside quotes) in the header line. */
function detectDelimiter(text: string): ',' | ';' {
  let commas = 0;
  let semicolons = 0;
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    else if (!inQuotes && ch === ',') commas += 1;
    else if (!inQuotes && ch === ';') semicolons += 1;
  }
  return semicolons > commas ? ';' : ',';
}

/** RFC 4180 parser: quoted fields, doubled quotes, delimiters/newlines inside quotes. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (inQuotes) throw new InvalidFileError('Malformed CSV: unterminated quoted field');
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

function parseCsvFile(file: Buffer): RawCatalogRow[] {
  const text = file.toString('utf-8').replace(/^﻿/, '');
  if (!text.trim()) throw new InvalidFileError('File is empty');

  const [headers, ...records] = parseCsv(text, detectDelimiter(text));
  const mapping = mapHeaders(headers);
  return records.map((cells, index) => toRawRow(index + 2, cells, mapping));
}

function csvField(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function serializeCsv(components: Component[]): Buffer {
  const lines = components.map((c) =>
    CATALOG_COLUMNS.map((column) => {
      switch (column) {
        case 'price':    return (c.price / 100).toFixed(2).replace('.', ',');
        case 'widthMm':  return String(c.dimensions.widthMm);
        case 'heightMm': return String(c.dimensions.heightMm);
        case 'depthMm':  return String(c.dimensions.depthMm);
        default:         return csvField(String(c[column]));
      }
    }).join(CSV_EXPORT_DELIMITER),
  );
  return Buffer.from(UTF8_BOM + [CATALOG_COLUMNS.join(CSV_EXPORT_DELIMITER), ...lines].join('\r\n') + '\r\n', 'utf-8');
}

// ─── XLSX ────────────────────────────────────────────────────────────────────

/** Flattens exceljs cell values (formulas, rich text, hyperlinks) to primitives. */
function cellToValue(value: ExcelJS.CellValue): CatalogCellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if ('result' in value)   return cellToValue((value.result ?? null) as ExcelJS.CellValue);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  if ('text' in value)     return String(value.text);
  return null; // error cells and anything exotic
}

async function parseXlsxFile(file: Buffer): Promise<RawCatalogRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(file as unknown as ExcelJS.Buffer);
  } catch {
    throw new InvalidFileError('File is not a valid .xlsx workbook');
  }

  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount === 0) throw new InvalidFileError('File is empty');

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  for (let col = 1; col <= headerRow.cellCount; col += 1) {
    headers.push(String(cellToValue(headerRow.getCell(col).value) ?? ''));
  }
  const mapping = mapHeaders(headers);

  const rows: RawCatalogRow[] = [];
  // Only rows holding values: spreadsheets often carry one formatted empty row at
  // the very bottom (1048576), and visiting every row up to it exhausts the heap.
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cells = mapping.map((_, index) => cellToValue(row.getCell(index + 1).value));
    rows.push(toRawRow(rowNumber, cells, mapping));
  });
  return rows;
}

async function serializeXlsx(components: Component[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Catalogo', { views: [{ state: 'frozen', ySplit: 1 }] });

  sheet.columns = CATALOG_COLUMNS.map((column) => ({
    header: column,
    key:    column,
    width:  column === 'name' || column === 'description' || column === 'imageUrl' ? 40 : 14,
    style:  column === 'price' ? { numFmt: '0.00' } : {},
  }));
  sheet.getRow(1).font = { bold: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: CATALOG_COLUMNS.length } };

  for (const c of components) {
    sheet.addRow({
      category:    c.category,
      Type:        c.Type,
      name:        c.name,
      description: c.description,
      price:       c.price / 100,
      isAvailable: c.isAvailable,
      widthMm:     c.dimensions.widthMm,
      heightMm:    c.dimensions.heightMm,
      depthMm:     c.dimensions.depthMm,
      imageUrl:    c.imageUrl,
    });
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// ─── Codec ───────────────────────────────────────────────────────────────────

export class ExcelJsCatalogCodec implements CatalogFileCodec {
  async parse(file: Buffer, format: CatalogFileFormat): Promise<RawCatalogRow[]> {
    return format === 'xlsx' ? parseXlsxFile(file) : parseCsvFile(file);
  }

  async serialize(components: Component[], format: CatalogFileFormat): Promise<Buffer> {
    return format === 'xlsx' ? serializeXlsx(components) : serializeCsv(components);
  }
}
