/**
 * Каталог із бази OpenCart (myparts). Лише читання.
 *
 * Дерево категорій і легкий індекс товарів (категорії, атрибути для фільтрів, текст для пошуку)
 * завантажуються одним махом і кешуються на CACHE_TTL. Фільтрація, підрахунок значень фільтрів
 * і пошук відбуваються в пам'яті, а з бази дочитуються тільки товари поточної сторінки.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../prisma/lib/prisma';
import { decodeText, descriptionToHtml } from './html';
import { getShopSettings, isOrderable, type ShopSettings } from './settings';
import { safeDecode } from '@/config';
import type {
	ActiveFilters,
	Category,
	CategoryPage,
	CategoryRef,
	Facet,
	FilterKey,
	ProductDetails,
	ProductsPage,
	ProductSummary,
} from '@/types';

const LANGUAGE_ID = 1; // Українська — єдина мова в магазині
const STORE_ID = 0;
const HIDDEN_ATTRIBUTE_GROUP_IDS = [12]; // «Технічний параметр»: prom id, RZ ID, epic_id
const CACHE_TTL = 10 * 60 * 1000;
export const MAX_PAGE_SIZE = 100;

const IMAGE_BASE_URL = (process.env.IMAGE_BASE_URL || 'https://genox.com.ua/image/').replace(/\/?$/, '/');

// Атрибути OpenCart, за якими працюють фільтри на сторінці категорії
export const FILTERS: Array<{ key: FilterKey; attributeId: number; name: string }> = [
	{ key: 'brand', attributeId: 37, name: 'Марка автомобіля' },
	{ key: 'model', attributeId: 40, name: 'Модель автомобіля' },
	{ key: 'place', attributeId: 27, name: 'Місце встановлення' },
	{ key: 'color', attributeId: 25, name: 'Колір' },
];

// ---------- допоміжне ----------

const toNumber = (value: unknown): number => Number(value ?? 0);

export const imageUrl = (path: string | null | undefined): string | null =>
	path && path !== 'no_image.png' ? IMAGE_BASE_URL + encodeURI(path) : null;

const productSlug = (keyword: string | null, id: number) => {
	if (keyword?.endsWith(`-${id}`)) return keyword;
	return `${keyword || 'tovar'}-${id}`;
};

const byOrderThenName = <T extends { sortOrder: number; name: string }>(a: T, b: T) =>
	a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'uk');

/** Кеш з TTL; паралельні запити чекають на одне завантаження */
const cached = <T>(loader: () => Promise<T>) => {
	let value: { data: T; loadedAt: number } | null = null;
	let pending: Promise<T> | null = null;
	return (): Promise<T> => {
		if (value && Date.now() - value.loadedAt < CACHE_TTL) return Promise.resolve(value.data);
		if (!pending) {
			pending = loader()
				.then(data => {
					value = { data, loadedAt: Date.now() };
					return data;
				})
				.finally(() => {
					pending = null;
				});
		}
		return pending;
	};
};

// ---------- дерево категорій ----------

interface CategoryNode extends Category {
	sortOrder: number;
	children: CategoryNode[];
	parent: CategoryNode | null;
}

interface CategoryTree {
	byId: Map<number, CategoryNode>;
	bySlug: Map<string, CategoryNode>;
	list: Category[]; // лише категорії з товарами, у порядку дерева
}

const toCategory = ({ id, parentId, level, name, slug, image, productCount }: CategoryNode): Category => ({
	id,
	parentId,
	level,
	name,
	slug,
	image,
	productCount,
});

const toRef = ({ id, name, slug }: CategoryNode): CategoryRef => ({ id, name, slug });

const breadcrumbsOf = (node: CategoryNode | null | undefined): CategoryRef[] => {
	const path: CategoryRef[] = [];
	for (let current = node ?? null; current; current = current.parent) path.unshift(toRef(current));
	return path;
};

const getCategoryTree = cached(async (): Promise<CategoryTree> => {
	const [rows, counts] = await Promise.all([
		prisma.$queryRaw<Array<{ id: number; parentId: number; sortOrder: number; image: string | null; name: string; slug: string | null }>>`
			SELECT c.category_id AS id, c.parent_id AS parentId, c.sort_order AS sortOrder, c.image, cd.name, su.keyword AS slug
			FROM oc_category c
			JOIN oc_category_description cd ON cd.category_id = c.category_id AND cd.language_id = ${LANGUAGE_ID}
			JOIN oc_category_to_store cs ON cs.category_id = c.category_id AND cs.store_id = ${STORE_ID}
			LEFT JOIN oc_seo_url su ON su.query = CONCAT('category_id=', c.category_id)
				AND su.store_id = ${STORE_ID} AND su.language_id = ${LANGUAGE_ID}
			WHERE c.status = 1`,
		prisma.$queryRaw<Array<{ categoryId: number; total: bigint }>>`
			SELECT pc.category_id AS categoryId, COUNT(*) AS total
			FROM oc_product_to_category pc
			JOIN oc_product p ON p.product_id = pc.product_id AND p.status = 1
			GROUP BY pc.category_id`,
	]);

	const directCounts = new Map(counts.map(row => [toNumber(row.categoryId), toNumber(row.total)]));
	const byId = new Map<number, CategoryNode>();

	for (const row of rows) {
		const id = toNumber(row.id);
		byId.set(id, {
			id,
			parentId: toNumber(row.parentId),
			sortOrder: toNumber(row.sortOrder),
			name: decodeText(row.name),
			slug: row.slug || `c${id}`,
			image: imageUrl(row.image),
			productCount: directCounts.get(id) ?? 0,
			level: 0,
			children: [],
			parent: null,
		});
	}

	const roots: CategoryNode[] = [];
	for (const node of byId.values()) {
		const parent = byId.get(node.parentId);
		if (parent) {
			node.parent = parent;
			parent.children.push(node);
		} else if (node.parentId === 0) {
			roots.push(node);
		}
		// Категорія з вимкненим батьком недосяжна — як і в самому OpenCart
	}

	// Рахуємо товари всієї гілки, рівень і фото (якщо свого немає — беремо з підкатегорії)
	const finalize = (node: CategoryNode, level: number): void => {
		node.level = level;
		node.children.sort(byOrderThenName);
		for (const child of node.children) {
			finalize(child, level + 1);
			node.productCount += child.productCount;
			node.image ??= child.image;
		}
	};
	roots.sort(byOrderThenName);
	roots.forEach(root => finalize(root, 0));

	// Порожні категорії не показуємо
	const list: Category[] = [];
	const bySlug = new Map<string, CategoryNode>();
	const collect = (node: CategoryNode) => {
		if (node.productCount === 0) return;
		list.push(toCategory(node));
		bySlug.set(node.slug, node);
		bySlug.set(String(node.id), node);
		node.children.forEach(collect);
	};
	roots.forEach(collect);

	return { byId, bySlug, list };
});

// ---------- індекс товарів ----------

interface IndexedProduct {
	id: number;
	categoryIds: number[]; // перша — основна категорія товару
	orderable: boolean;
	sku: string;
	searchText: string;
	attrs: Partial<Record<FilterKey, string[]>>;
}

interface ProductIndex {
	list: IndexedProduct[]; // спершу ті, що можна замовити, далі за sort_order і назвою
	byId: Map<number, IndexedProduct>;
}

// "Audi, BMW" → ["Audi", "BMW"]
const splitValues = (text: string) =>
	decodeText(text)
		.split(',')
		.map(value => value.trim())
		.filter(Boolean);

const getProductIndex = cached(async (): Promise<ProductIndex> => {
	const filterAttributeIds = FILTERS.map(filter => filter.attributeId);

	const [settings, products, links, attributes] = await Promise.all([
		getShopSettings(),
		prisma.$queryRaw<
			Array<{ id: number; sku: string; model: string; quantity: number; stockStatusId: number; sortOrder: number; name: string }>
		>`
			SELECT p.product_id AS id, p.sku, p.model, p.quantity, p.stock_status_id AS stockStatusId,
				p.sort_order AS sortOrder, pd.name
			FROM oc_product p
			JOIN oc_product_description pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			JOIN oc_product_to_store ps ON ps.product_id = p.product_id AND ps.store_id = ${STORE_ID}
			WHERE p.status = 1`,
		prisma.$queryRaw<Array<{ productId: number; categoryId: number; main: number | boolean }>>`
			SELECT product_id AS productId, category_id AS categoryId, main_category AS main FROM oc_product_to_category`,
		prisma.$queryRaw<Array<{ productId: number; attributeId: number; text: string }>>`
			SELECT product_id AS productId, attribute_id AS attributeId, text
			FROM oc_product_attribute
			WHERE language_id = ${LANGUAGE_ID} AND attribute_id IN (${Prisma.join(filterAttributeIds)})`,
	]);

	const categoriesByProduct = new Map<number, number[]>();
	for (const link of links) {
		const productId = toNumber(link.productId);
		const categoryId = toNumber(link.categoryId);
		const list = categoriesByProduct.get(productId) ?? [];
		if (link.main) list.unshift(categoryId);
		else list.push(categoryId);
		categoriesByProduct.set(productId, list);
	}

	// У базі одне значення буває записане по-різному ("KIA", "Kia", " Toyota") —
	// зводимо їх до найчастішого написання
	const keyByAttribute = new Map(FILTERS.map(filter => [filter.attributeId, filter.key]));
	const spellings = new Map<string, Map<string, number>>(); // "brand|kia" → {"Kia": 251, "KIA": 40}
	const rawValues: Array<{ productId: number; key: FilterKey; values: string[] }> = [];

	for (const row of attributes) {
		const key = keyByAttribute.get(toNumber(row.attributeId));
		if (!key) continue;
		const values = splitValues(row.text);
		rawValues.push({ productId: toNumber(row.productId), key, values });
		for (const value of values) {
			const id = `${key}|${value.toLowerCase()}`;
			const variants = spellings.get(id) ?? new Map<string, number>();
			variants.set(value, (variants.get(value) ?? 0) + 1);
			spellings.set(id, variants);
		}
	}

	const canonical = new Map<string, string>();
	for (const [id, variants] of spellings) {
		canonical.set(id, [...variants.entries()].sort((a, b) => b[1] - a[1])[0][0]);
	}

	const attrsByProduct = new Map<number, Partial<Record<FilterKey, string[]>>>();
	for (const { productId, key, values } of rawValues) {
		const attrs = attrsByProduct.get(productId) ?? {};
		const normalized = values.map(value => canonical.get(`${key}|${value.toLowerCase()}`) ?? value);
		attrs[key] = Array.from(new Set([...(attrs[key] ?? []), ...normalized]));
		attrsByProduct.set(productId, attrs);
	}

	const sorted = products
		.map(row => {
			const id = toNumber(row.id);
			const name = decodeText(row.name);
			return {
				name,
				sortOrder: toNumber(row.sortOrder),
				product: {
					id,
					categoryIds: categoriesByProduct.get(id) ?? [],
					orderable: isOrderable(toNumber(row.quantity), toNumber(row.stockStatusId), settings),
					sku: row.sku.trim(),
					searchText: `${name} ${row.sku} ${row.model}`.toLowerCase(),
					attrs: attrsByProduct.get(id) ?? {},
				} satisfies IndexedProduct,
			};
		})
		.sort(
			(a, b) =>
				Number(b.product.orderable) - Number(a.product.orderable) ||
				a.sortOrder - b.sortOrder ||
				a.name.localeCompare(b.name, 'uk')
		)
		.map(item => item.product);

	return { list: sorted, byId: new Map(sorted.map(product => [product.id, product])) };
});

// ---------- дані товарів для сторінки ----------

interface ProductRow {
	id: number;
	sku: string;
	price: Prisma.Decimal | number;
	quantity: number;
	image: string | null;
	name: string;
	stockStatusId: number;
	stockStatus: string | null;
	keyword: string | null;
}

const toSummary = (row: ProductRow, categorySlug: string, settings: ShopSettings): ProductSummary => {
	const id = toNumber(row.id);
	const inStock = toNumber(row.quantity) > 0;
	return {
		id,
		name: decodeText(row.name),
		sku: row.sku.trim(),
		price: toNumber(row.price),
		image: imageUrl(row.image),
		inStock: isOrderable(toNumber(row.quantity), toNumber(row.stockStatusId), settings),
		// Як в OpenCart: якщо товар є на складі — «В наявності», інакше — статус із адмінки
		stockStatus: inStock ? 'В наявності' : row.stockStatus || 'Немає в наявності',
		url: `/categories/${encodeURIComponent(categorySlug)}/${encodeURIComponent(productSlug(row.keyword, id))}`,
	};
};

const productCategorySlug = (tree: CategoryTree, index: ProductIndex, productId: number) => {
	const categoryId = index.byId.get(productId)?.categoryIds[0];
	return (categoryId && tree.byId.get(categoryId)?.slug) || 'tovary';
};

/** Дочитує з бази товари за id і повертає їх у тому ж порядку */
const loadSummaries = async (ids: number[]): Promise<ProductSummary[]> => {
	if (ids.length === 0) return [];
	const [tree, index, settings, rows] = await Promise.all([
		getCategoryTree(),
		getProductIndex(),
		getShopSettings(),
		prisma.$queryRaw<ProductRow[]>`
			SELECT p.product_id AS id, p.sku, p.price, p.quantity, p.image, p.stock_status_id AS stockStatusId,
				pd.name, ss.name AS stockStatus, su.keyword
			FROM oc_product p
			JOIN oc_product_description pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			LEFT JOIN oc_stock_status ss ON ss.stock_status_id = p.stock_status_id AND ss.language_id = ${LANGUAGE_ID}
			LEFT JOIN oc_seo_url su ON su.query = CONCAT('product_id=', p.product_id)
				AND su.store_id = ${STORE_ID} AND su.language_id = ${LANGUAGE_ID}
			WHERE p.product_id IN (${Prisma.join(ids)})`,
	]);
	const byId = new Map(rows.map(row => [toNumber(row.id), row]));
	return ids
		.map(id => byId.get(id))
		.filter((row): row is ProductRow => Boolean(row))
		.map(row => toSummary(row, productCategorySlug(tree, index, toNumber(row.id)), settings));
};

const paginate = async (ids: number[], page: number, pageSize: number): Promise<ProductsPage> => {
	const size = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
	const start = (page - 1) * size;
	return {
		products: await loadSummaries(ids.slice(start, start + size)),
		totalCount: ids.length,
		page,
		pageSize: size,
	};
};

/**
 * В описах товарів є посилання на інші товари й категорії старого магазину
 * (https://genox.com.ua/.../<seo-адреса>). Перенаправляємо їх на сторінки цього сайту.
 */
const OLD_SHOP_LINK = /href="https?:\/\/(?:www\.)?genox\.com\.ua\/([^"?#]*)[^"]*"/gi;

const rewriteShopLinks = (html: string, tree: CategoryTree, index: ProductIndex) =>
	html.replace(OLD_SHOP_LINK, (match, path: string) => {
		const keyword = safeDecode(path.replace(/\/+$/, '').split('/').pop() ?? '');
		if (!keyword) return 'href="/"';

		const productId = Number(keyword.match(/-(\d+)$/)?.[1]);
		if (productId && index.byId.has(productId)) {
			const categorySlug = productCategorySlug(tree, index, productId);
			return `href="/categories/${encodeURIComponent(categorySlug)}/${encodeURIComponent(keyword)}"`;
		}

		const category = tree.bySlug.get(keyword);
		return category ? `href="/categories/${encodeURIComponent(category.slug)}"` : match;
	});

// ---------- публічні функції для API ----------

export const getCategories = async (): Promise<Category[]> => (await getCategoryTree()).list;

const matchesFilters = (product: IndexedProduct, filters: ActiveFilters, skip?: FilterKey) =>
	FILTERS.every(({ key }) => {
		const selected = filters[key];
		if (key === skip || !selected?.length) return true;
		return product.attrs[key]?.some(value => selected.includes(value)) ?? false;
	});

export const getCategoryPage = async (
	slug: string,
	page: number,
	pageSize: number,
	filters: ActiveFilters
): Promise<CategoryPage | null> => {
	const [tree, index] = await Promise.all([getCategoryTree(), getProductIndex()]);
	const node = tree.bySlug.get(slug);
	if (!node) return null;

	// Товари всієї гілки: категорії та всіх її підкатегорій
	const branch = new Set<number>();
	const walk = (current: CategoryNode) => {
		branch.add(current.id);
		current.children.forEach(walk);
	};
	walk(node);
	const inBranch = index.list.filter(product => product.categoryIds.some(id => branch.has(id)));

	// Значення кожного фільтра рахуємо з урахуванням інших вибраних фільтрів
	const facets: Facet[] = FILTERS.map(({ key, name }) => {
		const counts = new Map<string, number>();
		for (const product of inBranch) {
			if (!matchesFilters(product, filters, key)) continue;
			for (const value of product.attrs[key] ?? []) counts.set(value, (counts.get(value) ?? 0) + 1);
		}
		// Вибрані значення лишаються в списку, навіть якщо інші фільтри дають 0
		for (const value of filters[key] ?? []) if (!counts.has(value)) counts.set(value, 0);
		const values = [...counts.entries()]
			.map(([value, count]) => ({ value, count }))
			.sort((a, b) => a.value.localeCompare(b.value, 'uk'));
		return { key, name, values };
	});

	const ids = inBranch.filter(product => matchesFilters(product, filters)).map(product => product.id);

	return {
		...(await paginate(ids, page, pageSize)),
		category: toRef(node),
		breadcrumbs: breadcrumbsOf(node),
		children: node.children.filter(child => child.productCount > 0).map(toCategory),
		facets,
	};
};

export const searchProducts = async (query: string, page: number, pageSize: number): Promise<ProductsPage> => {
	const terms = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
	if (terms.length === 0) return { products: [], totalCount: 0, page, pageSize };

	const index = await getProductIndex();
	const exact = query.trim().toLowerCase();
	const ids = index.list
		.filter(product => terms.every(term => product.searchText.includes(term)))
		// Точний збіг артикула — першим
		.sort((a, b) => Number(b.sku.toLowerCase() === exact) - Number(a.sku.toLowerCase() === exact))
		.map(product => product.id);

	return paginate(ids, page, pageSize);
};

export const getRecommendedProducts = async (limit: number): Promise<ProductSummary[]> => {
	const rows = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT p.product_id AS id
		FROM oc_product p
		JOIN oc_product_to_store ps ON ps.product_id = p.product_id AND ps.store_id = ${STORE_ID}
		WHERE p.status = 1 AND p.quantity > 0 AND p.price > 0 AND p.image <> ''
		ORDER BY p.viewed DESC, p.date_added DESC
		LIMIT ${limit}`;
	return loadSummaries(rows.map(row => toNumber(row.id)));
};

export const getProduct = async (id: number): Promise<ProductDetails | null> => {
	const [tree, index, settings, rows, images, attributes] = await Promise.all([
		getCategoryTree(),
		getProductIndex(),
		getShopSettings(),
		prisma.$queryRaw<Array<ProductRow & { model: string; description: string; manufacturer: string | null }>>`
			SELECT p.product_id AS id, p.sku, p.model, p.price, p.quantity, p.image, p.stock_status_id AS stockStatusId,
				pd.name, pd.description, ss.name AS stockStatus, su.keyword, m.name AS manufacturer
			FROM oc_product p
			JOIN oc_product_description pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			LEFT JOIN oc_stock_status ss ON ss.stock_status_id = p.stock_status_id AND ss.language_id = ${LANGUAGE_ID}
			LEFT JOIN oc_manufacturer m ON m.manufacturer_id = p.manufacturer_id
			LEFT JOIN oc_seo_url su ON su.query = CONCAT('product_id=', p.product_id)
				AND su.store_id = ${STORE_ID} AND su.language_id = ${LANGUAGE_ID}
			WHERE p.product_id = ${id} AND p.status = 1`,
		prisma.$queryRaw<Array<{ image: string | null }>>`
			SELECT image FROM oc_product_image WHERE product_id = ${id} ORDER BY sort_order, product_image_id`,
		prisma.$queryRaw<Array<{ attributeId: number; name: string; text: string }>>`
			SELECT pa.attribute_id AS attributeId, ad.name, pa.text
			FROM oc_product_attribute pa
			JOIN oc_attribute a ON a.attribute_id = pa.attribute_id
			JOIN oc_attribute_description ad ON ad.attribute_id = pa.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			LEFT JOIN oc_attribute_group ag ON ag.attribute_group_id = a.attribute_group_id
			WHERE pa.product_id = ${id} AND pa.language_id = ${LANGUAGE_ID}
				AND a.attribute_group_id NOT IN (${Prisma.join(HIDDEN_ATTRIBUTE_GROUP_IDS)})
			ORDER BY ag.sort_order, a.sort_order, ad.name`,
	]);

	const row = rows[0];
	if (!row) return null;

	const categoryId = index.byId.get(id)?.categoryIds[0];
	const category = categoryId ? tree.byId.get(categoryId) : undefined;
	const summary = toSummary(row, category?.slug ?? 'tovary', settings);

	const allImages = [summary.image, ...images.map(item => imageUrl(item.image))].filter(
		(url): url is string => Boolean(url)
	);

	return {
		...summary,
		model: decodeText(row.model),
		manufacturer: row.manufacturer ? decodeText(row.manufacturer) : null,
		description: rewriteShopLinks(descriptionToHtml(row.description), tree, index),
		images: Array.from(new Set(allImages)),
		attributes: attributes
			.map(attribute => {
				const name = decodeText(attribute.name);
				const value = decodeText(attribute.text);
				const filterKey = FILTERS.find(filter => filter.attributeId === toNumber(attribute.attributeId))?.key;
				// Для атрибутів-фільтрів беремо значення з індексу: вони вже розбиті по комах
				// і зведені до того ж написання, що й у фільтрах категорії
				const values = filterKey ? index.byId.get(id)?.attrs[filterKey] : undefined;
				return filterKey && values?.length ? { name, value, filterKey, values } : { name, value };
			})
			.filter(attribute => attribute.value),
		breadcrumbs: breadcrumbsOf(category),
	};
};
