<script setup lang="ts">
/** Bill of materials with per-line and total prices. */
import { useI18n } from 'vue-i18n';
import type { BomItem } from '@/types/cad';
import { formatPrice } from '@/utils/cadFormat';
import { typeLabel } from '@/utils/catalogGrouping';

defineProps<{ items: BomItem[]; totalPrice: number }>();
const emit = defineEmits<{ close: [] }>();

const { t } = useI18n();
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <article class="modal-card">
      <header class="modal-header">
        <h3>{{ t('cad.bom.title') }}</h3>
        <button class="btn btn--light btn--small" @click="emit('close')">{{ t('cad.collab.modal.close') }}</button>
      </header>
      <p class="muted">{{ t('cad.bom.subtitle') }}</p>
      <div class="bom-list" v-if="items.length > 0">
        <article class="bom-row" v-for="item in items" :key="`${item.sku}-${item.componentType || 'GEN'}`">
          <div>
            <strong>{{ item.name }}</strong>
            <p class="mini">{{ t('cad.bom.skuLine', { sku: item.sku, type: item.componentType ? typeLabel(item.componentType) : t('cad.bom.componentFallback') }) }}</p>
          </div>
          <div class="bom-row__right">
            <span>x{{ item.quantity }}</span>
            <strong>
              {{ formatPrice((item.unitPrice ?? ((item.unitPriceCents || 0) / 100)) * item.quantity) }}
            </strong>
          </div>
        </article>
      </div>
      <p v-else class="placeholder">{{ t('cad.bom.empty') }}</p>
      <footer class="total-box">
        <span>{{ t('cad.bom.totalPreview') }}</span>
        <strong>{{ formatPrice(totalPrice) }}</strong>
      </footer>
    </article>
  </div>
</template>
