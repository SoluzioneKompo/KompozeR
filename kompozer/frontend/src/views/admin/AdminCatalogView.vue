<script setup lang="ts">
/** Admin catalog management view for component CRUD and commercial updates. */
import { onMounted, reactive, ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { catalogService, type CatalogListParams } from '@/services/catalogService';
import { useNotificationStore } from '@/store/notificationStore';
import type { CatalogItem, CatalogFileFormat, CatalogImportSummary, CatalogImportError } from '@/types/catalog';
import { ApiError } from '@/types/api';
import { groupCatalog, dimensionLabel, categoryLabel, typeLabel, type TypeGroup, type CategoryGroup } from '@/utils/catalogGrouping';
import { formatCurrencyFromCents } from '@/i18n/format';
import { previewSku } from '@/utils/skuGenerator';
import { downloadBlob } from '@/utils/downloadBlob';

const { t } = useI18n();
const notifications = useNotificationStore();

const items = ref<CatalogItem[]>([]);
const loading = ref(false);
const creating = ref(false);
const deletingId = ref('');
const updatingId = ref('');
const error = ref('');

const search = ref('');
const categoryFilter = ref('');
const availableOnly = ref(false);

const isCreateModalOpen = ref(false);
const exportFormat = ref<CatalogFileFormat>('xlsx');
const exporting = ref(false);

// Bulk import: file chosen -> dry-run preview in a modal -> explicit confirm.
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

const createForm = reactive({
  name: '',
  description: '',
  category: 'TONDO',
  Type: 'PIEDINO',
  priceEuro: '0',
  isAvailable: true,
  imageUrl: '',
  widthMm: '0',
  heightMm: '0',
  depthMm: '0',
});

const editCommercial = reactive<Record<string, { priceEuro: string; isAvailable: boolean }>>({});

const categories = ['TONDO', 'QUADRO', 'KUBE'] as const;
const componentTypes = ['PIEDINO', 'MONTANTE', 'RIPIANO', 'TERMINALE', 'MENSOLA'] as const;

onMounted(() => {
  void load();
});

/** Formats prices from cents for admin table display. */
function formatCurrency(cents: number): string {
  return formatCurrencyFromCents(cents);
}

/** Builds catalog query parameters from current admin filters. */
function buildListParams(): CatalogListParams {
  return {
    page: 1,
    limit: 100,
    search: search.value.trim() || undefined,
    category: categoryFilter.value || undefined,
    available: availableOnly.value ? true : undefined,
  };
}

/** Converts euro decimal input to integer cents expected by APIs. */
function parseEuroToCents(value: string): number {
  const normalized = value.replace(',', '.').trim();
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(t('admin.catalog.errors.invalidPrice'));
  }
  return Math.round(num * 100);
}

/** Parses and validates non-negative integer dimensions from form inputs. */
function parseNonNegativeInt(value: string, fieldLabel: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    throw new Error(t('admin.catalog.errors.invalidField', { field: fieldLabel }));
  }
  return n;
}

/** Initializes editable commercial fields from loaded catalog items. */
function initCommercialState(list: CatalogItem[]): void {
  for (const item of list) {
    editCommercial[item.id] = {
      priceEuro: (item.price / 100).toFixed(2).replace('.', ','),
      isAvailable: item.isAvailable,
    };
  }
}

/** Live preview of the SKU the backend will generate from the form's category/Type/dimensions. */
const skuPreview = computed<string>(() =>
  previewSku(createForm.category as CatalogItem['category'], createForm.Type as CatalogItem['Type'], {
    widthMm: Number(createForm.widthMm) || 0,
    heightMm: Number(createForm.heightMm) || 0,
    depthMm: Number(createForm.depthMm) || 0,
  }),
);

const groupedCatalog = computed<CategoryGroup[]>(() => groupCatalog(items.value));

// Ricorda la variante (misura) selezionata per ogni gruppo Category/Type;
// le azioni di modifica/eliminazione agiscono sulla variante corrente.
const selectedVariantId = reactive<Record<string, string>>({});

function selectedVariant(group: TypeGroup): CatalogItem {
  const chosenId = selectedVariantId[group.key];
  const chosen = chosenId ? group.variants.find((v) => v.id === chosenId) : undefined;
  if (chosen) return chosen;
  return group.variants[0];
}

function onVariantChange(group: TypeGroup, event: Event): void {
  selectedVariantId[group.key] = (event.target as HTMLSelectElement).value;
}

/** Loads catalog list for admin management and syncs editable state map. */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const result = await catalogService.list(buildListParams());
    items.value = result.items;
    initCommercialState(result.items);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : t('admin.catalog.errors.loadFailed');
  } finally {
    loading.value = false;
  }
}

/** Downloads the full catalog as a single file, re-importable as is. */
async function exportCatalog(): Promise<void> {
  exporting.value = true;
  try {
    const { blob, filename } = await catalogService.exportFile(exportFormat.value);
    downloadBlob(blob, filename ?? `catalogo.${exportFormat.value}`);
    notifications.addToast('success', t('admin.catalog.export.success'));
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : t('admin.catalog.export.error');
    notifications.addToast('error', msg);
  } finally {
    exporting.value = false;
  }
}

/** Opens the native file picker for the catalog import. */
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

/** Replaces the whole catalog with the previewed file, then reloads the list. */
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
    await load();
  } catch (e) {
    importErrors.value = importErrorsOf(e);
    if (importErrors.value.length === 0) {
      notifications.addToast('error', e instanceof ApiError ? e.message : t('admin.catalog.import.error'));
    }
  } finally {
    importing.value = false;
  }
}

/** Resets the create-component modal form to default values. */
function resetCreateForm(): void {
  createForm.name = '';
  createForm.description = '';
  createForm.category = 'TONDO';
  createForm.Type = 'PIEDINO';
  createForm.priceEuro = '0';
  createForm.isAvailable = true;
  createForm.imageUrl = '';
  createForm.widthMm = '0';
  createForm.heightMm = '0';
  createForm.depthMm = '0';
}

/** Opens creation modal and prepares a clean form state. */
function openCreateModal(): void {
  resetCreateForm();
  isCreateModalOpen.value = true;
}

/** Closes component creation modal. */
function closeCreateModal(): void {
  isCreateModalOpen.value = false;
}

/** Creates a new catalog component and refreshes the admin list. */
async function createComponent(): Promise<void> {
  creating.value = true;
  try {
    const created = await catalogService.create({
      name: createForm.name.trim(),
      description: createForm.description.trim(),
      category: createForm.category,
      Type: createForm.Type,
      price: parseEuroToCents(createForm.priceEuro),
      isAvailable: createForm.isAvailable,
      imageUrl: createForm.imageUrl.trim(),
      dimensions: {
        widthMm: parseNonNegativeInt(createForm.widthMm, t('admin.catalog.fields.width')),
        heightMm: parseNonNegativeInt(createForm.heightMm, t('admin.catalog.fields.height')),
        depthMm: parseNonNegativeInt(createForm.depthMm, t('admin.catalog.fields.depth')),
      },
    });

    notifications.addToast('success', t('admin.catalog.toasts.created', { sku: created.sku }));
    resetCreateForm();
    closeCreateModal();
    await load();
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : e instanceof Error ? e.message : t('admin.catalog.errors.createFailed');
    notifications.addToast('error', msg);
  } finally {
    creating.value = false;
  }
}

/** Saves price and availability updates for a single catalog component. */
async function saveCommercial(item: CatalogItem): Promise<void> {
  const state = editCommercial[item.id];
  if (!state) return;

  updatingId.value = item.id;
  try {
    const updated = await catalogService.update(item.id, {
      expectedVersion: item.version,
      price: parseEuroToCents(state.priceEuro),
      isAvailable: state.isAvailable,
    });

    items.value = items.value.map((current) => (current.id === updated.id ? updated : current));
    editCommercial[updated.id] = {
      priceEuro: (updated.price / 100).toFixed(2).replace('.', ','),
      isAvailable: updated.isAvailable,
    };
    notifications.addToast('success', t('admin.catalog.toasts.updated', { sku: updated.sku }));
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : e instanceof Error ? e.message : t('admin.catalog.errors.updateFailed');
    notifications.addToast('error', msg);
  } finally {
    updatingId.value = '';
  }
}

/** Deletes a catalog component after explicit user confirmation. */
async function deleteComponent(item: CatalogItem): Promise<void> {
  const confirmDelete = confirm(t('admin.catalog.deleteConfirm', { sku: item.sku }));
  if (!confirmDelete) return;

  deletingId.value = item.id;
  try {
    await catalogService.remove(item.id);
    items.value = items.value.filter((current) => current.id !== item.id);
    delete editCommercial[item.id];
    notifications.addToast('success', t('admin.catalog.toasts.deleted', { sku: item.sku }));
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : t('admin.catalog.errors.deleteFailed');
    notifications.addToast('error', msg);
  } finally {
    deletingId.value = '';
  }
}
</script>

<template>
  <div class="view-container">
    <header class="header">
      <div>
        <h1>{{ t('admin.catalog.title') }}</h1>
        <p class="subtitle">{{ t('admin.catalog.subtitle') }}</p>
      </div>
      <div class="header-actions">
        <button class="btn btn--add" @click="openCreateModal" :aria-label="t('admin.catalog.addComponentAria')">+</button>
        <button class="btn btn--light" :disabled="loading" @click="load">{{ t('admin.catalog.refresh') }}</button>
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
      </div>
    </header>

    <div v-if="importFile && (importPreview || importErrors.length > 0)" class="modal-overlay" @click.self="!importing && closeImportModal()">
      <section class="modal-card modal-card--narrow" role="dialog" aria-modal="true" :aria-label="t('admin.catalog.import.title')">
        <div class="modal-header">
          <h2>{{ t('admin.catalog.import.title') }}</h2>
          <button class="btn btn--light" :disabled="importing" @click="closeImportModal">{{ t('admin.catalog.modal.close') }}</button>
        </div>
        <p class="required-note">{{ t('admin.catalog.import.hint') }}</p>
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
          <p class="meta">{{ t('admin.catalog.import.totalAfter', { total: importPreview.total }) }}</p>
          <p v-if="importHasChanges" class="import-warning" role="alert">{{ t('admin.catalog.import.warning') }}</p>
          <p v-else class="placeholder">{{ t('admin.catalog.import.noChanges') }}</p>
        </template>

        <div class="wizard-actions">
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

    <div v-if="isCreateModalOpen" class="modal-overlay" @click.self="closeCreateModal">
      <section class="modal-card">
        <div class="modal-header">
          <h2>{{ t('admin.catalog.modal.addComponent') }}</h2>
          <button class="btn btn--light" :disabled="creating" @click="closeCreateModal">{{ t('admin.catalog.modal.close') }}</button>
        </div>
        <p class="required-note"><span class="required-asterisk">*</span> {{ t('admin.catalog.modal.requiredNote') }}</p>

        <div class="wizard-grid wizard-grid--modal">
          <label class="field">
            <span class="field__label">{{ t('admin.catalog.fields.sku') }}</span>
            <input class="field__input" type="text" :value="skuPreview" readonly disabled />
          </label>
          <label class="field">
            <span class="field__label">{{ t('admin.catalog.fields.name') }} <span class="required-asterisk">*</span></span>
            <input v-model="createForm.name" class="field__input" type="text" :placeholder="t('admin.catalog.placeholders.name')" />
          </label>
          <label class="field">
            <span class="field__label">{{ t('admin.catalog.fields.category') }} <span class="required-asterisk">*</span></span>
            <select v-model="createForm.category" class="field__input">
              <option v-for="category in categories" :key="category" :value="category">{{ categoryLabel(category) }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field__label">{{ t('admin.catalog.fields.type') }} <span class="required-asterisk">*</span></span>
            <select v-model="createForm.Type" class="field__input">
              <option v-for="type in componentTypes" :key="type" :value="type">{{ typeLabel(type) }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field__label">{{ t('admin.catalog.fields.price') }} <span class="required-asterisk">*</span></span>
            <input v-model="createForm.priceEuro" class="field__input" type="text" :placeholder="t('admin.catalog.placeholders.price')" />
          </label>
          <label class="field checkbox-field">
            <input v-model="createForm.isAvailable" type="checkbox" />
            <span class="field__label">{{ t('admin.catalog.fields.available') }}</span>
          </label>
          <label class="field field--full">
            <span class="field__label">{{ t('admin.catalog.fields.description') }} <span class="required-asterisk">*</span></span>
            <textarea v-model="createForm.description" class="field__input" rows="3" :placeholder="t('admin.catalog.placeholders.description')" />
          </label>
          <label class="field">
            <span class="field__label">{{ t('admin.catalog.fields.width') }} (mm) <span class="required-asterisk">*</span></span>
            <input v-model="createForm.widthMm" class="field__input" type="text" />
          </label>
          <label class="field">
            <span class="field__label">{{ t('admin.catalog.fields.height') }} (mm) <span class="required-asterisk">*</span></span>
            <input v-model="createForm.heightMm" class="field__input" type="text" />
          </label>
          <label class="field">
            <span class="field__label">{{ t('admin.catalog.fields.depth') }} (mm) <span class="required-asterisk">*</span></span>
            <input v-model="createForm.depthMm" class="field__input" type="text" />
          </label>
          <label class="field field--full">
            <span class="field__label">{{ t('admin.catalog.fields.imageUrl') }}</span>
            <input v-model="createForm.imageUrl" class="field__input" type="text" :placeholder="t('admin.catalog.placeholders.imageUrl')" />
          </label>
        </div>

        <div class="wizard-actions">
          <button class="btn btn--light" :disabled="creating" @click="closeCreateModal">{{ t('admin.catalog.modal.cancel') }}</button>
          <button class="btn btn--primary" :disabled="creating" @click="createComponent">
            {{ creating ? t('admin.catalog.modal.creating') : t('admin.catalog.modal.addComponent') }}
          </button>
        </div>
      </section>
    </div>

    <section class="filters">
      <label class="field">
        <span class="field__label">{{ t('admin.catalog.filters.search') }}</span>
        <input v-model="search" class="field__input" type="text" @keyup.enter="load" />
      </label>
      <label class="field">
        <span class="field__label">{{ t('admin.catalog.filters.category') }}</span>
        <select v-model="categoryFilter" class="field__input" @change="load">
          <option value="">{{ t('admin.catalog.filters.all') }}</option>
          <option v-for="category in categories" :key="`filter-${category}`" :value="category">{{ categoryLabel(category) }}</option>
        </select>
      </label>
      <label class="checkbox-field">
        <input v-model="availableOnly" type="checkbox" @change="load" />
        <span class="field__label">{{ t('admin.catalog.filters.availableOnly') }}</span>
      </label>
      <button class="btn btn--primary" :disabled="loading" @click="load">{{ t('admin.catalog.filters.filter') }}</button>
    </section>

    <p v-if="error" class="error" role="alert" aria-live="assertive">{{ error }}</p>
    <p v-if="loading" class="placeholder">{{ t('admin.catalog.loading') }}</p>
    <p v-else-if="items.length === 0" class="placeholder">{{ t('admin.catalog.empty') }}</p>

    <template v-else>
      <section v-for="catGroup in groupedCatalog" :key="catGroup.category" class="category-section">
        <h2 class="category-section__title">{{ catGroup.label }}</h2>

        <div class="list">
          <article v-for="group in catGroup.types" :key="group.key" class="row">
            <div class="row__main">
              <h3>{{ group.label }}</h3>
              <p class="meta">{{ selectedVariant(group).sku }} · {{ catGroup.category }} · {{ group.type }}</p>
              <p class="meta">{{ t('admin.catalog.row.version', { version: selectedVariant(group).version }) }}</p>

              <label class="field">
                <span class="field__label">{{ t('admin.catalog.row.size') }}</span>
                <select
                  class="field__input"
                  :aria-label="t('admin.catalog.row.sizeAria', { label: group.label })"
                  :value="selectedVariant(group).id"
                  @change="onVariantChange(group, $event)"
                >
                  <option v-for="variant in group.variants" :key="variant.id" :value="variant.id">
                    {{ dimensionLabel(variant) }}
                  </option>
                </select>
              </label>
            </div>

            <div class="row__commercial">
              <label class="field">
                <span class="field__label">{{ t('admin.catalog.fields.price') }}</span>
                <input
                  v-model="editCommercial[selectedVariant(group).id].priceEuro"
                  class="field__input field__input--compact"
                  type="text"
                />
              </label>
              <label class="checkbox-field">
                <input v-model="editCommercial[selectedVariant(group).id].isAvailable" type="checkbox" />
                <span class="field__label">{{ t('admin.catalog.fields.available') }}</span>
              </label>
              <p class="meta">{{ t('admin.catalog.row.current', { price: formatCurrency(selectedVariant(group).price) }) }}</p>
            </div>

            <div class="row__actions">
              <button
                class="btn btn--primary"
                :disabled="updatingId === selectedVariant(group).id"
                @click="saveCommercial(selectedVariant(group))"
              >
                {{ updatingId === selectedVariant(group).id ? t('admin.catalog.row.saving') : t('admin.catalog.row.savePrice') }}
              </button>
              <button
                class="btn btn--danger"
                :disabled="deletingId === selectedVariant(group).id"
                @click="deleteComponent(selectedVariant(group))"
              >
                {{ deletingId === selectedVariant(group).id ? t('admin.catalog.row.deleting') : t('admin.catalog.row.deleteComponent') }}
              </button>
            </div>
          </article>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.view-container {
  max-width: var(--content-max-width);
  margin: 0 auto;
  padding: var(--space-8) var(--space-6);
}

.header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-4);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.export-format {
  flex-direction: row;
  align-items: center;
}

.subtitle {
  color: var(--color-text-muted);
  margin-top: var(--space-1);
}

.filters,
.list {
  margin-top: var(--space-5);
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
  width: min(960px, 100%);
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

.required-note {
  margin-top: var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.wizard-grid {
  margin-top: var(--space-4);
  display: grid;
  grid-template-columns: repeat(2, minmax(220px, 1fr));
  gap: var(--space-3);
}

.wizard-grid--modal {
  margin-top: var(--space-3);
}

.wizard-actions {
  margin-top: var(--space-4);
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}

.filters {
  display: grid;
  grid-template-columns: 2fr 1fr auto auto;
  gap: var(--space-3);
  align-items: end;
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.field--full {
  grid-column: 1 / -1;
}

.field__label {
  font-size: var(--font-size-sm);
  color: var(--color-text-secondary);
}

.required-asterisk {
  color: var(--color-error);
  font-weight: 700;
}

.field__input {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-3);
  font: inherit;
}

.field__input--compact {
  min-width: 130px;
}

.checkbox-field {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}

.error {
  margin-top: var(--space-4);
  color: var(--color-error);
  background: var(--color-error-subtle);
  border: 1px solid #f0cccc;
  border-radius: var(--radius-md);
  padding: var(--space-3);
}

.placeholder {
  margin-top: var(--space-4);
  color: var(--color-text-muted);
}

.category-section {
  margin-top: var(--space-8);
}

.category-section__title {
  font-size: var(--font-size-2xl);
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--color-border);
}

.list {
  margin-top: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.row {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: var(--space-4);
  display: grid;
  grid-template-columns: 1.2fr 1fr auto;
  gap: var(--space-4);
  align-items: center;
}

.row__main {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.row__main h3 {
  margin: 0;
}

.meta {
  margin: 2px 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.row__commercial {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--space-3);
}

.row__actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.btn {
  border: none;
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-4);
  cursor: pointer;
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn--primary {
  background: var(--color-admin-accent);
  color: #fff;
}

.btn--add {
  width: 40px;
  height: 40px;
  border-radius: 999px;
  background: var(--color-admin-accent);
  color: #fff;
  font-size: 1.4rem;
  line-height: 1;
  padding: 0;
}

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

.modal-card--narrow {
  width: min(640px, 100%);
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

.import-summary__item summary {
  cursor: pointer;
}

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

@media (max-width: 1100px) {
  .row {
    grid-template-columns: 1fr;
  }

  .row__actions {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .filters,
  .wizard-grid {
    grid-template-columns: 1fr;
  }
}
</style>
