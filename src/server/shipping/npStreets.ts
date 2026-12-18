/**
 * Вулиці Нової Пошти для адреси кур'єрської доставки. Не зберігаються в базі: довідник великий
 * (сотні тисяч вулиць, лише по одному місту за запит), тому шукаємо в API під час введення
 * й тримаємо відповіді в пам'яті на добу.
 */
import { npCall } from './novaposhtaApi';
import { getShippingSettings } from './settings';
import type { NpStreet } from '@/types';

const CACHE_TTL = 24 * 60 * 60 * 1000;
const CACHE_MAX = 5000; // ~1–2 МБ пам'яті
const LIMIT = 15;

const memory = globalThis as unknown as { storeNpStreets?: Map<string, { at: number; streets: NpStreet[] }> };
const cache = () => (memory.storeNpStreets ??= new Map());

interface ApiStreet {
	Ref: string;
	Description: string;
	StreetsType?: string;
}

/** Підказки вулиць міста за початком назви; помилку API віддає далі — сайт тоді приймає вулицю звичайним текстом */
export const searchStreets = async (cityRef: string, query: string): Promise<NpStreet[]> => {
	const text = query.trim().replace(/\s+/g, ' ');
	if (text.length < 2) return [];
	const key = `${cityRef}|${text.toLowerCase()}`;
	const store = cache();
	const hit = store.get(key);
	if (hit && Date.now() - hit.at < CACHE_TTL) return hit.streets;

	const { apiKey } = (await getShippingSettings()).novaposhta;
	const response = await npCall<ApiStreet>(
		apiKey,
		'Address',
		'getStreet',
		{ CityRef: cityRef, FindByString: text, Page: '1', Limit: String(LIMIT) },
		8000
	);
	const streets = response.data.map(item => ({
		ref: item.Ref,
		name: [item.StreetsType, item.Description].filter(Boolean).join(' '),
	}));

	// Найстаріший запис — геть, щоб кеш не ріс без меж
	if (store.size >= CACHE_MAX) store.delete(store.keys().next().value!);
	store.delete(key);
	store.set(key, { at: Date.now(), streets });
	return streets;
};
