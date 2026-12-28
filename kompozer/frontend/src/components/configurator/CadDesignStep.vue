<script setup lang="ts">
/** Step: shelf levels per column, added or removed from the top. */
import { useI18n } from 'vue-i18n';
import type { NextOption } from '@/types/cad';
import { SHELF_THICKNESS_MM } from '@/utils/cadAssembly';
import { formatCm } from '@/utils/cadFormat';
import { typeLabel } from '@/utils/catalogGrouping';
import type { ShelfRole } from '@/utils/shelfRoleResolver';

/** Gap picked per column index. Entries are edited in place on the parent's reactive record. */
const selectedGaps = defineModel<Record<number, number | null>>('selectedGaps', { required: true });
defineProps<{
  columns: Array<{ index: number; shelfWidthMm: number; levels: number[] }>;
  isQuadro: boolean;
  disabled: boolean;
  optionsFor: (columnIndex: number) => NextOption[];
  hasBridgeOption: (columnIndex: number) => boolean;
  shelfRoleFor: (columnIndex: number, levelMm: number) => ShelfRole;
}>();
const emit = defineEmits<{ add: [columnIndex: number]; remove: [columnIndex: number] }>();

const { t } = useI18n();
</script>

<template>
  <article class="control-card">
    <h3>{{ t('cad.designStep.title') }}</h3>
    <p class="mini muted">{{ t('cad.designStep.fixedThickness', { cm: formatCm(SHELF_THICKNESS_MM) }) }}</p>

    <div class="design-columns">
      <article v-for="column in columns" :key="`design-col-${column.index}`" class="design-column">
        <header>
          <strong>{{ t('cad.designStep.columnLabel', { n: column.index + 1 }) }}</strong>
          <span>{{ formatCm(column.shelfWidthMm) }}</span>
        </header>

        <ul v-if="isQuadro && column.levels.length > 0" class="mini muted level-list">
          <li v-for="level in column.levels" :key="`lvl-${column.index}-${level}`">
            {{ formatCm(level) }}
            <span
              v-if="shelfRoleFor(column.index, level) !== 'NORMALE'"
              class="role-badge"
              :class="shelfRoleFor(column.index, level) === 'BORDO' ? 'role-badge--bordo' : 'role-badge--intermezzo'"
            >{{ shelfRoleFor(column.index, level) }}</span>
          </li>
        </ul>
        <p v-else class="mini muted">{{ t('cad.designStep.currentLevels', { levels: column.levels.length > 0 ? column.levels.map(formatCm).join(', ') : t('cad.designStep.none') }) }}</p>
        <p class="mini muted">
          {{
            column.levels.length === 0
              ? t('cad.designStep.firstLevelHint', { type: typeLabel('PIEDINO') })
              : t('cad.designStep.nextLevelHint', { type: typeLabel('MONTANTE') })
          }}
        </p>
        <p v-if="hasBridgeOption(column.index)" class="mini bridge-hint">
          🌉 <span v-html="t('cad.designStep.bridgeHint')"></span>
        </p>

        <label class="field" v-if="optionsFor(column.index).length > 0">
          <span class="field__label">{{ t('cad.designStep.pieceHeightLabel') }}</span>
          <select
            class="field__input field__input--column-select"
            :aria-label="t('cad.designStep.selectHeightAriaLabel', { n: column.index + 1 })"
            :disabled="disabled"
            v-model.number="selectedGaps[column.index]"
          >
            <option
              v-for="option in optionsFor(column.index)"
              :key="`opt-${column.index}-${option.heightMm}`"
              :value="option.heightMm"
            >
                {{ formatCm(option.heightMm) }}{{ option.kind === 'bridge' ? t('cad.designStep.bridgeSuffix') : '' }}{{ option.kind === 'stacked' ? t('cad.designStep.stackedSuffix') : '' }}
            </option>
          </select>
        </label>

        <p class="mini muted" v-if="optionsFor(column.index).length === 0">
          {{ t('cad.designStep.noOptionsAvailable') }}
        </p>

        <div class="actions-row">
          <button
            class="btn btn--primary btn--small"
            :aria-label="t('cad.designStep.addLevelAriaLabel', { n: column.index + 1 })"
            :disabled="disabled || !selectedGaps[column.index]"
            @click="emit('add', column.index)"
          >
            {{ t('cad.designStep.addLevel') }}
          </button>
          <button
            class="btn btn--light btn--small"
            :aria-label="t('cad.designStep.removeLastAriaLabel', { n: column.index + 1 })"
            :disabled="disabled || column.levels.length === 0"
            @click="emit('remove', column.index)"
          >
            {{ t('cad.designStep.removeLast') }}
          </button>
        </div>
      </article>
    </div>
  </article>
</template>
