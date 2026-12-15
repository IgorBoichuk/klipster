'use client';
import { useCallback, useEffect, useState } from 'react';
import type { AdminReference } from '@/types/admin';

/** Запит до API адмінки. Помилки сервера стають Error з українським повідомленням */
export const adminFetch = async <T = unknown>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> => {
	const response = await fetch(`/api/admin${path}`, {
		method,
		headers: body === undefined ? undefined : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal,
		cache: 'no-store',
	});
	if (response.status === 401) {
		window.location.href = `/admin/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
		throw new Error('Сесія завершилась — увійдіть знову');
	}
	const data = await response.json().catch(() => null);
	// Перший вхід: поки не змінено пароль, решта адмінки недоступна
	if (response.status === 403 && data?.code === 'PASSWORD_CHANGE_REQUIRED' && window.location.pathname !== '/admin/account') {
		window.location.href = '/admin/account';
	}
	if (!response.ok) throw new Error(data?.error ?? `Помилка ${response.status}`);
	return data as T;
};

/** Завантажує дані й дає reload() для оновлення після змін */
export const useAdminData = <T,>(path: string | null) => {
	const [state, setState] = useState<{ data: T | null; error: string | null; isLoading: boolean }>({
		data: null,
		error: null,
		isLoading: Boolean(path),
	});
	const [version, setVersion] = useState(0);

	useEffect(() => {
		if (!path) return;
		const controller = new AbortController();
		setState(prev => ({ ...prev, error: null, isLoading: true }));
		adminFetch<T>('GET', path, undefined, controller.signal)
			.then(data => setState({ data, error: null, isLoading: false }))
			.catch((error: Error) => {
				if (!controller.signal.aborted) setState(prev => ({ ...prev, error: error.message, isLoading: false }));
			});
		return () => controller.abort();
	}, [path, version]);

	const reload = useCallback(() => setVersion(prev => prev + 1), []);
	return { ...state, reload };
};

// Довідники (категорії, характеристики…) спільні для всіх сторінок; оновлюються після змін
let referencePromise: Promise<AdminReference> | null = null;
const listeners = new Set<() => void>();

export const invalidateReference = () => {
	referencePromise = null;
	listeners.forEach(listener => listener());
};

export const useReference = () => {
	const [reference, setReference] = useState<AdminReference | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [version, setVersion] = useState(0);

	useEffect(() => {
		const listener = () => setVersion(prev => prev + 1);
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	}, []);

	useEffect(() => {
		let active = true;
		referencePromise ??= adminFetch<AdminReference>('GET', '/reference').catch(error => {
			referencePromise = null;
			throw error;
		});
		referencePromise.then(
			data => active && setReference(data),
			(err: Error) => active && setError(err.message)
		);
		return () => {
			active = false;
		};
	}, [version]);

	return { reference, error };
};
