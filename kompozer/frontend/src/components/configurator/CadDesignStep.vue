<script setup lang="ts">
/** Step: shelf levels of the active column, added or removed from the top. */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { NextOption } from '@/types/cad';
import type { BlockedColumnHint } from '@/composables/useCadDesignState';
import { SHELF_THICKNESS_MM } from '@/utils/cadAssembly';
import { formatCm } from '@/utils/cadFormat';
import { typeLabel } from '@/utils/catalogGrouping';
import type { ShelfRole } from '@/utils/shelfRoleResolver';
import CadPills from '@/components/configurator/CadPills.vue';

const props = defineProps<{
  columns: Array<{ index: number; shelfWidthMm: number; levels: number[] }>;
  activeColumn: number;
  options: NextOption[];
  selectedGap: number | null;
  /** Set when the column is empty and nothing can be placed in it yet. */
  blockedHint: BlockedColumnHint | null;
  shelfRoleFor: (columnIndex: number, levelMm: number) => ShelfRole;
  /** The configuration can no longer be edited. */
  disabled: boolean;
  saving: boolean;
}>();
const emit = defineEmits<{
  'select-column': [columnIndex: number];
  'select-gap': [heightMm: number];
  add: [];
  remove: [];
}>();

const { t } = useI18n();

const levels = computed(() => props.columns.find((column) => column.index === props.activeColumn)?.levels ?? []);
/** Each shelf with the height of the piece below it, as chosen when adding it. */
const shelves = computed(() =>
  levels.value.map((level, i) => ({ level, gapMm: i === 0 ? level : level - levels.value[i - 1] - SHELF_THICKNESS_MM })),
);
const hasBridge = computed(() => props.options.some((option) => option.kind === 'bridge'));

function optionLabel(option: NextOption): string {
  const suffix =
    option.kind === 'bridge' ? t('cad.designStep.bridgeSuffix')
    : option.kind === 'stacked' ? t('cad.designStep.stackedSuffix')
    : '';
  return formatCm(option.heightMm) + suffix;
}
</script>

<template>
  <CadPills
    v-if="columns.length > 1"
    class="cad-pills--compact"
    :options="columns.map(({ index }) => ({ value: index, label: String(index + 1), title: t('cad.designStep.columnLabel', { n: index + 1 }) }))"
    :selected="activeColumn"
    :label="t('cad.columnsStep.chooseColumn')"
    @select="emit('select-column', $event)"
  />

  <ul v-if="levels.length > 0" class="cad-levels" :aria-label="t('cad.designStep.currentLevels')">
    <li v-for="{ level, gapMm } in shelves" :key="level">
      {{ formatCm(gapMm) }}
      <span v-if="shelfRoleFor(activeColumn, level) !== 'NORMALE'" class="cad-role">{{ t(`cad.designStep.role.${shelfRoleFor(activeColumn, level)}`) }}</span>
    </li>
  </ul>

  <template v-if="!disabled">
    <template v-if="options.length > 0">
      <p class="cad-label">
        {{ levels.length === 0
          ? t('cad.designStep.firstLevelLabel', { type: typeLabel('PIEDINO') })
          : t('cad.designStep.nextLevelLabel', { type: typeLabel('MONTANTE') }) }}
      </p>
      <CadPills
        :options="options.map((option) => ({ value: option.heightMm, label: optionLabel(option) }))"
        :selected="selectedGap"
        :label="t('cad.designStep.selectHeightAriaLabel', { n: activeColumn + 1 })"
        :disabled="saving"
        @select="emit('select-gap', $event)"
      />
      <p v-if="hasBridge" class="cad-hint">{{ t('cad.designStep.bridgeHint') }}</p>
    </template>
    <p v-else-if="blockedHint" class="cad-notice" role="status">
      {{ blockedHint.kind === 'fillNeighbour'
        ? t('cad.designStep.fillNeighbourFirst', { n: blockedHint.columnNumber })
        : t('cad.designStep.incompatibleNeighbour') }}
    </p>
    <p v-else class="cad-hint">{{ t('cad.designStep.noOptionsAvailable') }}</p>

    <div class="cad-actions">
      <button
        type="button"
        class="cad-button cad-button--primary"
        :aria-label="t('cad.designStep.addLevelAriaLabel', { n: activeColumn + 1 })"
        :disabled="saving || !selectedGap"
        @click="emit('add')"
      >
        {{ t('cad.designStep.addLevel') }}
      </button>
      <button
        type="button"
        class="cad-button"
        :aria-label="t('cad.designStep.removeLastAriaLabel', { n: activeColumn + 1 })"
        :disabled="saving || levels.length === 0"
        @click="emit('remove')"
      >
        {{ t('cad.designStep.removeLast') }}
      </button>
    </div>
  </template>
</template>
