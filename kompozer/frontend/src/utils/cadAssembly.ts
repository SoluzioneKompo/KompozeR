/**
 * Derives the front view of the assembly (feet, uprights, terminals, shelves),
 * shared by the 3D scene, the flat drawing and the order PDF,
 * purely from already-validated client-side data (columnPlan + columnDesigns).
 *
 * No backend call needed: every segment height here was already accepted by
 * the backend's SpineModel validation, so it necessarily matches a real
 * catalog piece height. Mirrors the backend's buildSpines shared-spine model
 * (kompozer/backend/cadService/src/domain/services/SpineModel.ts) so posts at
 * column boundaries are shared between adjacent columns, exactly like the
 * physical assembly.
 */
import type { Category, ColumnDesign, ColumnPlan, TerminalSelection } from '@/types/cad';
import { splitIntoUprights } from '@/utils/uprightStack';
import { resolveShelfRoles, type ShelfRole } from '@/utils/shelfRoleResolver';

export const SHELF_THICKNESS_MM = 20;

export interface JointSpec {
  /** Width of a post seen from the front. */
  postWidthMm: number;
  /**
   * How much two neighbouring shelves overlap on the post they share: each one
   * after the first adds its length minus this to the total width. The post
   * stands in the middle of the overlap.
   */
  overlapMm: number;
}

/** The only place to change if a line turns out to be joined differently. */
export const JOINTS: Record<Category, JointSpec> = {
  TONDO: { postWidthMm: 30, overlapMm: 30 },
  QUADRO: { postWidthMm: 30, overlapMm: 30 },
  KUBE: { postWidthMm: 18, overlapMm: 18 },
};

export type AssemblyPieceKind = 'foot' | 'upright' | 'terminal' | 'shelf';

export interface AssemblyPiece {
  kind: AssemblyPieceKind;
  xMm: number;
  widthMm: number;
  bottomMm: number;
  topMm: number;
  /** Only set for 'shelf' pieces — NORMALE unless the level is shared with an adjacent column (QUADRO). */
  role?: ShelfRole;
  /** Only set for 'shelf' pieces: real length, also when drawn trimmed against a neighbour at the same level. */
  lengthMm?: number;
  /** Only set for 'upright' pieces: stands directly on another upright, with no shelf in between (KUBE). */
  isStacked?: boolean;
}

type PostSegment = Pick<AssemblyPiece, 'kind' | 'bottomMm' | 'topMm' | 'isStacked'>;

export interface AssemblyGeometry {
  totalWidthMm: number;
  totalHeightMm: number;
  postWidthMm: number;
  pieces: AssemblyPiece[];
  /** Space between the two posts of each column. Center x (mm) and width (mm) per column. */
  columnLabels: Array<{ index: number; centerXMm: number; widthMm: number; shelfWidthMm: number; isEmpty: boolean }>;
  /** Left edge (mm) of each post line, columnCount + 1 entries. */
  spineLeftXMm: number[];
}

function resolveAdjacentPositions(spineIndex: number, columnCount: number): number[] {
  if (columnCount === 0) return [];
  if (spineIndex === 0) return [0];
  if (spineIndex === columnCount) return [columnCount - 1];
  return [spineIndex - 1, spineIndex];
}

function buildPostSegments(
  levelsMm: number[],
  terminalHeightMm: number | null,
  stackableHeightsMm: readonly number[],
): PostSegment[] {
  if (levelsMm.length === 0) return [];

  const segments: PostSegment[] = [
    { kind: 'foot', bottomMm: 0, topMm: levelsMm[0] },
  ];

  for (let i = 1; i < levelsMm.length; i += 1) {
    let bottomMm = levelsMm[i - 1] + SHELF_THICKNESS_MM;
    const gapMm = levelsMm[i] - bottomMm;
    (splitIntoUprights(gapMm, stackableHeightsMm) ?? [gapMm]).forEach((heightMm, position) => {
      segments.push({ kind: 'upright', bottomMm, topMm: bottomMm + heightMm, isStacked: position > 0 });
      bottomMm += heightMm;
    });
  }

  // No persisted selection and no catalog height to fall back to (e.g. category
  // has no TERMINALE items yet): draw no terminal cap rather than a fake size.
  if (terminalHeightMm != null) {
    const capBottom = levelsMm[levelsMm.length - 1] + SHELF_THICKNESS_MM;
    segments.push({ kind: 'terminal', bottomMm: capBottom, topMm: capBottom + terminalHeightMm });
  }

  return segments;
}

export function computeAssemblyGeometry(
  category: Category | null,
  columnPlan: ColumnPlan | null | undefined,
  columnDesigns: ColumnDesign[] | undefined,
  terminalSelections: TerminalSelection[] | undefined = [],
  /** Height (mm) drawn for a spine with no persisted selection — the smallest TERMINALE actually in the catalog for this category, or null if none exists. */
  fallbackTerminalHeightMm: number | null = null,
  /** Upright heights (mm) available: KUBE stacks them to fill taller gaps, and each one is a piece of its own. */
  uprightHeightsMm: readonly number[] = [],
): AssemblyGeometry {
  const { postWidthMm, overlapMm } = JOINTS[category ?? 'TONDO'];
  const terminalHeightBySpineIndex = new Map(
    terminalSelections.map((selection) => [selection.spineIndex, selection.heightMm]),
  );
  const columns = columnPlan?.columns ?? [];
  if (columns.length === 0) {
    return { totalWidthMm: 1, totalHeightMm: 1, postWidthMm, pieces: [], columnLabels: [], spineLeftXMm: [] };
  }

  const sortedColumns = [...columns].sort((a, b) => a.index - b.index);
  const columnCount = sortedColumns.length;
  const designByIndex = new Map((columnDesigns ?? []).map((design) => [design.columnIndex, design]));

  const columnLevelsByPosition: number[][] = sortedColumns.map((column) => {
    const design = designByIndex.get(column.index);
    return design ? [...design.levelsMm].sort((a, b) => a - b) : [];
  });

  // x layout: shelves rest on their posts, and neighbours overlap on the shared one.
  const postInsetMm = (overlapMm - postWidthMm) / 2;
  const shelfX: Array<{ left: number; right: number }> = [];
  for (const column of sortedColumns) {
    const left = shelfX.length === 0 ? 0 : shelfX[shelfX.length - 1].right - overlapMm;
    shelfX.push({ left, right: left + column.shelfWidthMm });
  }
  const totalWidthMm = shelfX[columnCount - 1].right;
  const spineLeftX = [
    ...shelfX.map(({ left }) => left + postInsetMm),
    totalWidthMm - postInsetMm - postWidthMm,
  ];

  const pieces: AssemblyPiece[] = [];
  let totalHeightMm = 1;

  for (let spineIndex = 0; spineIndex <= columnCount; spineIndex += 1) {
    const positions = resolveAdjacentPositions(spineIndex, columnCount);
    const merged = Array.from(new Set(positions.flatMap((position) => columnLevelsByPosition[position]))).sort(
      (a, b) => a - b,
    );
    const terminalHeightMm = terminalHeightBySpineIndex.get(spineIndex) ?? fallbackTerminalHeightMm;
    const segments = buildPostSegments(merged, terminalHeightMm, category === 'KUBE' ? uprightHeightsMm : []);
    const xLeft = spineLeftX[spineIndex];
    for (const segment of segments) {
      pieces.push({ ...segment, xMm: xLeft, widthMm: postWidthMm });
      totalHeightMm = Math.max(totalHeightMm, segment.topMm);
    }
  }

  const rolesByPosition = resolveShelfRoles(columnLevelsByPosition.map((levelsMm) => ({ levelsMm })));

  const columnLabels: AssemblyGeometry['columnLabels'] = [];
  sortedColumns.forEach((column, position) => {
    const levels = columnLevelsByPosition[position];
    for (const level of levels) {
      const role = rolesByPosition.get(position)?.get(level) ?? 'NORMALE';
      // Neighbours at the same level (QUADRO) meet halfway on the shared post.
      const left = shelfX[position].left + (columnLevelsByPosition[position - 1]?.includes(level) ? overlapMm / 2 : 0);
      const right = shelfX[position].right - (columnLevelsByPosition[position + 1]?.includes(level) ? overlapMm / 2 : 0);
      pieces.push({
        kind: 'shelf',
        xMm: left,
        widthMm: right - left,
        bottomMm: level,
        topMm: level + SHELF_THICKNESS_MM,
        role,
        lengthMm: column.shelfWidthMm,
      });
    }
    const innerLeft = spineLeftX[position] + postWidthMm;
    const innerRight = spineLeftX[position + 1];
    columnLabels.push({
      index: column.index,
      centerXMm: (innerLeft + innerRight) / 2,
      widthMm: innerRight - innerLeft,
      shelfWidthMm: column.shelfWidthMm,
      isEmpty: levels.length === 0,
    });
  });

  return { totalWidthMm, totalHeightMm, postWidthMm, pieces, columnLabels, spineLeftXMm: spineLeftX };
}
