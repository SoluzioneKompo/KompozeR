<script setup lang="ts">
/** Step: terminal (cap) height for each upright line. */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatCm } from '@/utils/cadFormat';
import CadPills from '@/components/configurator/CadPills.vue';

type Spine = { spineIndex: number; leftColumnNumber: number | null; rightColumnNumber: number | null };

const props = defineProps<{
  spines: Spine[];
  activeSpine: number;
  availableHeights: number[];
  heightBySpine: Record<number, number | null>;
  disabled: boolean;
}>();
const emit = defineEmits<{ 'select-spine': [spineIndex: number]; select: [spineIndex: number, heightMm: number] }>();

const { t } = useI18n();

function spineLabel(spine: Spine): string {
  return spine.leftColumnNumber && spine.rightColumnNumber
    ? t('cad.terminalStep.innerLabel', { left: spine.leftColumnNumber, right: spine.rightColumnNumber })
    : t(spine.leftColumnNumber ? 'cad.terminalStep.rightLabel' : 'cad.terminalStep.leftLabel');
}

const activeLabel = computed(() => {
  const spine = props.spines[props.activeSpine];
  return spine ? spineLabel(spine) : '';
});
</script>

<template>
  <p v-if="availableHeights.length === 0" class="cad-hint">{{ t('cad.terminalStep.noHeightsAvailable') }}</p>
  <template v-else>
    <CadPills
      class="cad-pills--compact"
      :options="spines.map((spine) => ({ value: spine.spineIndex, label: String(spine.spineIndex + 1), title: spineLabel(spine) }))"
      :selected="activeSpine"
      :label="t('cad.terminalStep.chooseSpine')"
      @select="emit('select-spine', $event)"
    />
    <p class="cad-label">{{ activeLabel }}</p>
    <CadPills
      :options="availableHeights.map((height) => ({ value: height, label: formatCm(height) }))"
      :selected="heightBySpine[activeSpine] ?? null"
      :label="activeLabel"
      :disabled="disabled"
      @select="emit('select', activeSpine, $event)"
    />
  </template>
</template>
