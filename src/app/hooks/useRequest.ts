import { DependencyList, useEffect, useState } from 'react';

interface RequestState<T> {
	data: T | null;
	error: string | null;
	isLoading: boolean;
}

/**
 * Виконує запит при зміні deps і скасовує попередній, якщо він ще не завершився.
 * Поки йде новий запит, попередні дані лишаються на екрані (без «мигання»).
 * load може повернути null — тоді запит не потрібен.
 */
export const useRequest = <T>(load: (signal: AbortSignal) => Promise<T> | null, deps: DependencyList) => {
	const [state, setState] = useState<RequestState<T>>({ data: null, error: null, isLoading: true });

	useEffect(() => {
		const controller = new AbortController();
		const promise = load(controller.signal);

		if (!promise) {
			setState({ data: null, error: null, isLoading: false });
			return;
		}

		setState(prev => ({ ...prev, error: null, isLoading: true }));
		promise
			.then(data => {
				if (!controller.signal.aborted) setState({ data, error: null, isLoading: false });
			})
			.catch((error: Error) => {
				if (controller.signal.aborted) return;
				console.error(error);
				setState(prev => ({ ...prev, error: error.message, isLoading: false }));
			});

		return () => controller.abort();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, deps);

	return state;
};
