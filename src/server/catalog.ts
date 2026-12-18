/**
 * Каталог магазину для вітрини. Лише читання.
 *
 * Дерево категорій і легкий індекс товарів (категорії, атрибути для фільтрів, текст для пошуку)
 * завантажуються одним махом і кешуються на CACHE_TTL. Фільтрація, підрахунок значень фільтрів
 * і пошук відбуваються в пам'яті, а з бази дочитуються тільки товари поточної сторінки.
 *
 * Які характеристики показувати в товарі і які з них фільтри, задається в адмінці для категорії
 * (таблиця app_category_attribute). Категорія без власних налаштувань бере їх у найближчого батька,
 * а якщо їх немає ніде — показуються всі характеристики, крім технічних, і основні фільтри.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../prisma/lib/prisma';
import { decodeText, descriptionToHtml } from './html';
import { getShopSettings, isOrderable, type ShopSettings } from './settings';
import { ensureSiteTables } from './schema';
import { cached as cachedIn, invalidateCache } from './cache';
import { imageBase, oldShopLink } from './siteRuntime';
import { FILTER_ALIASES, filterKeyOf, safeDecode } from '@/config';
import type {
	ActiveFilters,
	Category,
	CategoryPage,
	CategoryRef,
	Facet,
	ProductDetails,
	SearchPage,
	SeoFields,
	ProductsPage,
	ProductSummary,
} from '@/types';
import { T, A } from '@/server/tables';

const LANGUAGE_ID = 1; // Українська — єдина мова в магазині
const STORE_ID = 0;
export const MAX_PAGE_SIZE = 100;

// Фільтри категорій, для яких в адмінці ще нічого не налаштовано
const DEFAULT_FILTER_IDS = Object.values(FILTER_ALIASES);

// ---------- допоміжне ----------

const toNumber = (value: unknown): number => Number(value ?? 0);

// Шлях від папки image/ OpenCart або повне посилання (фото з прайсу постачальника)
// «/images/…» — фото, збережені самим сайтом (імпорт, адмінка); решта — з папки image/ OpenCart
export const imageUrl = (path: string | null | undefined): string | null =>
	!path || path === 'no_image.png'
		? null
		: /^https?:\/\//i.test(path)
			? path
			: path.startsWith('/')
				? encodeURI(path)
				: imageBase() + encodeURI(path);

const productSlug = (keyword: string | null, id: number) => {
	if (keyword?.endsWith(`-${id}`)) return keyword;
	return `${keyword || 'tovar'}-${id}`;
};

const byOrderThenName = <T extends { sortOrder: number; name: string }>(a: T, b: T) =>
	a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'uk');

/** Скидає кеш каталогу після змін в адмінці */
export const invalidateCatalog = () => invalidateCache('catalog');

// ---------- дерево категорій ----------

interface CategoryNode extends Category {
	sortOrder: number;
	children: CategoryNode[];
	parent: CategoryNode | null;
	description: string;
	seo: SeoFields;
}

// У OpenCart (ocStore) noindex = 1 означає «індексувати», 0 — «не індексувати»
const isIndexable = (noindex: unknown) => toNumber(noindex) !== 0;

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

const getCategoryTree = cachedIn('catalog', async (): Promise<CategoryTree> => {
	const [rows, counts] = await Promise.all([
		prisma.$queryRaw<
			Array<{
				id: number;
				parentId: number;
				sortOrder: number;
				image: string | null;
				name: string;
				slug: string | null;
				description: string | null;
				metaTitle: string | null;
				metaDescription: string | null;
				metaH1: string | null;
				noindex: number;
			}>
		>`
			SELECT c.category_id AS id, c.parent_id AS parentId, c.sort_order AS sortOrder, c.image, cd.name, su.keyword AS slug,
				cd.description, cd.meta_title AS metaTitle, cd.meta_description AS metaDescription, cd.meta_h1 AS metaH1, c.noindex
			FROM ${T.category} c
			JOIN ${T.category_description} cd ON cd.category_id = c.category_id AND cd.language_id = ${LANGUAGE_ID}
			JOIN ${T.category_to_store} cs ON cs.category_id = c.category_id AND cs.store_id = ${STORE_ID}
			LEFT JOIN ${T.seo_url} su ON su.query = CONCAT('category_id=', c.category_id)
				AND su.store_id = ${STORE_ID} AND su.language_id = ${LANGUAGE_ID}
			WHERE c.status = 1`,
		prisma.$queryRaw<Array<{ categoryId: number; total: bigint }>>`
			SELECT pc.category_id AS categoryId, COUNT(*) AS total
			FROM ${T.product_to_category} pc
			JOIN ${T.product} p ON p.product_id = pc.product_id AND p.status = 1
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
			description: descriptionToHtml(row.description),
			seo: {
				metaTitle: decodeText(row.metaTitle),
				metaDescription: decodeText(row.metaDescription),
				h1: decodeText(row.metaH1),
				indexable: isIndexable(row.noindex),
			},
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
	attrs: Map<number, string[]>; // attribute_id → значення (лише характеристики, що є фільтрами)
}

interface CategoryAttributeSetting {
	attributeId: number;
	showInProduct: boolean;
	isFilter: boolean;
	sortOrder: number;
}

interface AttributeMeta {
	names: Map<number, string>;
	hidden: Set<number>; // характеристики з груп, вимкнених для сайту (attribute_group.show_on_site = 0)
	settings: Map<number, Map<number, CategoryAttributeSetting>>; // category_id → attribute_id → налаштування
}

interface ProductIndex {
	list: IndexedProduct[]; // спершу ті, що можна замовити, далі за sort_order і назвою
	byId: Map<number, IndexedProduct>;
	meta: AttributeMeta; // в одному кеші з індексом, щоб фільтри й значення завжди збігалися
}

const loadAttributeMeta = async (): Promise<AttributeMeta> => {
	await ensureSiteTables();
	const [attributes, rows] = await Promise.all([
		prisma.$queryRaw<Array<{ id: number; shown: number; name: string }>>`
			SELECT a.attribute_id AS id, IFNULL(ag.show_on_site, 1) AS shown, ad.name
			FROM ${T.attribute} a
			JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.attribute_group} ag ON ag.attribute_group_id = a.attribute_group_id`,
		prisma.$queryRaw<Array<{ categoryId: number; attributeId: number; isShown: number; isFilter: number; sortOrder: number }>>`
			SELECT category_id AS categoryId, attribute_id AS attributeId, show_in_product AS isShown,
				is_filter AS isFilter, sort_order AS sortOrder
			FROM ${A.category_attribute}`,
	]);

	const settings = new Map<number, Map<number, CategoryAttributeSetting>>();
	for (const row of rows) {
		const categoryId = toNumber(row.categoryId);
		const attributeId = toNumber(row.attributeId);
		const forCategory = settings.get(categoryId) ?? new Map<number, CategoryAttributeSetting>();
		forCategory.set(attributeId, {
			attributeId,
			showInProduct: Boolean(toNumber(row.isShown)),
			isFilter: Boolean(toNumber(row.isFilter)),
			sortOrder: toNumber(row.sortOrder),
		});
		settings.set(categoryId, forCategory);
	}

	return {
		names: new Map(attributes.map(row => [toNumber(row.id), decodeText(row.name)])),
		hidden: new Set(attributes.filter(row => !toNumber(row.shown)).map(row => toNumber(row.id))),
		settings,
	};
};

/** Налаштування категорії або найближчого батька, у якого вони є */
const effectiveSettings = (node: CategoryNode | null | undefined, meta: AttributeMeta) => {
	for (let current = node ?? null; current; current = current.parent) {
		const settings = meta.settings.get(current.id);
		if (settings?.size) return settings;
	}
	return null;
};

/** attribute_id фільтрів категорії в порядку показу */
const filterIdsOf = (node: CategoryNode | null | undefined, meta: AttributeMeta): number[] => {
	const settings = effectiveSettings(node, meta);
	if (!settings) return DEFAULT_FILTER_IDS;
	return [...settings.values()]
		.filter(setting => setting.isFilter)
		.sort((a, b) => a.sortOrder - b.sortOrder || (meta.names.get(a.attributeId) ?? '').localeCompare(meta.names.get(b.attributeId) ?? '', 'uk'))
		.map(setting => setting.attributeId);
};

/** Чи показувати характеристику в картці товару цієї категорії */
const isAttributeVisible = (attributeId: number, node: CategoryNode | null | undefined, meta: AttributeMeta) => {
	const setting = effectiveSettings(node, meta)?.get(attributeId);
	// Нові характеристики, яких ще немає в налаштуваннях, показуємо — крім груп, вимкнених для сайту
	return setting ? setting.showInProduct : !meta.hidden.has(attributeId);
};

// "Audi, BMW" → ["Audi", "BMW"]
const splitValues = (text: string) =>
	decodeText(text)
		.split(',')
		.map(value => value.trim())
		.filter(Boolean);

const getProductIndex = cachedIn('catalog', async (): Promise<ProductIndex> => {
	const meta = await loadAttributeMeta();
	// Значення потрібні тільки для характеристик, які хоч у якійсь категорії є фільтрами
	const filterAttributeIds = new Set(DEFAULT_FILTER_IDS);
	for (const forCategory of meta.settings.values()) {
		for (const setting of forCategory.values()) if (setting.isFilter) filterAttributeIds.add(setting.attributeId);
	}

	const [settings, products, links, attributes] = await Promise.all([
		getShopSettings(),
		prisma.$queryRaw<Array<{ id: number; sku: string; model: string; quantity: number; stockStatusId: number; sortOrder: number; name: string }>>`
			SELECT p.product_id AS id, p.sku, p.model, p.quantity, p.stock_status_id AS stockStatusId,
				p.sort_order AS sortOrder, pd.name
			FROM ${T.product} p
			JOIN ${T.product_description} pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			JOIN ${T.product_to_store} ps ON ps.product_id = p.product_id AND ps.store_id = ${STORE_ID}
			WHERE p.status = 1`,
		prisma.$queryRaw<Array<{ productId: number; categoryId: number; main: number | boolean }>>`
			SELECT product_id AS productId, category_id AS categoryId, main_category AS main FROM ${T.product_to_category}`,
		prisma.$queryRaw<Array<{ productId: number; attributeId: number; text: string }>>`
			SELECT product_id AS productId, attribute_id AS attributeId, text
			FROM ${T.product_attribute}
			WHERE language_id = ${LANGUAGE_ID} AND attribute_id IN (${Prisma.join([...filterAttributeIds])})`,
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
	const spellings = new Map<string, Map<string, number>>(); // "37|kia" → {"Kia": 251, "KIA": 40}
	const rawValues: Array<{ productId: number; attributeId: number; values: string[] }> = [];

	for (const row of attributes) {
		const attributeId = toNumber(row.attributeId);
		const values = splitValues(row.text);
		rawValues.push({ productId: toNumber(row.productId), attributeId, values });
		for (const value of values) {
			const id = `${attributeId}|${value.toLowerCase()}`;
			const variants = spellings.get(id) ?? new Map<string, number>();
			variants.set(value, (variants.get(value) ?? 0) + 1);
			spellings.set(id, variants);
		}
	}

	const canonical = new Map<string, string>();
	for (const [id, variants] of spellings) {
		canonical.set(id, [...variants.entries()].sort((a, b) => b[1] - a[1])[0][0]);
	}

	const attrsByProduct = new Map<number, Map<number, string[]>>();
	for (const { productId, attributeId, values } of rawValues) {
		const attrs = attrsByProduct.get(productId) ?? new Map<number, string[]>();
		const normalized = values.map(value => canonical.get(`${attributeId}|${value.toLowerCase()}`) ?? value);
		attrs.set(attributeId, Array.from(new Set([...(attrs.get(attributeId) ?? []), ...normalized])));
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
					attrs: attrsByProduct.get(id) ?? new Map<number, string[]>(),
				} satisfies IndexedProduct,
			};
		})
		.sort((a, b) => Number(b.product.orderable) - Number(a.product.orderable) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'uk'))
		.map(item => item.product);

	return { list: sorted, byId: new Map(sorted.map(product => [product.id, product])), meta };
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
	manufacturer: string | null;
	imageAlt: string | null;
}

/** alt фото: заданий в адмінці або «назва бренд артикул» */
const altOf = (row: ProductRow) =>
	decodeText(row.imageAlt) || [decodeText(row.name), row.manufacturer ? decodeText(row.manufacturer) : '', row.sku.trim()].filter(Boolean).join(' ');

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
		stockStatus: inStock ? `В наявності (${toNumber(row.quantity)} шт.)` : row.stockStatus || 'Немає в наявності',
		url: `/categories/${encodeURIComponent(categorySlug)}/${encodeURIComponent(productSlug(row.keyword, id))}`,
		imageAlt: altOf(row),
	};
};

const productCategorySlug = (tree: CategoryTree, index: ProductIndex, productId: number) => {
	const categoryId = index.byId.get(productId)?.categoryIds[0];
	return (categoryId && tree.byId.get(categoryId)?.slug) || 'tovary';
};

/** Дочитує з бази товари за id і повертає їх у тому ж порядку */
const loadSummaries = async (ids: number[]): Promise<ProductSummary[]> => {
	if (ids.length === 0) return [];
	await ensureSiteTables();
	const [tree, index, settings, rows] = await Promise.all([
		getCategoryTree(),
		getProductIndex(),
		getShopSettings(),
		prisma.$queryRaw<ProductRow[]>`
			SELECT p.product_id AS id, p.sku, p.price, p.quantity, p.image, p.stock_status_id AS stockStatusId,
				pd.name, ss.name AS stockStatus, su.keyword, m.name AS manufacturer, ks.image_alt AS imageAlt
			FROM ${T.product} p
			JOIN ${T.product_description} pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.stock_status} ss ON ss.stock_status_id = p.stock_status_id AND ss.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.manufacturer} m ON m.manufacturer_id = p.manufacturer_id
			LEFT JOIN ${A.product_seo} ks ON ks.product_id = p.product_id
			LEFT JOIN ${T.seo_url} su ON su.query = CONCAT('product_id=', p.product_id)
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
 * В описах товарів бувають посилання на інші товари й категорії старого магазину
 * (https://old-shop.com/.../<seo-адреса>; домени — в налаштуваннях сайту). Перенаправляємо їх на сторінки цього сайту.
 */
const rewriteShopLinks = (html: string, tree: CategoryTree, index: ProductIndex) => {
	const pattern = oldShopLink();
	if (!pattern) return html;
	return html.replace(pattern, (match, path: string) => {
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
};

// ---------- публічні функції для API ----------

export const getCategories = async (): Promise<Category[]> => (await getCategoryTree()).list;

interface ActiveFilter {
	attributeId: number;
	key: string;
	selected: string[];
}

const matchesFilters = (product: IndexedProduct, filters: ActiveFilter[], skipAttributeId?: number) =>
	filters.every(({ attributeId, selected }) => {
		if (attributeId === skipAttributeId || selected.length === 0) return true;
		return product.attrs.get(attributeId)?.some(value => selected.includes(value)) ?? false;
	});

export const getCategoryPage = async (slug: string, page: number, pageSize: number, filters: ActiveFilters): Promise<CategoryPage | null> => {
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

	// Фільтри з налаштувань категорії; вибрані в URL фільтри, яких тут немає, ігноруємо
	const active: ActiveFilter[] = filterIdsOf(node, index.meta).map(attributeId => {
		const key = filterKeyOf(attributeId);
		return { attributeId, key, selected: filters[key] ?? [] };
	});

	// Значення кожного фільтра рахуємо з урахуванням інших вибраних фільтрів
	const facets: Facet[] = active.map(({ attributeId, key, selected }) => {
		const counts = new Map<string, number>();
		for (const product of inBranch) {
			if (!matchesFilters(product, active, attributeId)) continue;
			for (const value of product.attrs.get(attributeId) ?? []) counts.set(value, (counts.get(value) ?? 0) + 1);
		}
		// Вибрані значення лишаються в списку, навіть якщо інші фільтри дають 0
		for (const value of selected) if (!counts.has(value)) counts.set(value, 0);
		const values = [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value, 'uk'));
		return { key, name: index.meta.names.get(attributeId) ?? key, values };
	});

	const ids = inBranch.filter(product => matchesFilters(product, active)).map(product => product.id);

	return {
		...(await paginate(ids, page, pageSize)),
		category: toRef(node),
		breadcrumbs: breadcrumbsOf(node),
		children: node.children.filter(child => child.productCount > 0).map(toCategory),
		facets,
		description: rewriteShopLinks(node.description, tree, index),
		seo: node.seo,
	};
};

/**
 * Пошук за артикулом, назвою товару і назвою категорії. Спершу — точний збіг артикула,
 * далі товари, у назві/артикулі яких є всі слова, далі ті, що знайшлися через назву категорії.
 */
export const searchProducts = async (query: string, page: number, pageSize: number): Promise<SearchPage> => {
	const terms = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
	if (terms.length === 0) return { products: [], totalCount: 0, page, pageSize, categories: [] };

	const [tree, index] = await Promise.all([getCategoryTree(), getProductIndex()]);
	const exact = query.trim().toLowerCase();

	// Текст категорії — назви всього шляху: «автозапчастини кріплення кліпси»
	const categoryText = new Map<number, string>();
	const textOfCategory = (id: number) => {
		let text = categoryText.get(id);
		if (text === undefined) {
			text = breadcrumbsOf(tree.byId.get(id))
				.map(item => item.name)
				.join(' ')
				.toLowerCase();
			categoryText.set(id, text);
		}
		return text;
	};

	const scored: Array<{ id: number; score: number }> = [];
	for (const product of index.list) {
		let score = 0;
		if (product.sku.toLowerCase() === exact) score = 3;
		else if (terms.every(term => product.searchText.includes(term))) score = 2;
		else {
			const text = `${product.searchText} ${product.categoryIds.map(textOfCategory).join(' ')}`;
			if (terms.every(term => text.includes(term))) score = 1;
		}
		if (score) scored.push({ id: product.id, score });
	}
	// Стабільне сортування зберігає порядок індексу (спершу ті, що в наявності)
	scored.sort((a, b) => b.score - a.score);

	const categories = tree.list
		.filter(category => terms.every(term => category.name.toLowerCase().includes(term)))
		.slice(0, 12)
		.map(({ id, name, slug }) => ({ id, name, slug }));

	return {
		...(await paginate(
			scored.map(item => item.id),
			page,
			pageSize
		)),
		categories,
	};
};

/**
 * «Ви переглядали»: браузер зберігає лише знімки товарів, тож перед показом звіряємося з базою —
 * повертаємо актуальні дані тільки тих товарів, що існують і увімкнені, у тому ж порядку
 */
export const getProductsByIds = async (ids: number[]): Promise<ProductSummary[]> => {
	const unique = [...new Set(ids)];
	if (unique.length === 0) return [];
	const rows = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT p.product_id AS id
		FROM ${T.product} p
		JOIN ${T.product_to_store} ps ON ps.product_id = p.product_id AND ps.store_id = ${STORE_ID}
		WHERE p.status = 1 AND p.product_id IN (${Prisma.join(unique)})`;
	const visible = new Set(rows.map(row => toNumber(row.id)));
	return loadSummaries(unique.filter(id => visible.has(id)));
};

export const getRecommendedProducts = async (limit: number): Promise<ProductSummary[]> => {
	const rows = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT p.product_id AS id
		FROM ${T.product} p
		JOIN ${T.product_to_store} ps ON ps.product_id = p.product_id AND ps.store_id = ${STORE_ID}
		WHERE p.status = 1 AND p.quantity > 0 AND p.price > 0 AND p.image <> ''
		ORDER BY p.viewed DESC, p.date_added DESC
		LIMIT ${limit}`;
	return loadSummaries(rows.map(row => toNumber(row.id)));
};

export const getProduct = async (id: number): Promise<ProductDetails | null> => {
	await ensureSiteTables();
	const [tree, index, settings, rows, images, attributes] = await Promise.all([
		getCategoryTree(),
		getProductIndex(),
		getShopSettings(),
		prisma.$queryRaw<
			Array<ProductRow & { model: string; description: string; metaTitle: string; metaDescription: string; metaH1: string; noindex: number }>
		>`
			SELECT p.product_id AS id, p.sku, p.model, p.price, p.quantity, p.image, p.stock_status_id AS stockStatusId,
				pd.name, pd.description, ss.name AS stockStatus, su.keyword, m.name AS manufacturer, ks.image_alt AS imageAlt,
				pd.meta_title AS metaTitle, pd.meta_description AS metaDescription, pd.meta_h1 AS metaH1, p.noindex
			FROM ${T.product} p
			JOIN ${T.product_description} pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.stock_status} ss ON ss.stock_status_id = p.stock_status_id AND ss.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.manufacturer} m ON m.manufacturer_id = p.manufacturer_id
			LEFT JOIN ${A.product_seo} ks ON ks.product_id = p.product_id
			LEFT JOIN ${T.seo_url} su ON su.query = CONCAT('product_id=', p.product_id)
				AND su.store_id = ${STORE_ID} AND su.language_id = ${LANGUAGE_ID}
			WHERE p.product_id = ${id} AND p.status = 1`,
		prisma.$queryRaw<Array<{ image: string | null }>>`
			SELECT image FROM ${T.product_image} WHERE product_id = ${id} ORDER BY sort_order, product_image_id`,
		prisma.$queryRaw<Array<{ attributeId: number; name: string; text: string }>>`
			SELECT pa.attribute_id AS attributeId, ad.name, pa.text
			FROM ${T.product_attribute} pa
			JOIN ${T.attribute} a ON a.attribute_id = pa.attribute_id
			JOIN ${T.attribute_description} ad ON ad.attribute_id = pa.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.attribute_group} ag ON ag.attribute_group_id = a.attribute_group_id
			WHERE pa.product_id = ${id} AND pa.language_id = ${LANGUAGE_ID}
			ORDER BY ag.sort_order, a.sort_order, ad.name`,
	]);

	const row = rows[0];
	if (!row) return null;

	const categoryId = index.byId.get(id)?.categoryIds[0];
	const category = categoryId ? tree.byId.get(categoryId) : undefined;
	const summary = toSummary(row, category?.slug ?? 'tovary', settings);
	const filterIds = new Set(filterIdsOf(category, index.meta));

	const allImages = [summary.image, ...images.map(item => imageUrl(item.image))].filter((url): url is string => Boolean(url));

	return {
		...summary,
		model: decodeText(row.model),
		manufacturer: row.manufacturer ? decodeText(row.manufacturer) : null,
		description: rewriteShopLinks(descriptionToHtml(row.description), tree, index),
		images: Array.from(new Set(allImages)),
		attributes: attributes
			.filter(attribute => isAttributeVisible(toNumber(attribute.attributeId), category, index.meta))
			.map(attribute => {
				const attributeId = toNumber(attribute.attributeId);
				const name = decodeText(attribute.name);
				const value = decodeText(attribute.text);
				// Значення фільтрів категорії стають посиланнями. Беремо їх з індексу: вони вже розбиті
				// по комах і зведені до того ж написання, що й у фільтрах категорії
				const values = filterIds.has(attributeId) ? index.byId.get(id)?.attrs.get(attributeId) : undefined;
				return values?.length ? { name, value, filterKey: filterKeyOf(attributeId), values } : { name, value };
			})
			.filter(attribute => attribute.value),
		breadcrumbs: breadcrumbsOf(category),
		seo: {
			metaTitle: decodeText(row.metaTitle),
			metaDescription: decodeText(row.metaDescription),
			h1: decodeText(row.metaH1),
			indexable: isIndexable(row.noindex),
		},
	};
};

// ---------- sitemap і старі адреси ----------

const productUrlOf = (tree: CategoryTree, index: ProductIndex, id: number, keyword: string | null) =>
	`/categories/${encodeURIComponent(productCategorySlug(tree, index, id))}/${encodeURIComponent(productSlug(keyword, id))}`;

export interface SitemapEntry {
	url: string; // шлях від кореня сайту
	lastModified?: string;
}

export interface SitemapProduct extends SitemapEntry {
	id: number;
}

/**
 * Адреси для sitemap: категорії й товари, відкриті для індексації. Кешується разом із каталогом
 * (скидається при змінах товарів і категорій): Google читає частини sitemap одну за одною, і кожна
 * не повинна заново перебирати весь каталог
 */
export const getSitemapEntries = cachedIn('catalog', async (): Promise<{ categories: SitemapEntry[]; products: SitemapProduct[] }> => {
	const [tree, index, rows] = await Promise.all([
		getCategoryTree(),
		getProductIndex(),
		prisma.$queryRaw<Array<{ id: number; keyword: string | null; noindex: number; modified: string | null }>>`
			SELECT p.product_id AS id, su.keyword, p.noindex,
				IF(p.date_modified > '1971-01-01', DATE_FORMAT(p.date_modified, '%Y-%m-%d'), NULL) AS modified
			FROM ${T.product} p
			LEFT JOIN ${T.seo_url} su ON su.query = CONCAT('product_id=', p.product_id)
				AND su.store_id = ${STORE_ID} AND su.language_id = ${LANGUAGE_ID}
			WHERE p.status = 1
			ORDER BY p.product_id`,
	]);

	const categories = tree.list
		.map(category => tree.byId.get(category.id)!)
		.filter(node => node.seo.indexable)
		.map(node => ({ url: `/categories/${encodeURIComponent(node.slug)}` }));

	const products = rows
		.filter(row => index.byId.has(toNumber(row.id)) && isIndexable(row.noindex))
		.map(row => ({
			id: toNumber(row.id),
			url: productUrlOf(tree, index, toNumber(row.id), row.keyword),
			lastModified: row.modified ?? undefined,
		}));

	return { categories, products };
});

/** Фото товарів для sitemap (головне, потім додаткові) — лише для однієї частини sitemap, не для всього каталогу */
export const getSitemapImages = async (ids: number[]): Promise<Map<number, string[]>> => {
	const result = new Map<number, string[]>();
	if (ids.length === 0) return result;
	const rows = await prisma.$queryRaw<Array<{ id: number; image: string | null }>>`
		SELECT product_id AS id, image FROM (
			SELECT product_id, image, -1 AS sort_order, 0 AS product_image_id FROM ${T.product} WHERE product_id IN (${Prisma.join(ids)})
			UNION ALL
			SELECT product_id, image, sort_order, product_image_id FROM ${T.product_image} WHERE product_id IN (${Prisma.join(ids)})
		) images
		ORDER BY product_id, sort_order, product_image_id`;
	for (const row of rows) {
		const url = imageUrl(row.image);
		if (!url) continue;
		const id = toNumber(row.id);
		const list = result.get(id) ?? [];
		if (!list.includes(url)) list.push(url);
		result.set(id, list);
	}
	return result;
};

/**
 * Адреса на цьому сайті для старого посилання OpenCart:
 * /<seo-адреса>, /розділ/<seo-адреса>, /index.php?route=product/product&product_id=5
 */
export const resolveLegacyUrl = async (segments: string[], query: Record<string, string | undefined>): Promise<string | null> => {
	const [tree, index] = await Promise.all([getCategoryTree(), getProductIndex()]);

	const forProduct = async (id: number) => {
		if (!index.byId.has(id)) return null;
		const rows = await prisma.$queryRaw<Array<{ keyword: string }>>`
			SELECT keyword FROM ${T.seo_url} WHERE query = ${`product_id=${id}`} AND store_id = ${STORE_ID} LIMIT 1`;
		return productUrlOf(tree, index, id, rows[0]?.keyword ?? null);
	};
	const forCategory = (id: number) => {
		const node = tree.byId.get(id);
		return node && node.productCount > 0 ? `/categories/${encodeURIComponent(node.slug)}` : null;
	};

	if (segments.length === 1 && segments[0] === 'index.php') {
		const route = query.route ?? 'common/home';
		if (route === 'common/home') return '/';
		if (route === 'product/product') return forProduct(Number(query.product_id));
		if (route === 'product/category') return forCategory(Number(query.path?.split('_').pop()));
		if (route === 'product/search') return query.search ? `/search?${new URLSearchParams({ query: query.search })}` : '/search';
		return null;
	}

	const keyword = segments.at(-1);
	if (!keyword) return null;
	const rows = await prisma.$queryRaw<Array<{ query: string }>>`
		SELECT query FROM ${T.seo_url} WHERE keyword = ${keyword} AND store_id = ${STORE_ID} LIMIT 1`;
	const target = rows[0]?.query ?? '';
	const [type, rawId] = target.split('=');
	if (type === 'product_id') return forProduct(Number(rawId));
	if (type === 'category_id') return forCategory(Number(rawId));
	return null;
};
