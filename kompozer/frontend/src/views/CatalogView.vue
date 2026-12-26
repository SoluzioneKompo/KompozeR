<script setup lang="ts">
/**
 * Catalog browsing view: components grouped by category and type, with per-type size selection.
 * Admins additionally get a pencil on each card (edits the selected size), a category filter
 * and bulk import/export.
 */
import { onMounted, reactive, computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useCatalog } from '@/composables/useCatalog';
import { useAuthStore } from '@/store/authStore';
import type { CatalogItem } from '@/types/catalog';
import type { Category } from '@/types/cad';
import { groupCatalog, dimensionLabel, categoryLabel, type TypeGroup, type CategoryGroup } from '@/utils/catalogGrouping';
import { getIntlLocale } from '@/i18n/format';
import CatalogEditModal from '@/components/catalog/CatalogEditModal.vue';
import CatalogFileTools from '@/components/catalog/CatalogFileTools.vue';

const { t } = useI18n();
const auth = useAuthStore();

const categories: Category[] = ['TONDO', 'QUADRO', 'KUBE'];

const {
  items,
  loading,
  error,
  search,
  availableOnly,
  category,
  load,
  replaceItem,
  addToCart,
} = useCatalog();

const editingItem = ref<CatalogItem | null>(null);

function onItemSaved(updated: CatalogItem): void {
  replaceItem(updated);
  editingItem.value = null;
}

onMounted(() => {
  void load();
});

function formatCurrency(cents: number): string {
  return new Intl.NumberFormat(getIntlLocale(), {
    style: 'currency',
    currency: 'EUR',
  }).format(cents / 100);
}

const groupedCatalog = computed<CategoryGroup[]>(() => groupCatalog(items.value));

// Remembers the size chosen by the user for each Type group; without an explicit
// selection, the first available variant is shown as the default.
const selectedVariantId = reactive<Record<string, string>>({});

function selectedVariant(group: TypeGroup): CatalogItem {
  const chosenId = selectedVariantId[group.key];
  const chosen = chosenId ? group.variants.find((v) => v.id === chosenId) : undefined;
  if (chosen) return chosen;
  return group.variants.find((v) => v.isAvailable) ?? group.variants[0];
}

function onVariantChange(group: TypeGroup, event: Event): void {
  selectedVariantId[group.key] = (event.target as HTMLSelectElement).value;
}
</script>

<template>
  <div class="view-container">
    <header class="catalog-header">
      <div>
        <h1>{{ t('catalog.page.title') }}</h1>
        <p class="subtitle">{{ t('catalog.page.subtitle') }}</p>
      </div>
      <div class="header-actions">
        <CatalogFileTools v-if="auth.isAdmin" @imported="load" />
        <button class="btn btn--light" :disabled="loading" @click="load">{{ t('catalog.page.refresh') }}</button>
      </div>
    </header>

    <section :class="['filters', { 'filters--admin': auth.isAdmin }]">
      <label class="field">
        <span class="field__label">{{ t('catalog.filters.searchLabel') }}</span>
        <input
          v-model="search"
          class="field__input"
          type="text"
          :aria-label="t('catalog.filters.searchAriaLabel')"
          :placeholder="t('catalog.filters.searchPlaceholder')"
          @keyup.enter="load"
        />
      </label>

      <label v-if="auth.isAdmin" class="field">
        <span class="field__label">{{ t('catalog.filters.categoryLabel') }}</span>
        <select v-model="category" class="field__input" @change="load">
          <option value="">{{ t('catalog.filters.allCategories') }}</option>
          <option v-for="cat in categories" :key="cat" :value="cat">{{ categoryLabel(cat) }}</option>
        </select>
      </label>

      <label class="checkbox">
        <input v-model="availableOnly" type="checkbox" :aria-label="t('catalog.filters.availableOnlyAriaLabel')" @change="load" />
        {{ t('catalog.filters.availableOnly') }}
      </label>

      <button class="btn btn--primary" :disabled="loading" :aria-label="t('catalog.filters.applyAriaLabel')" @click="load">
        {{ t('catalog.filters.search') }}
      </button>
    </section>

    <p v-if="error" class="error" role="alert" aria-live="assertive">{{ error }}</p>
    <p v-if="loading" class="placeholder">{{ t('catalog.state.loading') }}</p>
    <p v-else-if="items.length === 0" class="placeholder">{{ t('catalog.state.empty') }}</p>

    <template v-else>
      <section v-for="catGroup in groupedCatalog" :key="catGroup.category" class="category-section">
        <h2 class="category-section__title">{{ catGroup.label }}</h2>

        <div class="grid">
          <article v-for="group in catGroup.types" :key="group.key" class="card">
            <div class="card__meta">
              <h3 class="card__title">{{ group.label }}</h3>
              <div class="card__meta-right">
                <span :class="['availability', selectedVariant(group).isAvailable ? 'ok' : 'no']">
                  {{ selectedVariant(group).isAvailable ? t('catalog.availability.available') : t('catalog.availability.unavailable') }}
                </span>
                <button
                  v-if="auth.isAdmin"
                  type="button"
                  class="icon-btn"
                  :title="t('catalog.card.edit')"
                  :aria-label="t('catalog.card.editAriaLabel', { name: group.label, size: dimensionLabel(selectedVariant(group)) })"
                  @click="editingItem = selectedVariant(group)"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                </button>
              </div>
            </div>

            <p class="card__desc">{{ selectedVariant(group).description }}</p>

            <label class="field">
              <span class="field__label">{{ t('catalog.card.sizeLabel') }}</span>
              <select
                class="field__input"
                :aria-label="t('catalog.card.sizeAriaLabel', { name: group.label })"
                :value="selectedVariant(group).id"
                @change="onVariantChange(group, $event)"
              >
                <option v-for="variant in group.variants" :key="variant.id" :value="variant.id">
                  {{ dimensionLabel(variant) }}
                </option>
              </select>
            </label>

            <div class="card__footer">
              <span class="price">{{ formatCurrency(selectedVariant(group).price) }}</span>
              <button
                class="btn btn--primary"
                :disabled="!selectedVariant(group).isAvailable"
                @click="addToCart(selectedVariant(group))"
              >
                {{ t('catalog.card.addToCart') }}
              </button>
            </div>
          </article>
        </div>
      </section>
    </template>

    <CatalogEditModal
      v-if="editingItem"
      :key="editingItem.id"
      :item="editingItem"
      @close="editingItem = null"
      @saved="onItemSaved"
    />
  </div>
</template>

<style scoped>
.view-container {
  max-width: var(--content-max-width);
  margin: 0 auto;
  padding: var(--space-8) var(--space-6);
}

.catalog-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-4);
}

.header-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}

.subtitle {
  color: var(--color-text-muted);
  margin-top: var(--space-1);
}

.filters {
  margin-top: var(--space-6);
  display: grid;
  grid-template-columns: 2fr auto auto;
  gap: var(--space-3);
  align-items: end;
}

.filters--admin {
  grid-template-columns: 2fr 1fr auto auto;
}

.field { display: flex; flex-direction: column; gap: var(--space-1); }
.field__label { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.field__input {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-3);
}

.checkbox {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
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
  color: var(--color-text-muted);
  margin-top: var(--space-4);
}

.category-section {
  margin-top: var(--space-8);
}

.category-section__title {
  font-size: var(--font-size-2xl);
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--color-border);
}

.grid {
  margin-top: var(--space-4);
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: var(--space-4);
}

.card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.card__meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}

.card__meta-right {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.icon-btn {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-raised);
  color: var(--color-text-secondary);
  cursor: pointer;
}

.icon-btn:hover,
.icon-btn:focus-visible {
  color: var(--color-admin-accent);
  border-color: var(--color-admin-accent);
}

.availability {
  font-size: var(--font-size-xs);
}

.availability.ok { color: var(--color-success); }
.availability.no { color: var(--color-text-muted); }

.card__title {
  font-size: var(--font-size-lg);
}

.card__desc {
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  line-height: var(--line-height-normal);
}

.card__footer {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.price {
  font-weight: var(--font-weight-semibold);
}

.btn {
  border: none;
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-4);
  cursor: pointer;
}

.btn:disabled { opacity: 0.6; cursor: not-allowed; }

.btn--primary {
  background: var(--color-accent);
  color: #fff;
}

.btn--light {
  background: var(--color-surface-raised);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
}

@media (max-width: 1200px) {
  .filters,
  .filters--admin {
    grid-template-columns: repeat(2, minmax(180px, 1fr));
  }
}

@media (max-width: 760px) {
  .view-container {
    padding: var(--space-6) var(--space-4);
  }

  .catalog-header {
    flex-direction: column;
  }

  .filters,
  .filters--admin {
    grid-template-columns: 1fr;
  }

  .card__footer {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
