<script setup lang="ts">
/** Step: shelf depth, offered only when the catalog has depths for the category. */
import { useI18n } from 'vue-i18n';
import { formatCm } from '@/utils/cadFormat';

const depth = defineModel<number | ''>({ required: true });
defineProps<{ depths: number[]; disabled: boolean; saving: boolean }>();
const emit = defineEmits<{ submit: [] }>();

const { t } = useI18n();
</script>

<template>
  <article class="control-card">
    <h3>{{ t('cad.depthStep.title') }}</h3>
    <label class="field">
      <span class="field__label">{{ t('cad.depthStep.label') }}</span>
      <select
        class="field__input"
        v-model.number="depth"
        :disabled="disabled"
        @change="emit('submit')"
      >
        <option disabled value="">{{ t('cad.depthStep.placeholder') }}</option>
        <option v-for="option in depths" :key="option" :value="option">{{ formatCm(option) }}</option>
      </select>
    </label>
    <p class="mini muted">{{ t('cad.depthStep.hint') }}</p>
    <p class="mini muted" v-if="saving">{{ t('cad.depthStep.saving') }}</p>
  </article>
</template>
