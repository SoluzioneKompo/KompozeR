/** Read-only state derived from the selected configuration: permissions, geometry, hints, totals. */
import { computed, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ColumnPlan, ConfigurationDto } from '@/types/cad';
import type { useCadCatalog } from '@/composables/useCadCatalog';
import { computeAssemblyGeometry } from '@/utils/cadAssembly';
import { resolveShelfRoles, type ShelfRole } from '@/utils/shelfRoleResolver';

/** Why nothing can be placed in an empty column, and what unblocks it. */
export type BlockedColumnHint = { kind: 'fillNeighbour'; columnNumber: number } | { kind: 'incompatibleNeighbour' };

type Catalog = ReturnType<typeof useCadCatalog>;

export function useCadDesignState(
  selected: Ref<ConfigurationDto | null>,
  shelfWidthsDraft: Ref<number[]>,
  {
    depthRequired,
    availableTerminalHeights,
    availableUprightHeights,
  }: Pick<Catalog, 'depthRequired' | 'availableTerminalHeights' | 'availableUprightHeights'>,
) {
  const { t } = useI18n();

  const canEditCategory = computed(() => !!selected.value && selected.value.status !== 'FINALIZED');
  const canEditDepth = computed(() => !!selected.value && !!selected.value.category && selected.value.status !== 'FINALIZED');
  const canEditColumns = computed(() => {
    if (!selected.value) return false;
    const statusOk =
      selected.value.status === 'CATEGORY_SELECTED' ||
      selected.value.status === 'COLUMNS_DEFINED' ||
      selected.value.status === 'DESIGN_IN_PROGRESS' ||
      selected.value.status === 'READY_FOR_FINALIZE';
    if (!statusOk) return false;
    // Depth (when the category offers one) must be picked before column widths.
    if (depthRequired.value && selected.value.depthMm == null) return false;
    return true;
  });
  const canEditDesign = computed(() => {
    if (!selected.value) return false;
    return (
      selected.value.status === 'COLUMNS_DEFINED' ||
      selected.value.status === 'DESIGN_IN_PROGRESS' ||
      selected.value.status === 'READY_FOR_FINALIZE'
    );
  });

  const totalPrice = computed(() => {
    const bom = selected.value?.bom ?? [];
    return bom.reduce((sum, item) => {
      const unit = item.unitPrice ?? (item.unitPriceCents ? item.unitPriceCents / 100 : 0);
      return sum + unit * item.quantity;
    }, 0);
  });

  const orderedColumns = computed(() => {
    const plan = selected.value?.columnPlan;
    if (!plan) {
      return shelfWidthsDraft.value.map((width, index) => ({ index, shelfWidthMm: width }));
    }
    return plan.columns.slice().sort((a, b) => a.index - b.index);
  });

  /**
   * One entry per spine (columnCount + 1): the outer two are owned by a single
   * outer column, inner ones sit between two adjacent columns and are shared —
   * mirrors backend `SpineModel.buildSpines` indexing.
   */
  const spines = computed(() => {
    const cols = orderedColumns.value;
    if (cols.length === 0) {
      return [];
    }

    return Array.from({ length: cols.length + 1 }, (_, spineIndex) => ({
      spineIndex,
      leftColumnNumber: spineIndex > 0 ? spineIndex : null,
      rightColumnNumber: spineIndex < cols.length ? spineIndex + 1 : null,
    }));
  });

  const designByColumn = computed(() => {
    const map = new Map<number, { levelsMm: number[]; shelfThicknessMm: number }>();
    for (const design of selected.value?.columnDesigns ?? []) {
      map.set(design.columnIndex, {
        levelsMm: [...design.levelsMm].sort((a, b) => a - b),
        shelfThicknessMm: design.shelfThicknessMm,
      });
    }
    return map;
  });

  /** True when the selected configuration uses QUADRO logic (BORDO/INTERMEDIO shelves possible). */
  const isQuadro = computed(() => selected.value?.category === 'QUADRO');

  /**
   * QUADRO shelf role per (column, level): a level shared with index-adjacent
   * columns becomes BORDO (cluster of 2) or BORDO/INTERMEDIO (cluster of 3+); a
   * level not shared by any neighbor stays NORMALE (plain RIPIANO). The same
   * column can therefore have different roles on different levels.
   */
  const shelfRolesByColumn = computed((): Map<number, Map<number, ShelfRole>> => {
    const plan = selected.value?.columnPlan;
    if (!plan || !isQuadro.value) return new Map();
    const sorted = plan.columns.slice().sort((a, b) => a.index - b.index);
    const levelsByPosition = sorted.map((col) => ({
      levelsMm: designByColumn.value.get(col.index)?.levelsMm ?? [],
    }));
    const rolesByPosition = resolveShelfRoles(levelsByPosition);
    const result = new Map<number, Map<number, ShelfRole>>();
    sorted.forEach((col, position) => {
      result.set(col.index, rolesByPosition.get(position) ?? new Map());
    });
    return result;
  });

  function shelfRoleFor(columnIndex: number, levelMm: number): ShelfRole {
    return shelfRolesByColumn.value.get(columnIndex)?.get(levelMm) ?? 'NORMALE';
  }

  const canvasColumns = computed(() => {
    return orderedColumns.value.map((column) => {
      const design = designByColumn.value.get(column.index);
      return { ...column, levels: design?.levelsMm ?? [] };
    });
  });

  /** Columns as proposed before the first save, so that the drawing starts with the columns step. */
  const draftPlan = computed((): ColumnPlan => ({
    columnCount: orderedColumns.value.length,
    columns: orderedColumns.value.map(({ index, shelfWidthMm }) => ({ index, shelfWidthMm })),
  }));

  /** Empty columns between two filled ones (1-based). Mirrors the backend's ColumnContinuity rule. */
  const gapColumnNumbers = computed(() => {
    const filled = canvasColumns.value.map((column) => column.levels.length > 0);
    const first = filled.indexOf(true);
    const last = filled.lastIndexOf(true);
    return filled.flatMap((isFilled, position) => (!isFilled && position > first && position < last ? [position + 1] : []));
  });

  const canFinalize = computed(
    () => selected.value?.status === 'READY_FOR_FINALIZE' && gapColumnNumbers.value.length === 0,
  );

  /** What is still missing before the unit can be finalized; empty when nothing is. */
  const finalizeHint = computed(() => {
    if (canFinalize.value || selected.value?.status === 'FINALIZED') return '';
    if (gapColumnNumbers.value.length > 0) {
      return t('cad.finalizeStep.gapHint', { columns: gapColumnNumbers.value.join(', ') }, gapColumnNumbers.value.length);
    }
    return canvasColumns.value.some((column) => column.levels.length > 0)
      ? t('cad.finalizeStep.incompleteHint')
      : t('cad.finalizeStep.emptyHint');
  });

  /**
   * Explains an empty column with no available height. Its first shelf hangs on
   * the neighbours' uprights: with an empty column still beside it, filling that
   * one first makes room for a bridge; otherwise the neighbour's foot is too low.
   */
  function blockedHintFor(columnIndex: number): BlockedColumnHint | null {
    const columns = canvasColumns.value;
    const position = columns.findIndex((column) => column.index === columnIndex);
    if (position === -1 || columns[position].levels.length > 0) return null;
    const emptyNeighbour = [position + 1, position - 1].find((other) => columns[other]?.levels.length === 0);
    return emptyNeighbour == null
      ? { kind: 'incompatibleNeighbour' }
      : { kind: 'fillNeighbour', columnNumber: emptyNeighbour + 1 };
  }

  /** Realistic 2D assembly geometry (feet/uprights/terminals/shelves) for the schema panel. */
  const assembly = computed(() =>
    computeAssemblyGeometry(
      selected.value?.category ?? null,
      selected.value?.columnPlan ?? (canEditColumns.value ? draftPlan.value : null),
      selected.value?.columnDesigns,
      selected.value?.terminalSelections,
      availableTerminalHeights.value[0] ?? null,
      availableUprightHeights.value,
    ),
  );

  return {
    canFinalize,
    finalizeHint,
    blockedHintFor,
    canEditCategory,
    canEditDepth,
    canEditColumns,
    canEditDesign,
    totalPrice,
    spines,
    shelfRoleFor,
    canvasColumns,
    assembly,
  };
}
