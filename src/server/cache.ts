/**
 * Кеш з TTL для даних з бази. Адмінка після змін скидає потрібну частину (invalidateCache),
 * і всі кеші цієї частини перечитують дані. Версії лежать у globalThis, бо кожен маршрут
 * може мати власну копію модуля.
 */
const CACHE_TTL = 10 * 60 * 1000;

export type CacheScope = 'catalog' | 'site';

const holder = globalThis as unknown as { storeCacheVersions?: Record<string, number> };
const versionOf = (scope: CacheScope) => holder.storeCacheVersions?.[scope] ?? 0;

export const invalidateCache = (scope: CacheScope) => {
	holder.storeCacheVersions = { ...holder.storeCacheVersions, [scope]: versionOf(scope) + 1 };
};

/** Паралельні запити чекають на одне завантаження */
export const cached = <T>(scope: CacheScope, loader: () => Promise<T>) => {
	let value: { data: T; loadedAt: number; version: number } | null = null;
	let pending: Promise<T> | null = null;
	return (): Promise<T> => {
		if (value && value.version === versionOf(scope) && Date.now() - value.loadedAt < CACHE_TTL) {
			return Promise.resolve(value.data);
		}
		if (!pending) {
			const version = versionOf(scope);
			pending = loader()
				.then(data => {
					value = { data, loadedAt: Date.now(), version };
					return data;
				})
				.finally(() => {
					pending = null;
				});
		}
		return pending;
	};
};
