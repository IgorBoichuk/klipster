import type { ProductSummary } from '@/types';

// «Ви переглядали»: останні переглянуті товари зберігаються в браузері
export const VIEWED_STORAGE_KEY = 'viewed-products';
const MAX_ITEMS = 24;
export const VIEWED_EVENT = 'klipster:viewed-products';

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
