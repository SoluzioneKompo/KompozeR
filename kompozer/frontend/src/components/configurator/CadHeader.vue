<script setup lang="ts">
/** Page title plus refresh, reset, and bill-of-materials shortcuts. */
import { useI18n } from 'vue-i18n';
import { formatPrice } from '@/utils/cadFormat';

defineProps<{
  hasSelection: boolean;
  canRefresh: boolean;
  canReset: boolean;
  resetLoading: boolean;
  totalPrice: number;
}>();
const emit = defineEmits<{ refresh: []; reset: []; 'open-bom': [] }>();

const { t } = useI18n();
</script>

<template>
  <header class="cad-header">
    <div>
      <h1>{{ t('cad.header.title') }}</h1>
      <p class="subtitle">{{ t('cad.header.subtitle') }}</p>
    </div>
    <div class="header-actions">
      <button class="btn btn--light" :disabled="!canRefresh" @click="emit('refresh')">{{ t('cad.header.refreshDetail') }}</button>
      <button
        v-if="canReset"
        class="btn btn--light"
        :disabled="resetLoading"
        @click="emit('reset')"
      >
        {{ resetLoading ? t('cad.resetConfig.resetting') : t('cad.resetConfig.button') }}
      </button>
      <button
        v-if="hasSelection"
        class="btn btn--light bom-trigger-btn"
        :aria-label="t('cad.bom.title')"
        @click="emit('open-bom')"
      >
        <span class="bom-trigger-icon" aria-hidden="true">🧾</span>
        <span class="bom-trigger-total">{{ formatPrice(totalPrice) }}</span>
      </button>
    </div>
  </header>
</template>
