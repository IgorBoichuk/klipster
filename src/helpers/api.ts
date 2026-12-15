import axios from 'axios';
import type { ActiveFilters, Category, CategoryPage, ProductDetails, ProductsPage, ProductSummary } from '@/types';

interface ErrorResponse {
	error?: string;
}

// ?brand=Audi&brand=BMW замість axios-формату brand[]=Audi
const http = axios.create({ paramsSerializer: { indexes: null } });

// Перетворює будь-яку помилку запиту на Error з людським повідомленням
const toError = (error: unknown, fallback: string): Error => {
	if (axios.isAxiosError<ErrorResponse>(error)) {
		return new Error(error.response?.data?.error || fallback);
	}
	return error instanceof Error ? error : new Error(fallback);
};

const get = async <T>(url: string, params: object, fallback: string, signal?: AbortSignal): Promise<T> => {
	try {
		return (await http.get<T>(url, { params, signal })).data;
	} catch (error) {
		throw toError(error, fallback);
	}
};

// Категорії однакові для всіх сторінок, тому завантажуємо їх один раз за сесію
let categoriesPromise: Promise<Category[]> | null = null;

export const fetchCategories = (): Promise<Category[]> => {
	categoriesPromise ??= get<Category[]>('/api/getCategories', {}, 'Не вдалося завантажити категорії').catch(error => {
		categoriesPromise = null; // дозволяємо повторити запит після помилки
		throw error;
	});
	return categoriesPromise;
};

export const fetchCategoryPage = (
	category: string,
	page: number,
	pageSize: number,
	filters: ActiveFilters,
	signal?: AbortSignal
) =>
	get<CategoryPage>(
		'/api/getProducts',
		{ category, page, pageSize, ...filters },
		'Не вдалося завантажити товари',
		signal
	);

export const fetchSingleProduct = (id: number, signal?: AbortSignal) =>
	get<ProductDetails>('/api/getSingleProduct', { id }, 'Не вдалося завантажити товар', signal);

export const searchProducts = (query: string, page: number, pageSize: number, signal?: AbortSignal) =>
	get<ProductsPage>('/api/search', { query, page, pageSize }, 'Не вдалося виконати пошук', signal);

export const fetchRecommended = (limit: number, signal?: AbortSignal) =>
	get<ProductSummary[]>('/api/getRecommended', { limit }, 'Не вдалося завантажити рекомендації', signal);
