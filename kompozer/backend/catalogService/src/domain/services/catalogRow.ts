/**
 * Validates and normalizes one row of the catalog import file.
 *
 * The file is meant to be edited by hand in Excel, so parsing is lenient on
 * form but strict on meaning:
 * - category/Type are case-insensitive;
 * - price is in euro with at most 2 decimals, "." or "," as decimal separator
 *   ("19.90", "19,90", "19" or a numeric cell), converted to integer cents;
 * - isAvailable accepts true/false, 1/0, si/sì/no, vero/falso, yes/no;
 * - dimensions are non-negative integer millimeters.
 *
 * Every problem in the row is collected (not just the first), with field
 * names shaped as "row <n>.<column>" so the admin can find the cell.
 */
import { ComponentCategory } from '../entities/ComponentCategory';
import { ComponentType }     from '../entities/ComponentType';
import { Dimensions }        from '../entities/Dimensions';
import { CatalogCellValue, CatalogColumn, RawCatalogRow } from '../ports/CatalogFileCodec';

export interface CatalogRowInput {
  rowNumber:   number;
  category:    ComponentCategory;
  Type:        ComponentType;
  name:        string;
  description: string;
  price:       number;   // euro cents, integer >= 0
  isAvailable: boolean;
  imageUrl:    string;
  dimensions:  Dimensions;
}

export interface RowError {
  field:  string;
  reason: string;
}

export type CatalogRowResult =
  | { ok: true;  value: CatalogRowInput }
  | { ok: false; errors: RowError[] };

const TRUE_VALUES  = new Set(['true', '1', 'si', 'sì', 'vero', 'yes', 'y', 's']);
const FALSE_VALUES = new Set(['false', '0', 'no', 'falso', 'n']);
const EURO_PATTERN = /^\d+(\.\d{1,2})?$/;

function asText(value: CatalogCellValue | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parseEnum<T extends string>(value: CatalogCellValue | undefined, allowed: readonly T[]): T | undefined {
  const text = asText(value).toUpperCase();
  return allowed.find((candidate) => candidate === text);
}

/** Parses an euro amount into integer cents; undefined when invalid. */
export function parseEuroToCents(value: CatalogCellValue | undefined): number | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return undefined;
    const cents = Math.round(value * 100);
    // Reject more than 2 decimals, tolerating binary float noise (19.9 * 100 = 1989.9999...).
    return Math.abs(value * 100 - cents) < 1e-6 ? cents : undefined;
  }
  const text = asText(value).replace(/\s/g, '').replace(',', '.');
  if (!EURO_PATTERN.test(text)) return undefined;
  const [units, decimals = ''] = text.split('.');
  return Number(units) * 100 + Number(decimals.padEnd(2, '0'));
}

function parseBoolean(value: CatalogCellValue | undefined): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : undefined;
  const text = asText(value).toLowerCase();
  if (TRUE_VALUES.has(text))  return true;
  if (FALSE_VALUES.has(text)) return false;
  return undefined;
}

function parseMillimeters(value: CatalogCellValue | undefined): number | undefined {
  const n = typeof value === 'number' ? value : asText(value) === '' ? NaN : Number(asText(value));
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}

/** True when every cell of the row is empty (such rows are skipped). */
export function isBlankRow(row: RawCatalogRow): boolean {
  return Object.values(row.values).every((v) => asText(v) === '');
}

export function parseCatalogRow(row: RawCatalogRow): CatalogRowResult {
  const errors: RowError[] = [];
  const v = row.values;
  const fail = (column: CatalogColumn, reason: string) =>
    errors.push({ field: `row ${row.rowNumber}.${column}`, reason });

  const category = parseEnum(v.category, Object.values(ComponentCategory));
  if (!category) fail('category', `must be one of ${Object.values(ComponentCategory).join(', ')}`);

  const Type = parseEnum(v.Type, Object.values(ComponentType));
  if (!Type) fail('Type', `must be one of ${Object.values(ComponentType).join(', ')}`);

  const name = asText(v.name);
  if (!name) fail('name', 'required');

  const price = parseEuroToCents(v.price);
  if (price === undefined) fail('price', 'must be a non-negative euro amount with at most 2 decimals (e.g. 19,90)');

  const isAvailable = parseBoolean(v.isAvailable);
  if (isAvailable === undefined) fail('isAvailable', 'must be true/false (also 1/0, si/no)');

  const widthMm  = parseMillimeters(v.widthMm);
  const heightMm = parseMillimeters(v.heightMm);
  const depthMm  = parseMillimeters(v.depthMm);
  if (widthMm  === undefined) fail('widthMm',  'must be a non-negative integer (mm)');
  if (heightMm === undefined) fail('heightMm', 'must be a non-negative integer (mm)');
  if (depthMm  === undefined) fail('depthMm',  'must be a non-negative integer (mm)');

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      rowNumber:   row.rowNumber,
      category:    category!,
      Type:        Type!,
      name,
      description: asText(v.description),
      price:       price!,
      isAvailable: isAvailable!,
      imageUrl:    asText(v.imageUrl),
      dimensions:  { widthMm: widthMm!, heightMm: heightMm!, depthMm: depthMm! },
    },
  };
}
