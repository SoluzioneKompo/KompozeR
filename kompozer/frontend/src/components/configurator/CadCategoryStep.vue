<script setup lang="ts">
/** Step: product line (TONDO / QUADRO / KUBE). */
import { useI18n } from 'vue-i18n';
import type { Category } from '@/types/cad';

const category = defineModel<string>({ required: true });
defineProps<{ disabled: boolean; saving: boolean }>();
const emit = defineEmits<{ submit: [] }>();

const { t } = useI18n();
const categories: Category[] = ['TONDO', 'QUADRO', 'KUBE'];
</script>

<template>
  <article class="control-card">
    <h3>{{ t('cad.categoryStep.title') }}</h3>
    <label class="field">
      <span class="field__label">{{ t('cad.categoryStep.label') }}</span>
      <select
        class="field__input"
        v-model="category"
        :disabled="disabled"
        @change="emit('submit')"
      >
        <option disabled value="">{{ t('cad.categoryStep.placeholder') }}</option>
        <option v-for="option in categories" :key="option" :value="option">{{ option }}</option>
      </select>
    </label>
    <p class="mini muted" v-if="saving">{{ t('cad.categoryStep.saving') }}</p>
  </article>
</template>
