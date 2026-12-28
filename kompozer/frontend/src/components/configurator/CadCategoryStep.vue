<script setup lang="ts">
/** Step: product line (TONDO / QUADRO / KUBE). */
import { useI18n } from 'vue-i18n';
import type { Category } from '@/types/cad';
import { CATEGORY_ORDER, categoryLabel } from '@/utils/catalogGrouping';
import CadIcon from '@/components/configurator/CadIcon.vue';

defineProps<{ selected: string; disabled: boolean }>();
const emit = defineEmits<{ select: [category: Category] }>();

const { t } = useI18n();
</script>

<template>
  <div class="cad-tiles" role="group" :aria-label="t('cad.steps.category')">
    <button
      v-for="category in CATEGORY_ORDER"
      :key="category"
      type="button"
      class="cad-tile"
      :class="{ 'cad-tile--selected': category === selected }"
      :aria-pressed="category === selected"
      :disabled="disabled"
      @click="emit('select', category)"
    >
      <CadIcon :name="category" />
      <span>{{ categoryLabel(category) }}</span>
    </button>
  </div>
</template>
