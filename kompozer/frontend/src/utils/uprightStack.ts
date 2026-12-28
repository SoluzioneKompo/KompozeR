/**
 * KUBE only: splits the gap between two shelves into the uprights stacked to fill it.
 *
 * Mirrors composeUprightBreakdown in the backend's SpineModel
 * (kompozer/backend/cadService/src/domain/services/SpineModel.ts), so that the
 * pieces drawn are the ones in the bill of materials. Keep in sync.
 */
const MAX_STACKED_UPRIGHTS = 3;

/** Fewest catalog heights adding up to `gapMm`, tallest first; null when no combination does. */
export function splitIntoUprights(gapMm: number, catalogHeightsMm: readonly number[]): number[] | null {
  const heights = [...new Set(catalogHeightsMm)].filter((height) => height > 0 && height <= gapMm).sort((a, b) => a - b);
  const best: Array<number[] | undefined> = [[]];

  for (let sum = 1; sum <= gapMm; sum += 1) {
    for (const height of heights) {
      if (height > sum) break;
      const rest = best[sum - height];
      if (!rest || rest.length + 1 > MAX_STACKED_UPRIGHTS) continue;
      if (!best[sum] || rest.length + 1 < best[sum]!.length) best[sum] = [...rest, height];
    }
  }

  return best[gapMm]?.sort((a, b) => b - a) ?? null;
}
