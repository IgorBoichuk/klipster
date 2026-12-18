import axios from 'axios';
import type { PublicPaymentState } from '@/types/payments';
import type {
	ActiveFilters,
	Category,
	CategoryPage,
	NpCity,
	NpDepartment,
	NpStreet,
	OrderRequest,
	OrderResult,
	ProductDetails,
	ProductsPage,
	ProductSummary,
} from '@/types';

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

export const fetchCategoryPage = (category: string, page: number, pageSize: number, filters: ActiveFilters, signal?: AbortSignal) =>
	get<CategoryPage>('/api/getProducts', { category, page, pageSize, ...filters }, 'Не вдалося завантажити товари', signal);

export const fetchSingleProduct = (id: number, signal?: AbortSignal) =>
	get<ProductDetails>('/api/getSingleProduct', { id }, 'Не вдалося завантажити товар', signal);

export const searchProducts = (query: string, page: number, pageSize: number, signal?: AbortSignal) =>
	get<ProductsPage>('/api/search', { query, page, pageSize }, 'Не вдалося виконати пошук', signal);

export const fetchProductsByIds = (ids: number[], signal?: AbortSignal) =>
	get<ProductSummary[]>('/api/getViewed', { ids: ids.join(',') }, 'Не вдалося завантажити товари', signal);

export const fetchRecommended = (limit: number, signal?: AbortSignal) =>
	get<ProductSummary[]>('/api/getRecommended', { limit }, 'Не вдалося завантажити рекомендації', signal);

// ---------- оформлення замовлення ----------

export const searchNpCities = (query: string, signal?: AbortSignal) =>
	get<NpCity[]>('/api/np/cities', { query }, 'Не вдалося завантажити міста', signal);

export const searchNpStreets = (city: string, query: string, signal?: AbortSignal) =>
	get<NpStreet[]>('/api/np/streets', { city, query }, 'Не вдалося завантажити вулиці', signal);

export const fetchNpDepartments = (city: string, postomats: boolean, signal?: AbortSignal) =>
	get<NpDepartment[]>('/api/np/departments', { city, postomats: postomats ? 1 : 0 }, 'Не вдалося завантажити відділення', signal);

/** Повторний перехід до онлайн-оплати замовлення */
export const startPayment = async (orderId: number, token: string): Promise<string> => {
	try {
		return (await http.post<{ url: string }>('/api/payments/start', { orderId, token })).data.url;
	} catch (error) {
		throw toError(error, 'Не вдалося перейти до оплати');
	}
};

/** Стан оплати за посиланням з токеном */
export const getPaymentState = async (orderId: number, token: string): Promise<PublicPaymentState> => {
	try {
		return (await http.get<PublicPaymentState>('/api/payments/status', { params: { order: orderId, t: token } })).data;
	} catch (error) {
		throw toError(error, 'Не вдалося отримати стан оплати');
	}
};

export const createOrder = async (order: OrderRequest): Promise<OrderResult> => {
	try {
		return (await http.post<OrderResult>('/api/orders', order)).data;
	} catch (error) {
		throw toError(error, 'Не вдалося оформити замовлення');
	}
};
