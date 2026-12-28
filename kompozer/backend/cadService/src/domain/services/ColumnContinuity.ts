import { ColumnDesign, ColumnPlan } from '../entities/Configuration';

/**
 * Returns the indexes of empty columns enclosed between two filled ones.
 *
 * Columns are joined through the uprights they share, so an empty column in the
 * middle splits the unit into two shelving units that do not connect. Empty
 * columns at either end are harmless: the unit is simply narrower.
 */
export function findGapColumnIndexes(
  columnPlan: ColumnPlan | null,
  columnDesigns: readonly ColumnDesign[],
): number[] {
  const filled = new Set(
    columnDesigns.filter((design) => design.levelsMm.length > 0).map((design) => design.columnIndex),
  );
  const ordered = (columnPlan?.columns ?? []).map((column) => column.index).sort((a, b) => a - b);
  const first = ordered.findIndex((index) => filled.has(index));
  const last = ordered.length - 1 - [...ordered].reverse().findIndex((index) => filled.has(index));

  if (first === -1) {
    return [];
  }

  return ordered.slice(first, last + 1).filter((index) => !filled.has(index));
}
