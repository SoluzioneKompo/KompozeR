<script setup lang="ts">
/** Step: number of columns and the shelf width of each one. */
import { useI18n } from 'vue-i18n';
import { formatCm } from '@/utils/cadFormat';

/** One width per column. Entries are edited in place on the parent's reactive array. */
const shelfWidths = defineModel<number[]>('shelfWidths', { required: true });
defineProps<{
  columnCount: number;
  availableWidths: number[];
  catalogLoading: boolean;
  disabled: boolean;
  saving: boolean;
}>();
const emit = defineEmits<{ 'count-change': [count: number]; 'widths-change': [] }>();

const { t } = useI18n();
</script>

<template>
  <article class="control-card">
    <h3>{{ t('cad.columnsStep.title') }}</h3>
    <label class="field">
      <span class="field__label">{{ t('cad.columnsStep.countLabel') }}</span>
      <input
        :value="columnCount"
        class="field__input"
        type="number"
        min="1"
        max="8"
        :disabled="disabled"
        @change="emit('count-change', Number(($event.target as HTMLInputElement).value))"
      />
    </label>
    <p class="mini muted" v-if="catalogLoading">{{ t('cad.columnsStep.loadingWidths') }}</p>
    <p class="mini muted" v-else-if="availableWidths.length === 0">
      {{ t('cad.columnsStep.noShelvesAvailable') }}
    </p>
    <div class="column-widths">
      <label v-for="(_, i) in columnCount" :key="`col-width-${i}`" class="field">
        <span class="field__label">{{ t('cad.columnsStep.columnLabel', { n: i + 1 }) }}</span>
        <select
          v-model.number="shelfWidths[i]"
          class="field__input"
          :disabled="disabled || availableWidths.length === 0"
          @change="emit('widths-change')"
        >
          <option v-for="width in availableWidths" :key="`width-${i}-${width}`" :value="width">
            {{ formatCm(width) }}
          </option>
        </select>
      </label>
    </div>
    <p class="mini muted" v-if="saving">{{ t('cad.columnsStep.saving') }}</p>
  </article>
</template>
