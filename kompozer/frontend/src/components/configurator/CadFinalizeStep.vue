<script setup lang="ts">
/** Step: finalize the configuration and send its components to the cart. */
import { useI18n } from 'vue-i18n';

defineProps<{ canFinalize: boolean; loading: boolean }>();
const emit = defineEmits<{ finalize: [] }>();

const { t } = useI18n();
</script>

<template>
  <article class="control-card finalize-card">
    <h3>{{ t('cad.finalizeStep.title') }}</h3>
    <button class="btn btn--primary" :disabled="!canFinalize || loading" @click="emit('finalize')">
      {{ loading ? t('cad.finalizeStep.finalizing') : t('cad.finalizeStep.finalizeButton') }}
    </button>
    <p v-if="!canFinalize" class="hint">{{ t('cad.finalizeStep.hint') }}</p>
  </article>
</template>
