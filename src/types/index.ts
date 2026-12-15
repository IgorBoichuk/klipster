// Дані, які API віддає фронтенду. Сирі таблиці OpenCart описані в prisma/schema.prisma.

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
}

export interface FacetValue {
	value: string;
	count: number;
}

export type FilterKey = 'brand' | 'model' | 'place' | 'color';

export interface Facet {
	key: FilterKey;
	name: string;
	values: FacetValue[];
}

export type ActiveFilters = Partial<Record<FilterKey, string[]>>;

export interface ProductsPage {
	products: ProductSummary[];
	totalCount: number;
	page: number;
	pageSize: number;
}

export interface CategoryPage extends ProductsPage {
	category: CategoryRef;
	breadcrumbs: CategoryRef[];
	children: Category[];
	facets: Facet[];
}
