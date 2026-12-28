/** Catalog items of the selected category and the sizes they make available to each step. */
import { computed, ref, watch, type Ref } from 'vue';
import { catalogService } from '@/services/catalogService';
import type { Category, ConfigurationDto } from '@/types/cad';
import type { CatalogItem } from '@/types/catalog';

/** Normalizes catalog component type values for safe comparisons. */
function normalizedType(item: CatalogItem): string {
  return String(item.Type ?? '').trim().toUpperCase();
}

/** Deduplicates and sorts numeric values in ascending order. */
function uniqueSortedNumeric(values: number[]): number[] {
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

export function useCadCatalog(selected: Ref<ConfigurationDto | null>) {
  const categoryCatalogItems = ref<CatalogItem[]>([]);
  const catalogLoading = ref(false);

  /** Loads all available catalog items for the selected category across pages. */
  async function loadCatalogForCategory(category: Category | null): Promise<void> {
    if (!category) {
      categoryCatalogItems.value = [];
      return;
    }

    catalogLoading.value = true;
    try {
      const allItems: CatalogItem[] = [];
      let currentPage = 1;
      let totalPagesCount = 1;

      do {
        const response = await catalogService.list({
          category,
          available: true,
          page: currentPage,
          limit: 200,
        });
        allItems.push(...response.items);
        totalPagesCount = response.totalPages;
        currentPage += 1;
      } while (currentPage <= totalPagesCount);

      categoryCatalogItems.value = allItems;
    } catch {
      categoryCatalogItems.value = [];
    } finally {
      catalogLoading.value = false;
    }
  }

  watch(
    () => selected.value?.category,
    (category) => {
      void loadCatalogForCategory(category ?? null);
    },
    { immediate: true },
  );

  /** Distinct RIPIANO depths (mm) available for the selected category. */
  const availableDepths = computed(() =>
    uniqueSortedNumeric(
      categoryCatalogItems.value
        .filter((item) => normalizedType(item) === 'RIPIANO')
        .map((item) => Number(item.dimensions?.depthMm))
        .filter((value) => Number.isFinite(value) && value > 0),
    ),
  );

  /** True once a depth pick is required before widths/levels can be chosen. */
  const depthRequired = computed(() => availableDepths.value.length > 0);

  // Step2 only offers plain RIPIANO widths: BORDO/INTERMEDIO shelves are assigned
  // dynamically per level (based on adjacency), never chosen directly by the user.
  // Once a depth is selected, only shelves matching it are offered — depth acts
  // as a filter, same as category.
  const availableShelfWidths = computed(() =>
    uniqueSortedNumeric(
      categoryCatalogItems.value
        .filter((item) => normalizedType(item) === 'RIPIANO')
        .filter((item) => {
          const depthMm = selected.value?.depthMm;
          return depthMm == null || Number(item.dimensions?.depthMm) === depthMm;
        })
        .map((item) => Number(item.dimensions?.widthMm))
        .filter((value) => Number.isFinite(value) && value > 0),
    ),
  );

  /** Catalog-available TERMINALE heights for the selected category. */
  const availableTerminalHeights = computed(() =>
    uniqueSortedNumeric(
      categoryCatalogItems.value
        .filter((item) => normalizedType(item) === 'TERMINALE')
        .map((item) => Number(item.dimensions?.heightMm))
        .filter((value) => Number.isFinite(value) && value > 0),
    ),
  );

  /** Catalog-available MONTANTE heights for the selected category and depth. */
  const availableUprightHeights = computed(() =>
    uniqueSortedNumeric(
      categoryCatalogItems.value
        .filter((item) => normalizedType(item) === 'MONTANTE')
        .filter((item) => {
          const depthMm = selected.value?.depthMm;
          // Depth 0 means the piece fits any depth, as in the backend's catalog rules.
          return depthMm == null || !item.dimensions?.depthMm || Number(item.dimensions.depthMm) === depthMm;
        })
        .map((item) => Number(item.dimensions?.heightMm))
        .filter((value) => Number.isFinite(value) && value > 0),
    ),
  );

  return {
    catalogLoading,
    availableDepths,
    depthRequired,
    availableShelfWidths,
    availableTerminalHeights,
    availableUprightHeights,
  };
}
