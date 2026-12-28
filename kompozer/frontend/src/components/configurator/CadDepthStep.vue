<script setup lang="ts">
/** Step: shelf depth, offered only when the catalog has depths for the category. */
import { useI18n } from 'vue-i18n';
import { formatCm } from '@/utils/cadFormat';
import CadPills from '@/components/configurator/CadPills.vue';

defineProps<{ depths: number[]; selected: number | ''; disabled: boolean }>();
const emit = defineEmits<{ select: [depthMm: number] }>();

const { t } = useI18n();
</script>

<template>
  <CadPills
    :options="depths.map((depth) => ({ value: depth, label: formatCm(depth) }))"
    :selected="selected === '' ? null : selected"
    :label="t('cad.depthStep.label')"
    :disabled="disabled"
    @select="emit('select', $event)"
  />
  <p class="cad-hint">{{ t('cad.depthStep.hint') }}</p>
</template>
