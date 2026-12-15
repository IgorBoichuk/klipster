import type { OrderResult } from '@/types';

// Останнє оформлене замовлення — для сторінки «Дякуємо» (живе до закриття вкладки)
const LAST_ORDER_KEY = 'last-order';

export interface LastOrder extends OrderResult {
	delivery: string;
}

export const saveLastOrder = (order: LastOrder) => sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));

export const readLastOrder = (): LastOrder | null => {
	try {
		return JSON.parse(sessionStorage.getItem(LAST_ORDER_KEY) ?? 'null');
	} catch {
		return null;
	}
};
