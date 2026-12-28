/** Editing workflow: step drafts, auto-save actions, and the confirmations required before losing a design. */
import { nextTick, ref, watch } from 'vue';
import type { Category, ColumnPlan, TerminalSelection } from '@/types/cad';
import type { useCad } from '@/composables/useCad';
import type { useCadCatalog } from '@/composables/useCadCatalog';
import type { useCadCollab } from '@/composables/useCadCollab';
import type { useCadNextOptions } from '@/composables/useCadNextOptions';
import { SHELF_THICKNESS_MM } from '@/utils/cadAssembly';

interface CadEditorDeps {
  cad: ReturnType<typeof useCad>;
  catalog: ReturnType<typeof useCadCatalog>;
  nextOptions: ReturnType<typeof useCadNextOptions>;
  broadcastCollabOperation: ReturnType<typeof useCadCollab>['broadcastCollabOperation'];
}

export function useCadEditor({ cad, catalog, nextOptions, broadcastCollabOperation }: CadEditorDeps) {
  const {
    selected,
    updateCategory,
    updateDepth,
    updateColumnPlan,
    updateDesign,
    addTopShelf,
    removeTopShelf,
    resetConfiguration,
  } = cad;
  const { availableShelfWidths, availableTerminalHeights } = catalog;
  const { selectedGapByColumn, effectiveOptions, refreshOptionsAround } = nextOptions;

  const columnCountDraft = ref(2);
  const shelfWidthsDraft = ref<number[]>([800, 800]);

  const categoryDraft = ref('');
  const depthDraft = ref<number | ''>('');

  const showResetConfirm = ref(false);
  const showResetFinalConfirm = ref(false);
  const showResetConfigConfirm = ref(false);
  const pendingCategory = ref<Category | null>(null);
  const pendingDepth = ref<number | null>(null);
  const pendingColumnPlan = ref<ColumnPlan | null>(null);
  const terminalHeightBySpine = ref<Record<number, number | null>>({});

  watch(selected, (value) => {
    if (!value) {
      return;
    }

    categoryDraft.value = value.category ?? '';
    depthDraft.value = value.depthMm ?? '';

    if (value.columnPlan) {
      columnCountDraft.value = value.columnPlan.columnCount;
      shelfWidthsDraft.value = value.columnPlan.columns
        .slice()
        .sort((a, b) => a.index - b.index)
        .map((column) => column.shelfWidthMm);
    }
  }, { immediate: true });

  watch(columnCountDraft, (count) => {
    const safeCount = Math.max(1, Math.min(8, count));
    if (safeCount !== count) {
      columnCountDraft.value = safeCount;
      return;
    }

    shelfWidthsDraft.value = Array.from(
      { length: safeCount },
      (_, index) => shelfWidthsDraft.value[index] ?? availableShelfWidths.value[0] ?? 800,
    );
  });

  watch(() => availableShelfWidths.value, (widths) => {
    if (widths.length === 0) {
      return;
    }

    shelfWidthsDraft.value = shelfWidthsDraft.value.map((width) =>
      widths.includes(width) ? width : widths[0],
    );
  });

  /** Rebuilds the per-spine terminal-height draft from persisted selections + catalog defaults. */
  watch(
    [() => selected.value?.terminalSelections, () => selected.value?.columnPlan?.columnCount, availableTerminalHeights],
    () => {
      const columnCount = selected.value?.columnPlan?.columnCount;
      if (!columnCount) {
        terminalHeightBySpine.value = {};
        return;
      }

      const selectionsByIndex = new Map(
        (selected.value?.terminalSelections ?? []).map((selection) => [selection.spineIndex, selection.heightMm]),
      );
      const defaultHeight = availableTerminalHeights.value[0] ?? null;

      const next: Record<number, number | null> = {};
      for (let spineIndex = 0; spineIndex <= columnCount; spineIndex += 1) {
        next[spineIndex] = selectionsByIndex.get(spineIndex) ?? defaultHeight;
      }
      terminalHeightBySpine.value = next;
    },
    { immediate: true },
  );

  /** Clamps and synchronizes the draft number of columns for plan editing. */
  function syncDraftLengths(nextCount: number): void {
    const safeCount = Math.max(1, Math.min(8, nextCount));
    columnCountDraft.value = safeCount;
  }

  /** Saves selected category, with reset confirmation when design already progressed. */
  async function saveCategory(value: string): Promise<void> {
    if (!selected.value || !value) {
      return;
    }

    const nextCategory = value as Category;
    if (nextCategory === selected.value.category) {
      return;
    }

    if (selected.value.status === 'FINALIZED') {
      return;
    }

    const requiresReset = ['COLUMNS_DEFINED', 'DESIGN_IN_PROGRESS', 'READY_FOR_FINALIZE'].includes(selected.value.status);
    if (requiresReset) {
      pendingCategory.value = nextCategory;
      showResetConfirm.value = true;
      return;
    }

    const baseVersion = selected.value.version;
    await updateCategory(nextCategory);
    await broadcastCollabOperation('category', nextCategory, baseVersion);
  }

  /** Saves currently selected category draft; triggered automatically on select change. */
  async function submitCategory(): Promise<void> {
    if (!categoryDraft.value) {
      return;
    }

    await saveCategory(categoryDraft.value);
  }

  /** Saves selected depth, with reset confirmation when design already progressed. */
  async function saveDepth(value: number): Promise<void> {
    if (!selected.value || !value) {
      return;
    }

    if (value === selected.value.depthMm) {
      return;
    }

    if (selected.value.status === 'FINALIZED') {
      return;
    }

    const requiresReset = selected.value.columnPlan != null || selected.value.columnDesigns.length > 0;
    if (requiresReset) {
      pendingDepth.value = value;
      showResetConfirm.value = true;
      return;
    }

    await updateDepth(value);
  }

  /** Saves currently selected depth draft; triggered automatically on select change. */
  async function submitDepth(): Promise<void> {
    if (depthDraft.value === '') {
      return;
    }

    await saveDepth(Number(depthDraft.value));
  }

  /** Advances reset confirmation flow to final irreversible confirmation. */
  async function confirmResetStepOne(): Promise<void> {
    showResetConfirm.value = false;
    showResetFinalConfirm.value = true;
  }

  /** Applies pending reset changes for category or column-plan updates. */
  async function confirmResetStepTwo(): Promise<void> {
    showResetFinalConfirm.value = false;

    if (pendingCategory.value) {
      const baseVersion = selected.value?.version ?? 1;
      await updateCategory(pendingCategory.value);
      await broadcastCollabOperation('category', pendingCategory.value, baseVersion);
      pendingCategory.value = null;
      return;
    }

    if (pendingDepth.value != null) {
      const depth = pendingDepth.value;
      pendingDepth.value = null;
      await updateDepth(depth);
      return;
    }

    if (pendingColumnPlan.value) {
      const plan = pendingColumnPlan.value;
      pendingColumnPlan.value = null;
      await applyColumnPlan(plan);
    }
  }

  /** Aborts reset flow and restores drafts from persisted configuration state. */
  function cancelReset(): void {
    showResetConfirm.value = false;
    showResetFinalConfirm.value = false;
    pendingCategory.value = null;
    pendingDepth.value = null;
    pendingColumnPlan.value = null;
  }

  /** Persists a column plan and broadcasts the change to any active collab session. */
  async function applyColumnPlan(columnPlan: ColumnPlan): Promise<void> {
    if (!selected.value) {
      return;
    }

    const baseVersion = selected.value.version;
    await updateColumnPlan(columnPlan);
    await broadcastCollabOperation('columnPlan', columnPlan, baseVersion);
  }

  /**
   * Saves current column count and shelf width draft as column plan; triggered
   * automatically on change. Redoing the plan after a design already exists
   * discards that design, so it goes through the same two-step reset confirm
   * used for category changes.
   */
  async function saveColumnPlan(): Promise<void> {
    if (!selected.value) {
      return;
    }

    const columnPlan: ColumnPlan = {
      columnCount: columnCountDraft.value,
      columns: shelfWidthsDraft.value.map((shelfWidthMm, index) => ({ index, shelfWidthMm })),
    };

    if (selected.value.columnDesigns.length > 0) {
      pendingColumnPlan.value = columnPlan;
      showResetConfirm.value = true;
      return;
    }

    await applyColumnPlan(columnPlan);
  }

  /** Adjusts the column-count draft, waits for the width-array resize, then auto-saves. */
  async function onColumnCountChange(value: number): Promise<void> {
    syncDraftLengths(value);
    await nextTick();
    await saveColumnPlan();
  }

  /** Explicit "reset configuration" button: clears columns/design, keeps the category. */
  function requestConfigReset(): void {
    if (!selected.value) {
      return;
    }
    showResetConfigConfirm.value = true;
  }

  async function confirmConfigReset(): Promise<void> {
    showResetConfigConfirm.value = false;
    await resetConfiguration();
  }

  function cancelConfigReset(): void {
    showResetConfigConfirm.value = false;
  }

  /** Adds a top shelf using selected or first allowed gap for the target column. */
  async function addShelf(columnIndex: number): Promise<void> {
    if (!selected.value) {
      return;
    }

    const baseVersion = selected.value.version;
    const gap = selectedGapByColumn.value[columnIndex] ?? effectiveOptions(columnIndex).find((o) => o.allowed)?.heightMm ?? null;
    if (!gap) {
      return;
    }
    selectedGapByColumn.value = {
      ...selectedGapByColumn.value,
      [columnIndex]: gap,
    };

    await addTopShelf(columnIndex, gap, SHELF_THICKNESS_MM);
    if (selected.value) {
      await broadcastCollabOperation('columnDesigns', selected.value.columnDesigns, baseVersion);
    }
    await refreshOptionsAround(columnIndex);
  }

  /** Removes top shelf from a column and refreshes dependent options. */
  async function removeShelf(columnIndex: number): Promise<void> {
    if (!selected.value) {
      return;
    }

    const baseVersion = selected.value.version;

    await removeTopShelf(columnIndex, SHELF_THICKNESS_MM);
    if (selected.value) {
      await broadcastCollabOperation('columnDesigns', selected.value.columnDesigns, baseVersion);
    }
    await refreshOptionsAround(columnIndex);
  }

  /** Persists the chosen terminal height for one spine; auto-saves on selection. */
  async function saveTerminalSelection(spineIndex: number, heightMm: number): Promise<void> {
    if (!selected.value?.columnPlan) {
      return;
    }

    terminalHeightBySpine.value = { ...terminalHeightBySpine.value, [spineIndex]: heightMm };

    const baseVersion = selected.value.version;
    const terminalSelections: TerminalSelection[] = Object.entries(terminalHeightBySpine.value)
      .filter((entry): entry is [string, number] => entry[1] != null)
      .map(([index, height]) => ({ spineIndex: Number(index), heightMm: height }));

    await updateDesign(selected.value.columnDesigns, terminalSelections);
    if (selected.value) {
      await broadcastCollabOperation('columnDesigns', selected.value.columnDesigns, baseVersion);
    }
  }

  return {
    categoryDraft,
    depthDraft,
    columnCountDraft,
    shelfWidthsDraft,
    terminalHeightBySpine,
    showResetConfirm,
    showResetFinalConfirm,
    showResetConfigConfirm,
    submitCategory,
    submitDepth,
    onColumnCountChange,
    saveColumnPlan,
    saveTerminalSelection,
    addShelf,
    removeShelf,
    confirmResetStepOne,
    confirmResetStepTwo,
    cancelReset,
    requestConfigReset,
    confirmConfigReset,
    cancelConfigReset,
  };
}
