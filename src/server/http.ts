import type { NextApiRequest, NextApiResponse } from 'next';
import type { ActiveFilters } from '@/types';
import { FILTERS } from './catalog';

type Query = NextApiRequest['query'];

export const firstParam = (value: Query[string]): string | undefined => (Array.isArray(value) ? value[0] : value);

export const positiveInt = (value: Query[string], fallback: number, max = Number.MAX_SAFE_INTEGER): number | null => {
	const raw = firstParam(value);
	if (raw === undefined || raw === '') return fallback;
	const number = Number(raw);
	return Number.isInteger(number) && number >= 1 && number <= max ? number : null;
};

// ?brand=Audi&brand=BMW → { brand: ['Audi', 'BMW'] }
export const parseFilters = (query: Query): ActiveFilters => {
	const filters: ActiveFilters = {};
	for (const { key } of FILTERS) {
		const raw = query[key];
		const values = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(value => value.trim()).filter(Boolean);
		if (values.length) filters[key] = Array.from(new Set(values)).slice(0, 50);
	}
	return filters;
};

/** Обгортка для GET-обробників: перевіряє метод і ловить помилки, не віддаючи деталей БД клієнту */
export const getHandler =
	(handler: (req: NextApiRequest, res: NextApiResponse) => Promise<void>) =>
	async (req: NextApiRequest, res: NextApiResponse) => {
		if (req.method !== 'GET') {
			res.setHeader('Allow', 'GET');
			return res.status(405).json({ error: 'Method not allowed' });
		}
		try {
			await handler(req, res);
		} catch (error) {
			console.error(`API ${req.url} failed:`, error);
			res.status(500).json({ error: 'Не вдалося отримати дані' });
		}
	};

// Каталог змінюється нечасто — дозволяємо CDN/браузеру коротко кешувати відповіді
export const setCacheHeaders = (res: NextApiResponse, seconds = 60) => {
	res.setHeader('Cache-Control', `public, s-maxage=${seconds}, stale-while-revalidate=${seconds * 10}`);
};
