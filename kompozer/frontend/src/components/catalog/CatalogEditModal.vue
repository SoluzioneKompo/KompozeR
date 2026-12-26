<script setup lang="ts">
/** Admin modal editing the commercial fields of a single catalog variant (name, description, price, availability, image). */
import { reactive, ref, onMounted, onUnmounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { catalogService } from '@/services/catalogService';
import { useNotificationStore } from '@/store/notificationStore';
import type { CatalogItem } from '@/types/catalog';
import { ApiError } from '@/types/api';
import { dimensionLabel } from '@/utils/catalogGrouping';

const props = defineProps<{ item: CatalogItem }>();
const emit = defineEmits<{
  close: [];
  saved: [item: CatalogItem];
}>();

const { t } = useI18n();
const notifications = useNotificationStore();

const saving = ref(false);
const form = reactive({
  name: props.item.name,
  description: props.item.description,
  priceEuro: (props.item.price / 100).toFixed(2).replace('.', ','),
  isAvailable: props.item.isAvailable,
  imageUrl: props.item.imageUrl,
});

/** Converts euro decimal input to integer cents expected by APIs. */
function parseEuroToCents(value: string): number {
  const num = Number(value.replace(',', '.').trim());
  if (!value.trim() || !Number.isFinite(num) || num < 0) {
    throw new Error(t('admin.catalog.errors.invalidPrice'));
  }
  return Math.round(num * 100);
}

function close(): void {
  if (!saving.value) emit('close');
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close();
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onUnmounted(() => window.removeEventListener('keydown', onKeydown));

async function save(): Promise<void> {
  saving.value = true;
  try {
    const name = form.name.trim();
    if (!name) throw new Error(t('admin.catalog.errors.nameRequired'));

    const updated = await catalogService.update(props.item.id, {
      expectedVersion: props.item.version,
      name,
      description: form.description.trim(),
      price: parseEuroToCents(form.priceEuro),
      isAvailable: form.isAvailable,
      imageUrl: form.imageUrl.trim(),
    });

    notifications.addToast('success', t('admin.catalog.toasts.updated', { sku: updated.sku }));
    emit('saved', updated);
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : e instanceof Error ? e.message : t('admin.catalog.errors.updateFailed');
    notifications.addToast('error', msg);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="modal-overlay" @click.self="close">
    <section class="modal-card" role="dialog" aria-modal="true" :aria-label="t('admin.catalog.edit.title')">
      <div class="modal-header">
        <h2>{{ t('admin.catalog.edit.title') }}</h2>
        <button class="btn btn--light" :disabled="saving" @click="close">{{ t('admin.catalog.modal.close') }}</button>
      </div>
      <p class="meta">
        {{ item.sku }} · {{ dimensionLabel(item) }} · {{ t('admin.catalog.edit.version', { version: item.version }) }}
      </p>
      <p class="meta">{{ t('admin.catalog.edit.hint') }}</p>

      <form class="form-grid" @submit.prevent="save">
        <label class="field field--full">
          <span class="field__label">{{ t('admin.catalog.fields.name') }} <span class="required-asterisk">*</span></span>
          <input v-model="form.name" class="field__input" type="text" :placeholder="t('admin.catalog.placeholders.name')" />
        </label>
        <label class="field field--full">
          <span class="field__label">{{ t('admin.catalog.fields.description') }}</span>
          <textarea v-model="form.description" class="field__input" rows="3" :placeholder="t('admin.catalog.placeholders.description')" />
        </label>
        <label class="field">
          <span class="field__label">{{ t('admin.catalog.fields.price') }} <span class="required-asterisk">*</span></span>
          <input v-model="form.priceEuro" class="field__input" type="text" inputmode="decimal" :placeholder="t('admin.catalog.placeholders.price')" />
        </label>
        <label class="checkbox-field">
          <input v-model="form.isAvailable" type="checkbox" />
          <span class="field__label">{{ t('admin.catalog.fields.available') }}</span>
        </label>
        <label class="field field--full">
          <span class="field__label">{{ t('admin.catalog.fields.imageUrl') }}</span>
          <input v-model="form.imageUrl" class="field__input" type="text" :placeholder="t('admin.catalog.placeholders.imageUrl')" />
        </label>

        <div class="form-actions field--full">
          <button type="button" class="btn btn--light" :disabled="saving" @click="close">{{ t('admin.catalog.modal.cancel') }}</button>
          <button type="submit" class="btn btn--primary" :disabled="saving">
            {{ saving ? t('admin.catalog.edit.saving') : t('admin.catalog.edit.save') }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(10, 14, 25, 0.45);
  display: grid;
  place-items: center;
  z-index: 40;
  padding: var(--space-4);
}

.modal-card {
  width: min(640px, 100%);
  max-height: 90vh;
  overflow: auto;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: var(--space-5);
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-3);
}

.meta {
  margin-top: var(--space-1);
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.form-grid {
  margin-top: var(--space-4);
  display: grid;
  grid-template-columns: repeat(2, minmax(200px, 1fr));
  gap: var(--space-3);
  align-items: end;
}

.field { display: flex; flex-direction: column; gap: var(--space-1); }
.field--full { grid-column: 1 / -1; }
.field__label { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.required-asterisk { color: var(--color-error); font-weight: 700; }
.field__input {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-3);
  font: inherit;
}

.checkbox-field {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding-bottom: var(--space-2);
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}

.btn {
  border: none;
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-4);
  cursor: pointer;
}
.btn:disabled { opacity: 0.6; cursor: not-allowed; }
.btn--primary { background: var(--color-admin-accent); color: #fff; }
.btn--light {
  background: var(--color-surface-raised);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
}

@media (max-width: 760px) {
  .form-grid { grid-template-columns: 1fr; }
}
</style>
