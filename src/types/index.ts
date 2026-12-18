// Дані, які API віддає фронтенду. Сирі таблиці OpenCart описані в prisma/schema.prisma.
import type { PaymentMethod } from './payments';

export interface CategoryRef {
	id: number;
	name: string;
	slug: string;
}

export interface Category extends CategoryRef {
	parentId: number; // 0 — кореневий розділ
	level: number; // 0 — розділ, 1+ — вкладені категорії
	image: string | null; // повний URL
	productCount: number; // товарів у категорії разом з підкатегоріями
}

export interface ProductSummary {
	id: number;
	name: string;
	sku: string; // артикул
	price: number;
	image: string | null; // повний URL
	inStock: boolean;
	stockStatus: string;
	url: string; // посилання на сторінку товару
	imageAlt: string; // alt фото: з адмінки або «назва бренд артикул»
}

// SEO-поля сторінки з адмінки (порожні — сайт підставить свої)
export interface SeoFields {
	metaTitle: string;
	metaDescription: string;
	h1: string;
	indexable: boolean; // false — <meta name="robots" content="noindex">
}

export interface ProductAttribute {
	name: string;
	value: string;
	// Якщо атрибут — це фільтр категорії: його ключ і окремі значення (кожне стає посиланням)
	filterKey?: FilterKey;
	values?: string[];
}

export interface ProductDetails extends ProductSummary {
	model: string;
	manufacturer: string | null;
	description: string; // очищений HTML
	images: string[]; // усі фото, перше — головне
	attributes: ProductAttribute[];
	breadcrumbs: CategoryRef[]; // шлях від розділу до категорії товару
	seo: SeoFields;
}

export interface FacetValue {
	value: string;
	count: number;
}

// brand, model, place, color або f<id характеристики> — див. FILTER_ALIASES у config.ts
export type FilterKey = string;

export interface Facet {
	key: FilterKey;
	name: string;
	values: FacetValue[];
}

export type ActiveFilters = Record<FilterKey, string[]>;

export interface ProductsPage {
	products: ProductSummary[];
	totalCount: number;
	page: number;
	pageSize: number;
}

export interface SearchPage extends ProductsPage {
	categories: CategoryRef[]; // категорії, назва яких підходить під запит
}

// ---------- оформлення замовлення ----------

export interface NpCity {
	ref: string;
	name: string;
	area: string; // область
	type: string; // місто / село / смт
}

/** Вулиця з довідника Нової Пошти (підказка в адресі кур'єрської доставки) */
export interface NpStreet {
	ref: string;
	name: string; // «вул. Хрещатик»
}

export interface NpDepartment {
	ref: string;
	number: number;
	name: string; // «Відділення №2: вул. Богатирська, 11»
	isPostomat: boolean;
}

export type DeliveryMethod = 'department' | 'courier';

export type CarrierChoice = 'novaposhta' | 'ukrposhta';

export interface OrderRequest {
	firstname: string;
	lastname: string;
	telephone: string;
	email?: string;
	carrier?: CarrierChoice; // без поля — Нова Пошта (як раніше)
	delivery: DeliveryMethod;
	cityRef: string; // Нова Пошта
	upCity?: string; // Укрпошта: населений пункт
	upPostcode?: string; // Укрпошта: індекс відділення
	departmentRef?: string; // для доставки у відділення
	address?: string; // для кур'єра: вулиця, будинок, квартира
	comment?: string;
	items: Array<{ id: number; quantity: number }>;
	paymentMethod?: PaymentMethod; // без поля — переказ за реквізитами (як раніше)
	website?: string; // пастка для ботів: людина це поле не бачить і не заповнює
}

export interface OrderResult {
	orderId: number;
	total: number;
	items: Array<{ id: number; name: string; sku: string; quantity: number; price: number; total: number }>;
	payment: { method: PaymentMethod; token: string; online: boolean };
	payUrl?: string; // сторінка оплати сервісу (для онлайн-оплати)
	payError?: string; // не вдалося перейти до оплати — замовлення все одно прийняте
}

export interface CategoryPage extends ProductsPage {
	category: CategoryRef;
	breadcrumbs: CategoryRef[];
	children: Category[];
	facets: Facet[];
	description: string; // очищений HTML опису категорії
	seo: SeoFields;
}
