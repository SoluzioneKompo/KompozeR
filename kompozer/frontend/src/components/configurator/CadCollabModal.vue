<script setup lang="ts">
/** Shows the session code to share with collaborators. */
import { useI18n } from 'vue-i18n';

defineProps<{ sessionCode: string }>();
const emit = defineEmits<{ close: []; copy: [] }>();

const { t } = useI18n();
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <article class="modal-card modal-card--narrow">
      <header class="modal-header">
        <h3>{{ t('cad.collab.modal.title') }}</h3>
        <button class="btn btn--light btn--small" @click="emit('close')">{{ t('cad.collab.modal.close') }}</button>
      </header>
      <p>{{ t('cad.collab.modal.shareInstruction') }}</p>
      <p class="collab-code-display">{{ sessionCode }}</p>
      <p class="mini muted">{{ t('cad.collab.modal.note') }}</p>
      <div class="actions-row">
        <button class="btn btn--primary" @click="emit('copy')">{{ t('cad.collab.modal.copyCode') }}</button>
      </div>
    </article>
  </div>
</template>
