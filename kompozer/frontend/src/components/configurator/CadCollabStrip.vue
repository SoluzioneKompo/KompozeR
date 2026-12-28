<script setup lang="ts">
/** Collaboration status bar: start a session, show its code, or end it. */
import { useI18n } from 'vue-i18n';

defineProps<{
  mode: 'solitary' | 'shared';
  statusLabel: string;
  sessionCode: string;
  isOwner: boolean;
  ownerDisconnected: boolean;
  startLoading: boolean;
}>();
const emit = defineEmits<{ start: []; end: []; leave: []; 'show-code': [] }>();

const { t } = useI18n();
</script>

<template>
  <section class="collab-strip" aria-live="polite">
    <div>
      <p class="mini muted">{{ t('cad.collab.sessionLabel') }}</p>
      <strong>{{ statusLabel }}</strong>
    </div>
    <div class="collab-actions">
      <!-- Owner: start collab -->
      <template v-if="mode === 'solitary'">
        <button
          class="btn btn--primary btn--small"
          :disabled="startLoading"
          @click="emit('start')"
        >
          {{ startLoading ? t('cad.collab.starting') : t('cad.collab.start') }}
        </button>
      </template>
      <!-- Shared: show code + stop -->
      <template v-if="mode === 'shared' && !ownerDisconnected">
        <button class="btn btn--light btn--small" @click="emit('show-code')">
          {{ t('cad.collab.codePrefix') }} <strong>{{ sessionCode }}</strong>
        </button>
        <button
          v-if="isOwner"
          class="btn btn--light btn--small"
          @click="emit('end')"
        >
          {{ t('cad.collab.endSession') }}
        </button>
      </template>
      <!-- Owner disconnected -->
      <template v-if="ownerDisconnected">
        <span class="muted mini">{{ t('cad.collab.endedWarning') }}</span>
        <button class="btn btn--light btn--small" @click="emit('leave')">{{ t('cad.collab.backToSolitary') }}</button>
      </template>
    </div>
  </section>
</template>
