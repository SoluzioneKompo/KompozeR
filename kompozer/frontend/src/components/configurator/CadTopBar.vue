<script setup lang="ts">
/** Compact bar over the drawing: configuration name, status, collaboration, reset. */
import { useI18n } from 'vue-i18n';
import type { ConfigurationStatus } from '@/types/cad';
import CadIcon from '@/components/configurator/CadIcon.vue';

defineProps<{
  name: string;
  status: ConfigurationStatus;
  collabActive: boolean;
  collabStatusLabel: string;
  participantCount: number;
  startLoading: boolean;
  refreshLoading: boolean;
  canReset: boolean;
  resetLoading: boolean;
}>();
const emit = defineEmits<{ collaborate: []; 'show-session': []; refresh: []; reset: [] }>();

const { t } = useI18n();
</script>

<template>
  <header class="cad-topbar">
    <div class="cad-topbar__title">
      <h1>{{ name }}</h1>
      <p>{{ t(`cad.status.${status}`) }}</p>
    </div>
    <div class="cad-topbar__actions">
      <button v-if="collabActive" type="button" class="cad-chip cad-chip--live" @click="emit('show-session')">
        <CadIcon name="people" />
        <span>{{ t('cad.collab.participants', { count: participantCount }) }}</span>
      </button>
      <button v-else type="button" class="cad-chip" :disabled="startLoading" @click="emit('collaborate')">
        <CadIcon name="people" />
        <span>{{ startLoading ? t('cad.collab.starting') : t('cad.collab.start') }}</span>
      </button>
      <button
        type="button"
        class="cad-round"
        :aria-label="t('cad.header.refreshDetail')"
        :title="t('cad.header.refreshDetail')"
        :disabled="refreshLoading"
        @click="emit('refresh')"
      >
        <CadIcon name="refresh" />
      </button>
      <button
        v-if="canReset"
        type="button"
        class="cad-round"
        :aria-label="t('cad.resetConfig.button')"
        :title="t('cad.resetConfig.button')"
        :disabled="resetLoading"
        @click="emit('reset')"
      >
        <CadIcon name="trash" />
      </button>
    </div>
    <p class="visually-hidden" aria-live="polite">{{ collabStatusLabel }}</p>
  </header>
</template>
