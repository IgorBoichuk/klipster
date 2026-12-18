import type { ProductSummary } from '@/types';

// «Ви переглядали»: останні переглянуті товари зберігаються в браузері
export const VIEWED_STORAGE_KEY = 'viewed-products';
const MAX_ITEMS = 24;
export const VIEWED_EVENT = 'store:viewed-products';

export const readViewedProducts = (): ProductSummary[] => {
	try {
		const stored = JSON.parse(localStorage.getItem(VIEWED_STORAGE_KEY) ?? '[]');
		return Array.isArray(stored) ? stored : [];
	} catch {
		return [];
	}
};

export const addViewedProduct = (product: ProductSummary) => {
	const { id, name, sku, price, image, inStock, stockStatus, url, imageAlt } = product;
	const list = [{ id, name, sku, price, image, inStock, stockStatus, url, imageAlt }, ...readViewedProducts().filter(item => item.id !== id)];
	localStorage.setItem(VIEWED_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_ITEMS)));
	window.dispatchEvent(new Event(VIEWED_EVENT));
};

/**
 * Після звірки з сервером: прибирає зі збереженого списку товари, яких уже немає (видалені, вимкнені),
 * і оновлює ціну, наявність тощо в решти. Список перечитується, щоб не втратити товар, доданий під час запиту
 */
export const syncViewedProducts = (checkedIds: number[], fresh: ProductSummary[]) => {
	const checked = new Set(checkedIds);
	const byId = new Map(fresh.map(product => [product.id, product]));
	const current = readViewedProducts();
	const next = current.filter(item => !checked.has(item.id) || byId.has(item.id)).map(item => byId.get(item.id) ?? item);
	if (JSON.stringify(next) !== JSON.stringify(current)) localStorage.setItem(VIEWED_STORAGE_KEY, JSON.stringify(next));
};
