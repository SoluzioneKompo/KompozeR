/** Next-level options per column: fetching, refresh after edits, and the gap currently picked. */
import { ref, watch } from 'vue';
import type { NextOption } from '@/types/cad';
import type { useCad } from '@/composables/useCad';

type Cad = ReturnType<typeof useCad>;

export function useCadNextOptions(
  cad: Pick<Cad, 'selected' | 'nextOptionsByColumn' | 'fetchNextOptions' | 'setNextOptions'>,
) {
  const { selected, nextOptionsByColumn, fetchNextOptions, setNextOptions } = cad;

  const selectedGapByColumn = ref<Record<number, number | null>>({});

  /** Returns raw next-step options for a given column index. */
  function getOptions(columnIndex: number): NextOption[] {
    return nextOptionsByColumn.value[columnIndex] ?? [];
  }

  /** Returns only the currently usable (allowed) options for a column — blocked choices are hidden, not shown disabled. */
  function effectiveOptions(columnIndex: number): NextOption[] {
    return getOptions(columnIndex).filter((option) => option.allowed);
  }

  /** True when the column offers at least one neighbor-anchored bridge option. */
  function hasBridgeOption(columnIndex: number): boolean {
    return effectiveOptions(columnIndex).some((option) => option.kind === 'bridge');
  }

  /** Fetches and stores next options for a column, selecting default allowed gap. */
  async function openNextOptions(columnIndex: number): Promise<void> {
    const options = await fetchNextOptions(columnIndex);
    setNextOptions(columnIndex, options);
    selectedGapByColumn.value = {
      ...selectedGapByColumn.value,
      [columnIndex]: options.find((option) => option.allowed)?.heightMm ?? null,
    };
  }

  /** Refreshes option sets for current column and adjacent impacted columns. */
  async function refreshOptionsAround(columnIndex: number): Promise<void> {
    const planIndexes = new Set(
      selected.value?.columnPlan?.columns.map((column) => column.index) ?? [],
    );
    const targets = [columnIndex - 1, columnIndex, columnIndex + 1];
    const valid = targets.filter(
      (index, pos, arr) => index >= 0 && planIndexes.has(index) && arr.indexOf(index) === pos,
    );
    await Promise.all(valid.map((index) => openNextOptions(index)));
  }

  async function refreshAllNextOptions(): Promise<void> {
    const planIndexes = selected.value?.columnPlan?.columns.map((column) => column.index) ?? [];
    await Promise.all(planIndexes.map((columnIndex) => openNextOptions(columnIndex)));
  }

  /** Reloads every column's options when a configuration becomes designable or its column count changes. */
  watch(
    () => [selected.value?.id, selected.value?.status, selected.value?.columnPlan?.columns.length] as const,
    ([, status]) => {
      if (status !== 'COLUMNS_DEFINED' && status !== 'DESIGN_IN_PROGRESS' && status !== 'READY_FOR_FINALIZE') {
        return;
      }

      void refreshAllNextOptions();
    },
    { immediate: true },
  );

  return {
    selectedGapByColumn,
    effectiveOptions,
    hasBridgeOption,
    refreshAllNextOptions,
    refreshOptionsAround,
  };
}
