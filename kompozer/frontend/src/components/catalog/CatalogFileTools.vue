<script setup lang="ts">
/** Admin toolbar for bulk catalog export and import (file -> dry-run preview -> explicit confirm). */
import { ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { catalogService } from '@/services/catalogService';
import { useNotificationStore } from '@/store/notificationStore';
import type { CatalogFileFormat, CatalogImportSummary, CatalogImportError } from '@/types/catalog';
import { ApiError } from '@/types/api';
import { downloadBlob } from '@/utils/downloadBlob';

const emit = defineEmits<{ imported: [] }>();

const { t } = useI18n();
const notifications = useNotificationStore();

const exportFormat = ref<CatalogFileFormat>('xlsx');
const exporting = ref(false);

const importInput = ref<HTMLInputElement | null>(null);
const importFile = ref<File | null>(null);
const importPreview = ref<CatalogImportSummary | null>(null);
const importErrors = ref<CatalogImportError[]>([]);
const importChecking = ref(false);
const importing = ref(false);
const importHasChanges = computed<boolean>(() => {
  const p = importPreview.value;
  return !!p && p.created.length + p.updated.length + p.removed.length > 0;
});

/** Downloads the full catalog as a single file, re-importable as is. */
async function exportCatalog(): Promise<void> {
  exporting.value = true;
  try {
    const { blob, filename } = await catalogService.exportFile(exportFormat.value);
    downloadBlob(blob, filename ?? `catalogo.${exportFormat.value}`);
    notifications.addToast('success', t('admin.catalog.export.success'));
  } catch (e) {
    notifications.addToast('error', e instanceof ApiError ? e.message : t('admin.catalog.export.error'));
  } finally {
    exporting.value = false;
  }
}

function chooseImportFile(): void {
  importInput.value?.click();
}

/** Extracts the per-cell validation errors of a 422 import response. */
function importErrorsOf(e: unknown): CatalogImportError[] {
  if (!(e instanceof ApiError) || e.code !== 'VALIDATION_ERROR' || !Array.isArray(e.details)) return [];
  return e.details as CatalogImportError[];
}

/** Uploads the chosen file as a dry run and opens the preview modal (summary or errors). */
async function onImportFileChosen(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // allow re-selecting the same file after fixing it
  if (!file) return;

  importFile.value = file;
  importPreview.value = null;
  importErrors.value = [];
  importChecking.value = true;
  try {
    importPreview.value = await catalogService.importFile(file, true);
  } catch (e) {
    importErrors.value = importErrorsOf(e);
    if (importErrors.value.length === 0) {
      importFile.value = null;
      notifications.addToast('error', e instanceof ApiError ? e.message : t('admin.catalog.import.error'));
    }
  } finally {
    importChecking.value = false;
  }
}

function closeImportModal(): void {
  importFile.value = null;
  importPreview.value = null;
  importErrors.value = [];
}

/** Replaces the whole catalog with the previewed file, then asks the parent to reload. */
async function confirmImport(): Promise<void> {
  if (!importFile.value) return;
  importing.value = true;
  try {
    const summary = await catalogService.importFile(importFile.value, false);
    notifications.addToast('success', t('admin.catalog.import.success', {
      created: summary.created.length,
      updated: summary.updated.length,
      removed: summary.removed.length,
    }));
    closeImportModal();
    emit('imported');
  } catch (e) {
    importErrors.value = importErrorsOf(e);
    if (importErrors.value.length === 0) {
      notifications.addToast('error', e instanceof ApiError ? e.message : t('admin.catalog.import.error'));
    }
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <div class="file-tools">
    <label class="field export-format">
      <span class="field__label">{{ t('admin.catalog.export.format') }}</span>
      <select v-model="exportFormat" class="field__input">
        <option value="xlsx">XLSX</option>
        <option value="csv">CSV</option>
      </select>
    </label>
    <button class="btn btn--light" :disabled="exporting" @click="exportCatalog">
      {{ exporting ? t('admin.catalog.export.exporting') : t('admin.catalog.export.button') }}
    </button>
    <button class="btn btn--light" :disabled="importChecking || importing" @click="chooseImportFile">
      {{ importChecking ? t('admin.catalog.import.checking') : t('admin.catalog.import.button') }}
    </button>
    <input
      ref="importInput"
      type="file"
      accept=".xlsx,.csv"
      class="visually-hidden"
      tabindex="-1"
      aria-hidden="true"
      @change="onImportFileChosen"
    />

    <div v-if="importFile && (importPreview || importErrors.length > 0)" class="modal-overlay" @click.self="!importing && closeImportModal()">
      <section class="modal-card" role="dialog" aria-modal="true" :aria-label="t('admin.catalog.import.title')">
        <div class="modal-header">
          <h2>{{ t('admin.catalog.import.title') }}</h2>
          <button class="btn btn--light" :disabled="importing" @click="closeImportModal">{{ t('admin.catalog.modal.close') }}</button>
        </div>
        <p class="note">{{ t('admin.catalog.import.hint') }}</p>
        <p class="import-file">{{ t('admin.catalog.import.file', { name: importFile.name }) }}</p>

        <template v-if="importErrors.length > 0">
          <p class="error" role="alert">{{ t('admin.catalog.import.errorsTitle') }}</p>
          <div class="import-errors">
            <table>
              <thead>
                <tr>
                  <th>{{ t('admin.catalog.import.errorField') }}</th>
                  <th>{{ t('admin.catalog.import.errorReason') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(err, index) in importErrors" :key="index">
                  <td class="import-errors__field">{{ err.field }}</td>
                  <td>{{ err.reason }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>

        <template v-else-if="importPreview">
          <div class="import-summary">
            <details class="import-summary__item import-summary__item--created" :open="importPreview.created.length > 0 && importPreview.created.length <= 10">
              <summary><strong>+{{ importPreview.created.length }}</strong> {{ t('admin.catalog.import.created') }}</summary>
              <ul><li v-for="sku in importPreview.created" :key="sku">{{ sku }}</li></ul>
            </details>
            <details class="import-summary__item import-summary__item--updated" :open="importPreview.updated.length > 0 && importPreview.updated.length <= 10">
              <summary><strong>~{{ importPreview.updated.length }}</strong> {{ t('admin.catalog.import.updated') }}</summary>
              <ul><li v-for="sku in importPreview.updated" :key="sku">{{ sku }}</li></ul>
            </details>
            <details class="import-summary__item import-summary__item--removed" :open="importPreview.removed.length > 0 && importPreview.removed.length <= 10">
              <summary><strong>−{{ importPreview.removed.length }}</strong> {{ t('admin.catalog.import.removed') }}</summary>
              <ul><li v-for="sku in importPreview.removed" :key="sku">{{ sku }}</li></ul>
            </details>
            <p class="import-summary__item"><strong>{{ importPreview.unchanged }}</strong> {{ t('admin.catalog.import.unchanged') }}</p>
          </div>
          <p class="note">{{ t('admin.catalog.import.totalAfter', { total: importPreview.total }) }}</p>
          <p v-if="importHasChanges" class="import-warning" role="alert">{{ t('admin.catalog.import.warning') }}</p>
          <p v-else class="note">{{ t('admin.catalog.import.noChanges') }}</p>
        </template>

        <div class="modal-actions">
          <button class="btn btn--light" :disabled="importing" @click="closeImportModal">{{ t('admin.catalog.import.cancel') }}</button>
          <button
            v-if="importPreview && importErrors.length === 0"
            class="btn btn--danger"
            :disabled="importing || !importHasChanges"
            @click="confirmImport"
          >
            {{ importing ? t('admin.catalog.import.importing') : t('admin.catalog.import.confirm') }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.file-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.field { display: flex; gap: var(--space-1); }
.export-format { flex-direction: row; align-items: center; }
.field__label { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.field__input {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-3);
  font: inherit;
}

.btn {
  border: none;
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-4);
  cursor: pointer;
}
.btn:disabled { opacity: 0.6; cursor: not-allowed; }
.btn--light {
  background: var(--color-surface-raised);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
}
.btn--danger {
  background: var(--color-error-subtle);
  color: var(--color-error);
  border: 1px solid #f0cccc;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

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

.modal-actions {
  margin-top: var(--space-4);
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}

.note {
  margin-top: var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.error {
  margin-top: var(--space-4);
  color: var(--color-error);
  background: var(--color-error-subtle);
  border: 1px solid #f0cccc;
  border-radius: var(--radius-md);
  padding: var(--space-3);
}

.import-file {
  margin-top: var(--space-2);
  font-size: var(--font-size-sm);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.import-summary {
  margin-top: var(--space-4);
  display: grid;
  gap: var(--space-2);
}

.import-summary__item {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-3);
}

.import-summary__item summary { cursor: pointer; }

.import-summary__item ul {
  margin-top: var(--space-2);
  padding-left: var(--space-5);
  max-height: 160px;
  overflow: auto;
  font-size: var(--font-size-sm);
  font-family: ui-monospace, monospace;
}

.import-summary__item--created strong { color: var(--color-success); }
.import-summary__item--updated strong { color: var(--color-warning); }
.import-summary__item--removed strong { color: var(--color-error); }

.import-warning {
  margin-top: var(--space-4);
  color: var(--color-error);
  background: var(--color-error-subtle);
  border-radius: var(--radius-md);
  padding: var(--space-3);
  font-weight: 600;
}

.import-errors {
  margin-top: var(--space-3);
  max-height: 320px;
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.import-errors table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--font-size-sm);
}

.import-errors th,
.import-errors td {
  text-align: left;
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--color-border);
  vertical-align: top;
}

.import-errors__field {
  white-space: nowrap;
  font-family: ui-monospace, monospace;
}
</style>
