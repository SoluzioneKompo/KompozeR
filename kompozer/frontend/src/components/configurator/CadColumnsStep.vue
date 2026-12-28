<script setup lang="ts">
/** Step: number of columns and the shelf width of each one. */
import { useI18n } from 'vue-i18n';
import { formatCm } from '@/utils/cadFormat';
import { MAX_COLUMNS } from '@/composables/useCadEditor';
import CadIcon from '@/components/configurator/CadIcon.vue';
import CadPills from '@/components/configurator/CadPills.vue';

const props = defineProps<{
  widths: number[];
  availableWidths: number[];
  activeColumn: number;
  catalogLoading: boolean;
  disabled: boolean;
  saving: boolean;
}>();
const emit = defineEmits<{
  'count-change': [count: number];
  'width-change': [columnIndex: number, widthMm: number];
  'select-column': [columnIndex: number];
  continue: [];
}>();

const { t } = useI18n();

/** One save at a time: the next count is computed from the saved one. */
function changeCount(delta: number): void {
  if (!props.saving) {
    emit('count-change', props.widths.length + delta);
  }
}
</script>

<template>
  <div class="cad-row">
    <span class="cad-label">{{ t('cad.columnsStep.countLabel') }}</span>
    <div class="cad-counter">
      <button type="button" class="cad-round" :aria-label="t('cad.columnsStep.remove')" :disabled="disabled || widths.length <= 1" @click="changeCount(-1)">
        <CadIcon name="minus" />
      </button>
      <output aria-live="polite">{{ widths.length }}</output>
      <button type="button" class="cad-round" :aria-label="t('cad.columnsStep.add')" :disabled="disabled || widths.length >= MAX_COLUMNS" @click="changeCount(1)">
        <CadIcon name="plus" />
      </button>
    </div>
  </div>

  <p v-if="catalogLoading" class="cad-hint">{{ t('cad.columnsStep.loadingWidths') }}</p>
  <p v-else-if="availableWidths.length === 0" class="cad-hint">{{ t('cad.columnsStep.noShelvesAvailable') }}</p>
  <template v-else>
    <CadPills
      v-if="widths.length > 1"
      class="cad-pills--compact"
      :options="widths.map((_, index) => ({ value: index, label: String(index + 1), title: t('cad.columnsStep.columnLabel', { n: index + 1 }) }))"
      :selected="activeColumn"
      :label="t('cad.columnsStep.chooseColumn')"
      @select="emit('select-column', $event)"
    />
    <p class="cad-label">{{ t('cad.columnsStep.widthLabel', { n: activeColumn + 1 }) }}</p>
    <CadPills
      :options="availableWidths.map((width) => ({ value: width, label: formatCm(width) }))"
      :selected="widths[activeColumn] ?? null"
      :label="t('cad.columnsStep.widthLabel', { n: activeColumn + 1 })"
      :disabled="disabled || saving"
      @select="emit('width-change', activeColumn, $event)"
    />
    <button type="button" class="cad-button" :disabled="disabled || saving" @click="emit('continue')">{{ t('cad.columnsStep.continue') }}</button>
  </template>
</template>
