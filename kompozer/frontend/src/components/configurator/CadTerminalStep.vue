<script setup lang="ts">
/** Step: terminal (cap) height for each upright line. */
import { useI18n } from 'vue-i18n';
import { formatCm } from '@/utils/cadFormat';

defineProps<{
  spines: Array<{ spineIndex: number; leftColumnNumber: number | null; rightColumnNumber: number | null }>;
  availableHeights: number[];
  heightBySpine: Record<number, number | null>;
  disabled: boolean;
}>();
const emit = defineEmits<{ select: [spineIndex: number, heightMm: number] }>();

const { t } = useI18n();
</script>

<template>
  <article class="control-card">
    <h3>{{ t('cad.terminalStep.title') }}</h3>
    <p class="mini muted">{{ t('cad.terminalStep.hint') }}</p>
    <p class="mini muted" v-if="availableHeights.length === 0">
      {{ t('cad.terminalStep.noHeightsAvailable') }}
    </p>
    <div class="column-widths" v-else>
      <label v-for="spine in spines" :key="`spine-${spine.spineIndex}`" class="field">
        <span class="field__label">
          {{
            spine.leftColumnNumber && spine.rightColumnNumber
              ? t('cad.terminalStep.innerLabel', { left: spine.leftColumnNumber, right: spine.rightColumnNumber })
              : t('cad.terminalStep.outerLabel', { n: spine.leftColumnNumber ?? spine.rightColumnNumber })
          }}
        </span>
        <select
          class="field__input"
          :aria-label="t('cad.terminalStep.selectAriaLabel', { spine: spine.spineIndex })"
          :disabled="disabled"
          :value="heightBySpine[spine.spineIndex] ?? undefined"
          @change="emit('select', spine.spineIndex, Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="height in availableHeights" :key="`term-${spine.spineIndex}-${height}`" :value="height">
            {{ formatCm(height) }}
          </option>
        </select>
      </label>
    </div>
  </article>
</template>
