/** Loads catalog data and bridges catalog actions with cart updates. */
import { ref } from 'vue';
import { catalogService } from '@/services/catalogService';
import { cartService } from '@/services/cartService';
import { useNotificationStore } from '@/store/notificationStore';
import { useCartStore } from '@/store/cartStore';
import type { CatalogItem } from '@/types/catalog';
import { ApiError } from '@/types/api';
import { i18n } from '@/i18n';

export function useCatalog() {
  const items = ref<CatalogItem[]>([]);
  const loading = ref(false);
  const error = ref('');

  const search = ref('');
  const cart = useCartStore();
  const availableOnly = ref(false);
  const category = ref('');

  const notifications = useNotificationStore();

  /** Fetches catalog items applying current search and availability filters. All categories load together for the grouped view. */
  async function load(): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      const response = await catalogService.list({
        search: search.value || undefined,
        available: availableOnly.value ? true : undefined,
        category: category.value || undefined,
        limit: 100,
        page: 1,
      });
      items.value = response.items;
    } catch (e) {
      error.value = e instanceof ApiError ? e.message : i18n.global.t('catalog.errors.loadFailed');
    } finally {
      loading.value = false;
    }
  }

  /** Swaps a single item in place after an edit, keeping the rest of the list untouched. */
  function replaceItem(updated: CatalogItem): void {
    items.value = items.value.map((current) => (current.id === updated.id ? updated : current));
  }

  /** Adds one unit of a catalog item to cart and updates the header badge count. */
  async function addToCart(item: CatalogItem): Promise<void> {
    try {
      const updatedCart = await cartService.addItem(item.sku, {
        name: item.name,
        unitPrice: item.price,
        quantity: 1,
      });
      cart.setFromCart(updatedCart);
      notifications.addToast('success', i18n.global.t('catalog.toast.addedToCart', { name: item.name }));
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : i18n.global.t('catalog.errors.addToCartFailed');
      notifications.addToast('error', msg);
    }
  }

  return {
    items,
    loading,
    error,
    search,
    availableOnly,
    category,
    load,
    replaceItem,
    addToCart,
  };
}
