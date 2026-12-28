/** Read-only state derived from the selected configuration: progress, permissions, geometry, totals. */
import { computed, type Ref } from 'vue';
import type { ConfigurationDto } from '@/types/cad';
import type { useCadCatalog } from '@/composables/useCadCatalog';
import { computeAssemblyGeometry } from '@/utils/cadAssembly';
import { resolveShelfRoles, type ShelfRole } from '@/utils/shelfRoleResolver';

type Catalog = ReturnType<typeof useCadCatalog>;

export function useCadDesignState(
  selected: Ref<ConfigurationDto | null>,
  shelfWidthsDraft: Ref<number[]>,
  { depthRequired, availableTerminalHeights }: Pick<Catalog, 'depthRequired' | 'availableTerminalHeights'>,
) {
  const currentStepIndex = computed(() => {
    if (!selected.value) return 0;
    switch (selected.value.status) {
      case 'DRAFT':
        return 0;
      case 'CATEGORY_SELECTED':
        return 1;
      case 'COLUMNS_DEFINED':
        return 2;
      case 'DESIGN_IN_PROGRESS':
        return 2;
      case 'READY_FOR_FINALIZE':
        return 3;
      case 'FINALIZED':
        return 4;
      default:
        return 0;
    }
  });

  const canFinalize = computed(() => selected.value?.status === 'READY_FOR_FINALIZE');
  const canEditCategory = computed(() => selected.value && selected.value.status !== 'FINALIZED');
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

  /** True once category (and depth, when the category requires one) is picked — mirrors depthRequired's "appear only when reachable" pattern for the columns step. */
  const columnsReachable = computed(() => {
    if (!selected.value?.category) return false;
    return !depthRequired.value || selected.value.depthMm != null;
  });
  /** True once a column plan is actually saved — the design and terminal steps only make sense against real spines, not the pre-save draft widths. */
  const designReachable = computed(() => !!selected.value?.columnPlan);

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

  /** Realistic 2D assembly geometry (feet/uprights/terminals/shelves) for the schema panel. */
  const assembly = computed(() =>
    computeAssemblyGeometry(
      selected.value?.columnPlan,
      selected.value?.columnDesigns,
      selected.value?.terminalSelections,
      availableTerminalHeights.value[0] ?? null,
    ),
  );

  return {
    currentStepIndex,
    canFinalize,
    canEditCategory,
    canEditDepth,
    canEditColumns,
    canEditDesign,
    columnsReachable,
    designReachable,
    totalPrice,
    spines,
    isQuadro,
    shelfRoleFor,
    canvasColumns,
    assembly,
  };
}
