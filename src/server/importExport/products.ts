/**
 * Імпорт і експорт товарів. Колонки — ті самі поля, що у формі товару в адмінці,
 * плюс кожна характеристика окремою колонкою «Характеристика: Назва».
 * Оновлюються лише колонки, які є у файлі, і лише товари, в яких щось змінилося.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeEntities, decodeText } from '../html';
import { imageUrl, invalidateCatalog } from '../catalog';
import { ensureSiteTables } from '../schema';
import { getBranchIds } from '../admin/categories';
import { saveProduct } from '../admin/products';
import {
	DEFAULT_ATTRIBUTE_GROUP_ID,
	imagePath,
	int,
	LANGUAGE_ID,
	lastInsertId,
	money,
	setKeyword,
	str,
	STORE_ID,
	toNumber,
	withConnection,
} from '../admin/common';
import { loadCategoryPaths, normalizePath, PATH_SEPARATOR, type CategoryPaths } from './categoryPaths';
import { downloadImage, imageFolder, isRemoteImage, knownImageSources } from '../images';
import { MULTI_SEPARATOR, parseBool, splitMulti, type Table, type XmlLayout } from './format';
import type { ImportIssue, ImportOptions, ImportPreview, ProductMatchKey } from '@/types/importExport';

// ---------- колонки ----------

export type ProductField =
	| 'id' | 'sku' | 'model' | 'name' | 'manufacturer' | 'price' | 'quantity' | 'minimum' | 'subtract' | 'stockStatus'
	| 'status' | 'sortOrder' | 'categories' | 'mainCategory' | 'image' | 'images' | 'description' | 'metaTitle'
	| 'metaDescription' | 'metaH1' | 'keyword' | 'indexable' | 'imageAlt' | 'url';

export const PRODUCT_COLUMNS: Array<{ key: ProductField; label: string; list?: string; exportOnly?: boolean; numeric?: boolean }> = [
	{ key: 'id', label: 'ID', numeric: true },
	{ key: 'sku', label: 'Артикул' },
	{ key: 'model', label: 'Модель' },
	{ key: 'name', label: 'Назва' },
	{ key: 'manufacturer', label: 'Бренд' },
	{ key: 'price', label: 'Ціна', numeric: true },
	{ key: 'quantity', label: 'Кількість', numeric: true },
	{ key: 'minimum', label: 'Мінімальне замовлення', numeric: true },
	{ key: 'subtract', label: 'Списувати зі складу', numeric: true },
	{ key: 'stockStatus', label: 'Статус, коли немає' },
	{ key: 'status', label: 'Увімкнено', numeric: true },
	{ key: 'sortOrder', label: 'Порядок', numeric: true },
	{ key: 'categories', label: 'Категорії', list: 'category' },
	{ key: 'mainCategory', label: 'Основна категорія' },
	{ key: 'image', label: 'Головне фото' },
	{ key: 'images', label: 'Додаткові фото', list: 'image' },
	{ key: 'description', label: 'Опис' },
	{ key: 'metaTitle', label: 'Meta title' },
	{ key: 'metaDescription', label: 'Meta description' },
	{ key: 'metaH1', label: 'H1' },
	{ key: 'keyword', label: 'SEO-адреса' },
	{ key: 'indexable', label: 'Індексувати', numeric: true },
	{ key: 'imageAlt', label: 'Alt фото' },
	{ key: 'url', label: 'Посилання на сайті', exportOnly: true },
];

const LABEL: Record<ProductField, string> = Object.fromEntries(PRODUCT_COLUMNS.map(column => [column.key, column.label])) as Record<ProductField, string>;
export const ATTRIBUTE_PREFIX = 'Характеристика: ';

export const PRODUCT_XML: XmlLayout = {
	root: 'products',
	item: 'product',
	fields: PRODUCT_COLUMNS.map(column => ({ header: column.label, tag: column.key, list: column.list })),
	attributes: { tag: 'attributes', item: 'attribute', prefix: ATTRIBUTE_PREFIX },
};

export const PRODUCT_NUMERIC_HEADERS = new Set(PRODUCT_COLUMNS.filter(column => column.numeric).map(column => column.label));

// ---------- поточні дані товарів ----------

interface ProductState {
	id: number;
	sku: string;
	model: string;
	name: string;
	manufacturerId: number;
	price: number;
	quantity: number;
	minimum: number;
	subtract: boolean;
	stockStatusId: number;
	status: boolean;
	sortOrder: number;
	image: string;
	description: string;
	metaTitle: string;
	metaDescription: string;
	metaH1: string;
	keyword: string;
	indexable: boolean;
	imageAlt: string;
	categoryIds: number[];
	mainCategoryId: number | null;
	images: string[];
	attributes: Map<number, string>;
}

interface AttributeInfo {
	id: number;
	name: string;
	groupSort: number;
	sort: number;
}

interface Reference {
	attributes: Map<number, AttributeInfo>;
	manufacturers: Map<number, string>;
	stockStatuses: Map<number, string>;
}

const loadReference = async (): Promise<Reference> => {
	const [attributes, manufacturers, stockStatuses] = await Promise.all([
		prisma.$queryRaw<Array<{ id: number; name: string | null; groupSort: number | null; sort: number }>>`
			SELECT a.attribute_id AS id, ad.name, ag.sort_order AS groupSort, a.sort_order AS sort
			FROM oc_attribute a
			LEFT JOIN oc_attribute_description ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			LEFT JOIN oc_attribute_group ag ON ag.attribute_group_id = a.attribute_group_id`,
		prisma.$queryRaw<Array<{ id: number; name: string }>>`SELECT manufacturer_id AS id, name FROM oc_manufacturer`,
		prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT stock_status_id AS id, name FROM oc_stock_status WHERE language_id = ${LANGUAGE_ID}`,
	]);
	return {
		attributes: new Map(
			attributes.map(row => [
				toNumber(row.id),
				{ id: toNumber(row.id), name: decodeText(row.name ?? '') || `Характеристика ${row.id}`, groupSort: toNumber(row.groupSort), sort: toNumber(row.sort) },
			])
		),
		manufacturers: new Map(manufacturers.map(row => [toNumber(row.id), decodeText(row.name)])),
		stockStatuses: new Map(stockStatuses.map(row => [toNumber(row.id), decodeText(row.name)])),
	};
};

/** Усі товари (або лише ids) одним набором запитів — для експорту й порівняння під час імпорту */
const loadProductStates = async (ids?: number[], withDescription = true): Promise<Map<number, ProductState>> => {
	await ensureSiteTables();
	if (ids && !ids.length) return new Map();
	const filter = (column: Prisma.Sql) => (ids ? Prisma.sql`WHERE ${column} IN (${Prisma.join(ids)})` : Prisma.empty);
	const description = withDescription ? Prisma.sql`pd.description` : Prisma.sql`''`;

	const [rows, categories, attributes, images, keywords] = await Promise.all([
		prisma.$queryRaw<
			Array<{
				id: number; sku: string; model: string; name: string | null; manufacturerId: number; price: Prisma.Decimal;
				quantity: number; minimum: number; subtract: number; stockStatusId: number; status: number; sortOrder: number;
				image: string | null; description: string | null; metaTitle: string | null; metaDescription: string | null;
				metaH1: string | null; noindex: number; imageAlt: string | null;
			}>
		>`
			SELECT p.product_id AS id, p.sku, p.model, pd.name, p.manufacturer_id AS manufacturerId, p.price, p.quantity, p.minimum,
				p.subtract, p.stock_status_id AS stockStatusId, p.status, p.sort_order AS sortOrder, p.image,
				${description} AS description, pd.meta_title AS metaTitle, pd.meta_description AS metaDescription, pd.meta_h1 AS metaH1,
				p.noindex, ks.image_alt AS imageAlt
			FROM oc_product p
			LEFT JOIN oc_product_description pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			LEFT JOIN klip_product_seo ks ON ks.product_id = p.product_id
			${filter(Prisma.sql`p.product_id`)}
			ORDER BY p.product_id`,
		prisma.$queryRaw<Array<{ productId: number; categoryId: number; main: number }>>`
			SELECT product_id AS productId, category_id AS categoryId, main_category AS main FROM oc_product_to_category
			${filter(Prisma.sql`product_id`)}`,
		prisma.$queryRaw<Array<{ productId: number; attributeId: number; text: string }>>`
			SELECT product_id AS productId, attribute_id AS attributeId, text FROM oc_product_attribute
			${ids ? Prisma.sql`WHERE product_id IN (${Prisma.join(ids)}) AND` : Prisma.sql`WHERE`} language_id = ${LANGUAGE_ID}`,
		prisma.$queryRaw<Array<{ productId: number; image: string | null }>>`
			SELECT product_id AS productId, image FROM oc_product_image ${filter(Prisma.sql`product_id`)}
			ORDER BY product_id, sort_order, product_image_id`,
		prisma.$queryRaw<Array<{ query: string; keyword: string }>>`
			SELECT query, keyword FROM oc_seo_url
			WHERE store_id = ${STORE_ID} AND language_id = ${LANGUAGE_ID} AND query LIKE 'product_id=%'`,
	]);

	const states = new Map<number, ProductState>();
	for (const row of rows) {
		const id = toNumber(row.id);
		states.set(id, {
			id,
			sku: (row.sku ?? '').trim(),
			model: decodeText(row.model),
			name: decodeText(row.name ?? ''),
			manufacturerId: toNumber(row.manufacturerId),
			price: toNumber(row.price),
			quantity: toNumber(row.quantity),
			minimum: toNumber(row.minimum),
			subtract: Boolean(toNumber(row.subtract)),
			stockStatusId: toNumber(row.stockStatusId),
			status: Boolean(toNumber(row.status)),
			sortOrder: toNumber(row.sortOrder),
			image: row.image ?? '',
			description: decodeEntities(row.description ?? ''),
			metaTitle: decodeText(row.metaTitle ?? ''),
			metaDescription: decodeText(row.metaDescription ?? ''),
			metaH1: decodeText(row.metaH1 ?? ''),
			keyword: '',
			indexable: toNumber(row.noindex) !== 0,
			imageAlt: row.imageAlt ?? '',
			categoryIds: [],
			mainCategoryId: null,
			images: [],
			attributes: new Map(),
		});
	}
	for (const row of categories) {
		const state = states.get(toNumber(row.productId));
		if (!state) continue;
		state.categoryIds.push(toNumber(row.categoryId));
		if (toNumber(row.main)) state.mainCategoryId = toNumber(row.categoryId);
	}
	for (const state of states.values()) state.mainCategoryId ??= state.categoryIds[0] ?? null;
	for (const row of attributes) states.get(toNumber(row.productId))?.attributes.set(toNumber(row.attributeId), decodeText(row.text));
	for (const row of images) if (row.image) states.get(toNumber(row.productId))?.images.push(row.image);
	for (const row of keywords) {
		const state = states.get(Number(row.query.slice('product_id='.length)));
		if (state) state.keyword = row.keyword;
	}
	return states;
};

// ---------- експорт ----------

export interface ProductExportFilter {
	categoryId?: number;
	status?: 'on' | 'off';
	fields?: string[]; // ключі колонок у потрібному порядку; порожньо — усі
	attributes?: 'all' | 'none';
}

const attributeHeaders = (reference: Reference, ids: Iterable<number>) => {
	const list = [...new Set(ids)]
		.map(id => reference.attributes.get(id))
		.filter((item): item is AttributeInfo => Boolean(item))
		.sort((a, b) => a.groupSort - b.groupSort || a.sort - b.sort || a.name.localeCompare(b.name, 'uk'));
	// Однакові назви розрізняємо за id: «Характеристика: Тип [52]»
	const counts = new Map<string, number>();
	for (const item of reference.attributes.values()) counts.set(item.name.toLowerCase(), (counts.get(item.name.toLowerCase()) ?? 0) + 1);
	return list.map(item => ({
		id: item.id,
		header: `${ATTRIBUTE_PREFIX}${item.name}${(counts.get(item.name.toLowerCase()) ?? 0) > 1 ? ` [${item.id}]` : ''}`,
	}));
};

export const exportProducts = async (filter: ProductExportFilter): Promise<{ headers: string[]; rows: string[][] }> => {
	let ids: number[] | undefined;
	if (filter.categoryId) {
		const branch = await getBranchIds(filter.categoryId);
		const rows = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT DISTINCT product_id AS id FROM oc_product_to_category WHERE category_id IN (${Prisma.join(branch)})`;
		ids = rows.map(row => toNumber(row.id));
	}
	const [states, reference, paths] = await Promise.all([loadProductStates(ids), loadReference(), loadCategoryPaths()]);
	const products = [...states.values()].filter(state => !filter.status || state.status === (filter.status === 'on'));

	const attributes = filter.attributes === 'none' ? [] : attributeHeaders(reference, products.flatMap(product => [...product.attributes.keys()]));
	const columns = filter.fields?.length
		? filter.fields.map(key => PRODUCT_COLUMNS.find(column => column.key === key)).filter((column): column is (typeof PRODUCT_COLUMNS)[number] => Boolean(column))
		: PRODUCT_COLUMNS;
	const headers = [...columns.map(column => column.label), ...attributes.map(attribute => attribute.header)];

	const rows = products.map(product => {
		const mainPath = product.mainCategoryId ? paths.pathOf.get(product.mainCategoryId) : undefined;
		const keyword = product.keyword && product.keyword.endsWith(`-${product.id}`) ? product.keyword : `${product.keyword || 'tovar'}-${product.id}`;
		const values: Record<ProductField, string> = {
			id: String(product.id),
			sku: product.sku,
			model: product.model,
			name: product.name,
			manufacturer: reference.manufacturers.get(product.manufacturerId) ?? '',
			price: String(product.price),
			quantity: String(product.quantity),
			minimum: String(product.minimum),
			subtract: product.subtract ? '1' : '0',
			stockStatus: reference.stockStatuses.get(product.stockStatusId) ?? '',
			status: product.status ? '1' : '0',
			sortOrder: String(product.sortOrder),
			categories: product.categoryIds.map(id => paths.pathOf.get(id)).filter(Boolean).join(MULTI_SEPARATOR),
			mainCategory: mainPath ?? '',
			image: product.image,
			images: product.images.join(MULTI_SEPARATOR),
			description: product.description,
			metaTitle: product.metaTitle,
			metaDescription: product.metaDescription,
			metaH1: product.metaH1,
			keyword: product.keyword,
			indexable: product.indexable ? '1' : '0',
			imageAlt: product.imageAlt,
			url: mainPath && product.mainCategoryId ? `/categories/${encodeURIComponent(paths.slugOf(product.mainCategoryId))}/${encodeURIComponent(keyword)}` : '',
		};
		return [...columns.map(column => values[column.key]), ...attributes.map(attribute => product.attributes.get(attribute.id) ?? '')];
	});
	return { headers, rows };
};

// ---------- імпорт: розбір файлу ----------

interface AttributeColumn {
	index: number;
	header: string;
	id: number | null; // null — нова характеристика, буде створена
	name: string;
}

interface Desired {
	line: number;
	values: Partial<Record<ProductField, string>>; // лише колонки з файлу; порожні — з урахуванням skipEmpty
	attributes: Map<AttributeColumn, string>;
}

const resolveHeaders = (table: Table, reference: Reference, issues: ImportIssue[], options: ImportOptions) => {
	const byName = new Map<string, ProductField>();
	for (const column of PRODUCT_COLUMNS) {
		byName.set(column.label.toLowerCase(), column.key);
		byName.set(column.key.toLowerCase(), column.key);
	}
	const attributeIdsByName = new Map<string, number[]>();
	for (const item of reference.attributes.values()) {
		const key = item.name.toLowerCase();
		attributeIdsByName.set(key, [...(attributeIdsByName.get(key) ?? []), item.id]);
	}

	const fields = new Map<number, ProductField>();
	const attributes: AttributeColumn[] = [];
	const seen = new Set<string>();
	table.headers.forEach((raw, index) => {
		const header = raw.trim();
		if (!header) return;
		const lower = header.toLowerCase();
		if (seen.has(lower)) {
			issues.push({ line: 1, message: `Колонка «${header}» повторюється — використано першу` });
			return;
		}
		seen.add(lower);

		const attributeMatch = /^(?:характеристика|attr|attribute)\s*:\s*(.+?)(?:\s*\[(\d+)\])?$/i.exec(header);
		if (attributeMatch) {
			const name = attributeMatch[1].trim();
			const explicitId = attributeMatch[2] ? Number(attributeMatch[2]) : null;
			if (explicitId !== null) {
				if (!reference.attributes.has(explicitId)) issues.push({ line: 1, message: `Колонка «${header}»: характеристики з id ${explicitId} немає — пропущено` });
				else attributes.push({ index, header, id: explicitId, name: reference.attributes.get(explicitId)!.name });
				return;
			}
			const ids = attributeIdsByName.get(name.toLowerCase()) ?? [];
			if (ids.length > 1) {
				issues.push({ line: 1, message: `Колонка «${header}»: у базі кілька характеристик з такою назвою — додайте id, наприклад «${ATTRIBUTE_PREFIX}${name} [${ids[0]}]». Пропущено` });
			} else if (ids.length === 1) attributes.push({ index, header, id: ids[0], name });
			else if (options.createMissing) attributes.push({ index, header, id: null, name: name.slice(0, 64) });
			else issues.push({ line: 1, message: `Колонка «${header}»: такої характеристики немає (створення вимкнено) — пропущено` });
			return;
		}

		const field = byName.get(lower);
		if (!field) issues.push({ line: 1, message: `Колонку «${header}» не розпізнано — пропущено` });
		else if (PRODUCT_COLUMNS.find(column => column.key === field)?.exportOnly) return;
		else fields.set(index, field);
	});
	return { fields, attributes };
};

const readRows = (table: Table, fields: Map<number, ProductField>, attributes: AttributeColumn[], skipEmpty: boolean): Desired[] =>
	table.rows.map(row => {
		const values: Desired['values'] = {};
		for (const [index, field] of fields) {
			const value = (row.cells[index] ?? '').trim();
			if (value === '' && skipEmpty && field !== 'id') continue;
			values[field] = value;
		}
		const attributeValues = new Map<AttributeColumn, string>();
		for (const column of attributes) {
			const value = (row.cells[column.index] ?? '').trim();
			if (value === '' && skipEmpty) continue;
			attributeValues.set(column, value);
		}
		return { line: row.line, values, attributes: attributeValues };
	});

// ---------- імпорт: план ----------

/** Значення з файлу, перевірені й приведені до типів; посилання (бренд, категорії) — ще назвами */
interface ParsedValues {
	scalars: Partial<Pick<ProductState, 'sku' | 'model' | 'name' | 'price' | 'quantity' | 'minimum' | 'subtract' | 'stockStatusId' | 'status' | 'sortOrder' | 'image' | 'description' | 'metaTitle' | 'metaDescription' | 'metaH1' | 'keyword' | 'indexable' | 'imageAlt'>>;
	manufacturer?: string; // '' — без бренду
	categories?: string[]; // шляхи
	mainCategory?: string;
	images?: string[];
	attributes: Map<AttributeColumn, string>;
}

const IMAGE_BASE = imageUrl('x')!.slice(0, -1);
/** Фото OpenCart за повним посиланням — шлях від image/; посилання, вже завантажене раніше, — збережений файл */
const toImagePath = (value: string, field: string, known: Map<string, string>) => {
	const text = value.startsWith(IMAGE_BASE) ? decodeURI(value.slice(IMAGE_BASE.length)) : value;
	return known.get(text) ?? imagePath(text, field);
};

const number = (value: string) => value.replace(/[\s ]/g, '').replace(',', '.');

const parseValues = (desired: Desired, reference: Reference, stockStatusIds: Map<string, number>, knownImages: Map<string, string>): ParsedValues => {
	const { values } = desired;
	const parsed: ParsedValues = { scalars: {}, attributes: desired.attributes };
	const s = parsed.scalars;
	if (values.sku !== undefined) s.sku = str(values.sku, 64, LABEL.sku);
	if (values.model !== undefined) s.model = str(values.model, 64, LABEL.model);
	if (values.name !== undefined) s.name = str(values.name, 255, LABEL.name, true);
	if (values.price !== undefined) s.price = values.price === '' ? 0 : money(number(values.price), LABEL.price);
	if (values.quantity !== undefined && values.quantity !== '') s.quantity = int(number(values.quantity), LABEL.quantity, { min: -1_000_000, max: 1_000_000 });
	if (values.minimum !== undefined && values.minimum !== '') s.minimum = int(number(values.minimum), LABEL.minimum, { min: 0, max: 100_000 });
	if (values.subtract !== undefined && values.subtract !== '') s.subtract = parseBool(values.subtract, LABEL.subtract);
	if (values.status !== undefined && values.status !== '') s.status = parseBool(values.status, LABEL.status);
	if (values.indexable !== undefined && values.indexable !== '') s.indexable = parseBool(values.indexable, LABEL.indexable);
	if (values.sortOrder !== undefined && values.sortOrder !== '') s.sortOrder = int(number(values.sortOrder), LABEL.sortOrder, { min: -1_000_000, max: 1_000_000 });
	if (values.stockStatus !== undefined && values.stockStatus !== '') {
		const id = /^\d+$/.test(values.stockStatus) && reference.stockStatuses.has(Number(values.stockStatus))
			? Number(values.stockStatus)
			: stockStatusIds.get(values.stockStatus.toLowerCase());
		if (!id) throw new AdminError(`«${LABEL.stockStatus}»: невідомий статус «${values.stockStatus}» (є: ${[...reference.stockStatuses.values()].join(', ')})`);
		s.stockStatusId = id;
	}
	if (values.image !== undefined) s.image = toImagePath(values.image, LABEL.image, knownImages);
	if (values.description !== undefined) s.description = str(values.description, 60000, LABEL.description);
	if (values.metaTitle !== undefined) s.metaTitle = str(values.metaTitle, 255, LABEL.metaTitle);
	if (values.metaDescription !== undefined) s.metaDescription = str(values.metaDescription, 255, LABEL.metaDescription);
	if (values.metaH1 !== undefined) s.metaH1 = str(values.metaH1, 255, LABEL.metaH1);
	if (values.keyword !== undefined) s.keyword = str(values.keyword, 200, LABEL.keyword).toLowerCase();
	if (values.imageAlt !== undefined) s.imageAlt = str(values.imageAlt, 255, LABEL.imageAlt);
	if (values.manufacturer !== undefined) parsed.manufacturer = str(values.manufacturer, 64, LABEL.manufacturer);
	if (values.categories !== undefined) parsed.categories = [...new Set(splitMulti(values.categories).map(normalizePath))].slice(0, 50);
	if (values.mainCategory !== undefined) parsed.mainCategory = normalizePath(values.mainCategory);
	if (values.images !== undefined) parsed.images = [...new Set(splitMulti(values.images).map(item => toImagePath(item, LABEL.images, knownImages)))].slice(0, 50);
	for (const [column, value] of desired.attributes) if (value.length > 5000) throw new AdminError(`«${column.header}»: задовге значення`);
	return parsed;
};

// HTML-сутності (&quot; і ") на сайті виглядають однаково, а Excel їх розкодовує — порівнюємо без них
const normalizeText = (text: string) => decodeEntities(decodeEntities(text)).replace(/\r\n?/g, '\n').trim();
const sameText = (a: string, b: string) => normalizeText(a) === normalizeText(b);

interface Change {
	product: Partial<ProductState>; // поля oc_product / опису / SEO, які змінюються
	manufacturer?: string; // назва бренду, якого ще немає
	manufacturerId?: number;
	categories?: string[];
	mainCategory?: string | null;
	images?: string[];
	attributes: Map<AttributeColumn, string>;
	labels: string[]; // назви змінених полів для звіту
}

/** Що зміниться в товарі порівняно з базою */
const diff = (state: ProductState, parsed: ParsedValues, reference: Reference, paths: CategoryPaths, manufacturerIds: Map<string, number>): Change => {
	const change: Change = { product: {}, attributes: new Map(), labels: [] };
	const s = parsed.scalars;
	for (const key of Object.keys(s) as Array<keyof ParsedValues['scalars']>) {
		const next = s[key];
		const current = state[key];
		const changed = typeof next === 'string' ? !sameText(next, String(current ?? '')) : next !== current;
		// Порожня SEO-адреса — «згенерувати автоматично»: якщо адреса вже є, не чіпаємо
		if (key === 'keyword' && next === '') continue;
		if (changed) {
			(change.product as Record<string, unknown>)[key] = next;
			change.labels.push(key === 'stockStatusId' ? LABEL.stockStatus : LABEL[key as ProductField] ?? key);
		}
	}
	if (parsed.manufacturer !== undefined) {
		const id = parsed.manufacturer ? manufacturerIds.get(parsed.manufacturer.toLowerCase()) : 0;
		if (id === undefined) {
			change.manufacturer = parsed.manufacturer;
			change.labels.push(`${LABEL.manufacturer} (новий)`);
		} else if (id !== state.manufacturerId) {
			change.manufacturerId = id;
			change.labels.push(LABEL.manufacturer);
		}
	}
	if (parsed.categories !== undefined || parsed.mainCategory !== undefined) {
		const currentPaths = state.categoryIds.map(id => paths.pathOf.get(id) ?? `#${id}`);
		const nextPaths = parsed.categories ?? currentPaths;
		const currentMain = state.mainCategoryId ? paths.pathOf.get(state.mainCategoryId) ?? null : null;
		let nextMain = parsed.mainCategory !== undefined ? parsed.mainCategory || null : currentMain;
		if (nextMain && !nextPaths.some(path => path.toLowerCase() === nextMain!.toLowerCase())) nextPaths.push(nextMain);
		if (!nextMain || !nextPaths.some(path => path.toLowerCase() === nextMain!.toLowerCase())) nextMain = nextPaths[0] ?? null;
		const key = (list: string[]) => list.map(item => item.toLowerCase()).sort().join('\n');
		if (key(nextPaths) !== key(currentPaths) || (nextMain ?? '').toLowerCase() !== (currentMain ?? '').toLowerCase()) {
			change.categories = nextPaths;
			change.mainCategory = nextMain;
			change.labels.push(LABEL.categories);
		}
	}
	// У базі трапляються дублі фото; у файлі вони схлопуються, тож порівнюємо без дублів
	if (parsed.images !== undefined && parsed.images.join('\n') !== [...new Set(state.images)].join('\n')) {
		change.images = parsed.images;
		change.labels.push(LABEL.images);
	}
	for (const [column, value] of parsed.attributes) {
		const current = column.id ? state.attributes.get(column.id) ?? '' : '';
		if (!sameText(value, current)) {
			change.attributes.set(column, value);
			change.labels.push(column.header);
		}
	}
	return change;
};

const keyOf = (matchBy: ProductMatchKey, state: { sku: string; model: string; manufacturer: string; id?: number }) => {
	if (matchBy === 'sku') return state.sku.toLowerCase();
	if (matchBy === 'model') return state.model.toLowerCase();
	if (matchBy === 'brandSku') return state.sku ? `${state.manufacturer.toLowerCase()}|${state.sku.toLowerCase()}` : '';
	return state.id ? String(state.id) : '';
};

interface PlannedRow {
	line: number;
	action: 'create' | 'update';
	id: number | null;
	name: string;
	parsed: ParsedValues;
	change: Change | null; // для оновлення
	imageFolder: string; // папка для фото за посиланнями — за основною категорією
}

const lastSegment = (path: string | null | undefined) => (path ? path.split(PATH_SEPARATOR).pop() ?? '' : '');

/** Фото рядка, які ще треба завантажити за посиланням */
const remoteImagesOf = (row: PlannedRow) =>
	(row.action === 'create'
		? [row.parsed.scalars.image ?? '', ...(row.parsed.images ?? [])]
		: [row.change?.product.image ?? '', ...(row.change?.images ?? [])]
	).filter(isRemoteImage);

export interface ProductImportPlan {
	preview: ImportPreview;
	rows: PlannedRow[];
	missingCategories: string[];
	missingManufacturers: string[];
	newAttributes: AttributeColumn[];
}

export const planProductImport = async (table: Table, options: ImportOptions): Promise<ProductImportPlan> => {
	const issues: ImportIssue[] = [];
	const [reference, paths] = await Promise.all([loadReference(), loadCategoryPaths()]);
	const { fields, attributes } = resolveHeaders(table, reference, issues, options);
	const fieldSet = new Set(fields.values());
	if (!fields.size && !attributes.length) throw new AdminError('У файлі не знайдено жодної відомої колонки. Завантажте експорт, щоб побачити формат.');

	const keyField: ProductField | null = options.matchBy === 'id' ? 'id' : options.matchBy === 'sku' ? 'sku' : options.matchBy === 'model' ? 'model' : 'sku';
	if (!fieldSet.has(keyField) || (options.matchBy === 'brandSku' && !fieldSet.has('manufacturer'))) {
		if (options.matchBy !== 'id' || !options.createNew) {
			throw new AdminError(
				options.matchBy === 'brandSku'
					? 'Для пошуку за брендом і артикулом у файлі мають бути колонки «Бренд» і «Артикул»'
					: `Для пошуку товарів у файлі має бути колонка «${LABEL[keyField]}»`
			);
		}
	}

	const desired = readRows(table, fields, attributes, options.skipEmpty);
	// Для порівняння потрібні описи, лише якщо у файлі є колонка опису
	const states = await loadProductStates(undefined, fieldSet.has('description'));
	const manufacturerIds = new Map([...reference.manufacturers].map(([id, name]) => [name.toLowerCase(), id]));
	const stockStatusIds = new Map([...reference.stockStatuses].map(([id, name]) => [name.toLowerCase(), id]));
	// Посилання на фото, які вже завантажувалися попередніми імпортами, — не нові зміни
	const knownImages = await knownImageSources(
		desired.flatMap(row => [row.values.image ?? '', ...splitMulti(row.values.images ?? '')]).filter(value => isRemoteImage(value) && !value.startsWith(IMAGE_BASE))
	);

	// Індекс товарів бази за вибраним ключем; неоднозначні ключі — список id
	const index = new Map<string, number[]>();
	for (const state of states.values()) {
		const key = keyOf(options.matchBy as ProductMatchKey, { ...state, manufacturer: reference.manufacturers.get(state.manufacturerId) ?? '' });
		if (key) index.set(key, [...(index.get(key) ?? []), state.id]);
	}

	const rows: PlannedRow[] = [];
	const counts = { create: 0, update: 0, unchanged: 0, skipped: 0, errors: 0 };
	const seenKeys = new Map<string, number>();
	const missingCategories = new Set<string>();
	const missingManufacturers = new Set<string>();
	const changedFields = new Map<string, number>();
	const samples: ImportPreview['samples'] = [];

	for (const row of desired) {
		const fail = (message: string) => {
			counts.errors++;
			issues.push({ line: row.line, message });
		};
		try {
			const parsed = parseValues(row, reference, stockStatusIds, knownImages);
			const key = keyOf(options.matchBy as ProductMatchKey, {
				id: row.values.id ? Number(row.values.id) : undefined,
				sku: row.values.sku ?? '',
				model: row.values.model ?? '',
				manufacturer: row.values.manufacturer ?? '',
			});
			if (options.matchBy === 'id' && row.values.id && !/^\d+$/.test(row.values.id)) {
				fail(`ID «${row.values.id}» — не число`);
				continue;
			}
			if (key) {
				const previous = seenKeys.get(key);
				if (previous) {
					fail(`Той самий товар уже є у рядку ${previous} — рядок пропущено`);
					continue;
				}
				seenKeys.set(key, row.line);
			}

			const found = key ? index.get(key) ?? [] : [];
			if (found.length > 1) {
				fail(`У базі кілька товарів з таким ключем (id ${found.slice(0, 5).join(', ')}${found.length > 5 ? '…' : ''}) — оберіть інший спосіб пошуку або ID`);
				continue;
			}

			if (!found.length && !options.createNew) {
				counts.skipped++;
				continue;
			}

			// Категорії й бренди, яких ще немає
			const unknownPaths = [...(parsed.categories ?? []), ...(parsed.mainCategory ? [parsed.mainCategory] : [])].filter(path => {
				const resolved = paths.resolve(path);
				if (resolved.ambiguous) throw new AdminError(`Шлях категорії «${path}» неоднозначний: у базі кілька таких категорій`);
				return !resolved.id;
			});
			if (unknownPaths.length && !options.createMissing) {
				fail(`Немає категорій: ${unknownPaths.join('; ')} (створення вимкнено)`);
				continue;
			}
			if (parsed.manufacturer && !manufacturerIds.has(parsed.manufacturer.toLowerCase()) && !options.createMissing) {
				fail(`Немає бренду «${parsed.manufacturer}» (створення вимкнено)`);
				continue;
			}

			if (!found.length) {
				if (!parsed.scalars.name) {
					fail('Новий товар: заповніть «Назва»');
					continue;
				}
				unknownPaths.forEach(path => missingCategories.add(path));
				if (parsed.manufacturer && !manufacturerIds.has(parsed.manufacturer.toLowerCase())) missingManufacturers.add(parsed.manufacturer);
				counts.create++;
				const folder = imageFolder(lastSegment(parsed.mainCategory || parsed.categories?.[0]));
				rows.push({ line: row.line, action: 'create', id: null, name: parsed.scalars.name, parsed, change: null, imageFolder: folder });
				if (samples.length < 30) samples.push({ line: row.line, action: 'create', id: null, name: parsed.scalars.name, fields: [] });
				continue;
			}

			const state = states.get(found[0])!;
			const change = diff(state, parsed, reference, paths, manufacturerIds);
			if (!change.labels.length) {
				counts.unchanged++;
				continue;
			}
			unknownPaths.forEach(path => missingCategories.add(path));
			if (change.manufacturer) missingManufacturers.add(change.manufacturer);
			counts.update++;
			change.labels.forEach(label => changedFields.set(label, (changedFields.get(label) ?? 0) + 1));
			const mainPath = change.mainCategory ?? (state.mainCategoryId ? paths.pathOf.get(state.mainCategoryId) : null) ?? paths.pathOf.get(state.categoryIds[0]);
			rows.push({ line: row.line, action: 'update', id: state.id, name: state.name, parsed, change, imageFolder: imageFolder(lastSegment(mainPath)) });
			if (samples.length < 30) samples.push({ line: row.line, action: 'update', id: state.id, name: state.name, fields: change.labels });
		} catch (error) {
			if (error instanceof AdminError) fail(error.message);
			else throw error;
		}
	}

	const newAttributes = attributes.filter(column => column.id === null);
	return {
		rows,
		missingCategories: [...missingCategories],
		missingManufacturers: [...missingManufacturers],
		newAttributes,
		preview: {
			entity: 'products',
			total: desired.length,
			imagesToDownload: new Set(rows.flatMap(remoteImagesOf)).size,
			...counts,
			columns: [...fields.values()].map(field => LABEL[field]).concat(attributes.map(column => column.header)),
			changedFields: [...changedFields].map(([field, count]) => ({ field, count })).sort((a, b) => b.count - a.count),
			willCreate: {
				categories: [...missingCategories],
				manufacturers: [...missingManufacturers],
				attributes: newAttributes.map(column => column.name),
			},
			samples,
			issues: issues.slice(0, 300),
			issueCount: issues.length,
		},
	};
};

// ---------- імпорт: запис ----------

const createManufacturer = async (name: string): Promise<number> =>
	withConnection(async tx => {
		await tx.$executeRaw`INSERT INTO oc_manufacturer (name, image, sort_order, noindex) VALUES (${name}, '', 0, 1)`;
		const id = await lastInsertId(tx);
		await tx.$executeRaw`INSERT IGNORE INTO oc_manufacturer_to_store (manufacturer_id, store_id) VALUES (${id}, ${STORE_ID})`;
		await tx.$executeRaw`
			INSERT IGNORE INTO oc_manufacturer_description
				(manufacturer_id, language_id, description, description3, meta_description, meta_keyword, meta_title, meta_h1)
			VALUES (${id}, ${LANGUAGE_ID}, '', '', '', '', '', '')`;
		return id;
	});

const createAttribute = async (name: string): Promise<number> =>
	withConnection(async tx => {
		await tx.$executeRaw`INSERT INTO oc_attribute (attribute_group_id, sort_order) VALUES (${DEFAULT_ATTRIBUTE_GROUP_ID}, 0)`;
		const id = await lastInsertId(tx);
		await tx.$executeRaw`INSERT INTO oc_attribute_description (attribute_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})`;
		return id;
	});

export interface ProgressReporter {
	step: (line: number, outcome: 'created' | 'updated' | 'failed', message?: string, id?: number) => void;
	note: (line: number, message: string) => void; // зауваження без провалу рядка
	stage: (text: string | null) => void; // що зараз робиться (завантаження фото…)
	cancelled: () => boolean; // адміністратор натиснув «Зупинити»
}

/** Виконує задачі з обмеженою кількістю одночасних */
const runPool = async <T>(items: T[], limit: number, task: (item: T) => Promise<void>) => {
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (next < items.length) await task(items[next++]);
		})
	);
};

const PRODUCT_COLUMN_SQL: Partial<Record<keyof ProductState, string>> = {
	sku: 'sku',
	model: 'model',
	price: 'price',
	quantity: 'quantity',
	minimum: 'minimum',
	subtract: 'subtract',
	stockStatusId: 'stock_status_id',
	status: 'status',
	sortOrder: 'sort_order',
	image: 'image',
	indexable: 'noindex', // ocStore: 1 — індексувати
	manufacturerId: 'manufacturer_id',
};
const DESCRIPTION_COLUMN_SQL: Partial<Record<keyof ProductState, string>> = {
	name: 'name',
	description: 'description',
	metaTitle: 'meta_title',
	metaDescription: 'meta_description',
	metaH1: 'meta_h1',
};
/**
 * Назва колонки для SQL лише з білого списку: власний ключ мапи (не "constructor" тощо з прототипу)
 * і тільки латиниця, цифри й підкреслення — у запит вона вставляється як є, без параметра.
 */
const columnOf = (map: Partial<Record<keyof ProductState, string>>, key: string): string | undefined => {
	if (!Object.hasOwn(map, key)) return undefined;
	const column = map[key as keyof ProductState];
	return column && /^[a-z][a-z0-9_]*$/.test(column) ? column : undefined;
};

const sqlValue = (value: unknown) => (typeof value === 'boolean' ? (value ? 1 : 0) : value);

const applyUpdate = async (id: number, change: Change, refs: Refs) => {
	const product = { ...change.product } as Partial<ProductState>;
	if (change.manufacturerId !== undefined) product.manufacturerId = change.manufacturerId;
	if (change.manufacturer) product.manufacturerId = refs.manufacturers.get(change.manufacturer.toLowerCase());

	await withConnection(async tx => {
		const productSets = Object.entries(product)
			.filter(([key]) => columnOf(PRODUCT_COLUMN_SQL, key))
			.map(([key, value]) => Prisma.sql`${Prisma.raw(columnOf(PRODUCT_COLUMN_SQL, key)!)} = ${sqlValue(value)}`);
		await tx.$executeRaw`UPDATE oc_product SET ${Prisma.join([...productSets, Prisma.sql`date_modified = NOW()`])} WHERE product_id = ${id}`;

		const descriptionSets = Object.entries(product)
			.filter(([key]) => columnOf(DESCRIPTION_COLUMN_SQL, key))
			.map(([key, value]) => Prisma.sql`${Prisma.raw(columnOf(DESCRIPTION_COLUMN_SQL, key)!)} = ${value}`);
		if (descriptionSets.length) {
			await tx.$executeRaw`
				INSERT IGNORE INTO oc_product_description
					(product_id, language_id, name, description, tag, meta_title, meta_description, meta_keyword, meta_h1)
				VALUES (${id}, ${LANGUAGE_ID}, '', '', '', '', '', '', '')`;
			await tx.$executeRaw`
				UPDATE oc_product_description SET ${Prisma.join(descriptionSets)} WHERE product_id = ${id} AND language_id = ${LANGUAGE_ID}`;
		}

		if (product.keyword) await setKeyword(tx, `product_id=${id}`, product.keyword);
		if (product.imageAlt !== undefined) {
			if (product.imageAlt) {
				await tx.$executeRaw`
					INSERT INTO klip_product_seo (product_id, image_alt) VALUES (${id}, ${product.imageAlt})
					ON DUPLICATE KEY UPDATE image_alt = VALUES(image_alt)`;
			} else await tx.$executeRaw`DELETE FROM klip_product_seo WHERE product_id = ${id}`;
		}

		if (change.categories) {
			const ids = [...new Set(change.categories.map(refs.categoryId))];
			const main = change.mainCategory ? refs.categoryId(change.mainCategory) : ids[0];
			await tx.$executeRaw`DELETE FROM oc_product_to_category WHERE product_id = ${id}`;
			if (ids.length) {
				await tx.$executeRaw`
					INSERT INTO oc_product_to_category (product_id, category_id, main_category)
					VALUES ${Prisma.join(ids.map(categoryId => Prisma.sql`(${id}, ${categoryId}, ${categoryId === main ? 1 : 0})`))}`;
			}
		}

		if (change.images) {
			await tx.$executeRaw`DELETE FROM oc_product_image WHERE product_id = ${id}`;
			if (change.images.length) {
				await tx.$executeRaw`
					INSERT INTO oc_product_image (product_id, image, sort_order)
					VALUES ${Prisma.join(change.images.map((image, index) => Prisma.sql`(${id}, ${image}, ${index})`))}`;
			}
		}

		for (const [column, value] of change.attributes) {
			const attributeId = column.id ?? refs.attributes.get(column)!;
			await tx.$executeRaw`DELETE FROM oc_product_attribute WHERE product_id = ${id} AND attribute_id = ${attributeId}`;
			if (value) {
				await tx.$executeRaw`
					INSERT INTO oc_product_attribute (product_id, attribute_id, language_id, text) VALUES (${id}, ${attributeId}, ${LANGUAGE_ID}, ${value})`;
			}
		}
	});
};

const applyCreate = async (parsed: ParsedValues, refs: Refs) => {
	const s = parsed.scalars;
	const categoryIds = [...new Set((parsed.categories ?? []).concat(parsed.mainCategory ? [parsed.mainCategory] : []).map(refs.categoryId))];
	const result = await saveProduct(null, {
		name: s.name,
		model: s.model ?? '',
		sku: s.sku ?? '',
		price: s.price ?? 0,
		quantity: s.quantity ?? 0,
		minimum: s.minimum ?? 1,
		subtract: s.subtract ?? true,
		stockStatusId: s.stockStatusId ?? 5,
		status: s.status ?? true,
		sortOrder: s.sortOrder ?? 0,
		manufacturerId: parsed.manufacturer ? refs.manufacturers.get(parsed.manufacturer.toLowerCase()) ?? 0 : 0,
		description: s.description ?? '',
		metaTitle: s.metaTitle ?? '',
		metaDescription: s.metaDescription ?? '',
		metaH1: s.metaH1 ?? '',
		indexable: s.indexable ?? true,
		imageAlt: s.imageAlt ?? '',
		keyword: s.keyword ?? '',
		categoryIds,
		mainCategoryId: parsed.mainCategory ? refs.categoryId(parsed.mainCategory) : categoryIds[0] ?? null,
		attributes: [...parsed.attributes]
			.filter(([, value]) => value)
			.map(([column, value]) => ({ attributeId: column.id ?? refs.attributes.get(column) ?? null, name: column.name, value })),
		image: s.image ?? '',
		images: parsed.images ?? [],
	});
	return result.id;
};

type Refs = { manufacturers: Map<string, number>; attributes: Map<AttributeColumn, number>; categoryId: (path: string) => number };

/** Поля oc_product, які змінюються в рядку; null — рядок потребує окремого запису (опис, категорії, фото…) */
const simpleProductUpdate = (change: Change, refs: Refs): Array<[string, unknown]> | null => {
	if (change.categories || change.images || change.attributes.size) return null;
	const product = { ...change.product } as Partial<ProductState>;
	if (change.manufacturerId !== undefined) product.manufacturerId = change.manufacturerId;
	if (change.manufacturer) product.manufacturerId = refs.manufacturers.get(change.manufacturer.toLowerCase());
	const entries = Object.entries(product);
	if (!entries.length || entries.some(([key, value]) => !columnOf(PRODUCT_COLUMN_SQL, key) || value === undefined)) return null;
	return entries.map(([key, value]) => [columnOf(PRODUCT_COLUMN_SQL, key)!, sqlValue(value)]);
};

const BATCH_SIZE = 500;

/**
 * Оновлення лише полів oc_product (ціни, залишки, статус…) — пачками по 500 одним запитом
 * замість кількох запитів на кожен товар: інакше 18 тис. товарів пишуться пів години.
 */
const applySimpleBatch = async (columns: string[], rows: Array<{ id: number; values: unknown[] }>) => {
	const selects = rows.map((row, index) =>
		index === 0
			? Prisma.sql`SELECT ${row.id} AS id, ${Prisma.join(row.values.map((value, column) => Prisma.sql`${value} AS ${Prisma.raw(`c${column}`)}`))}`
			: Prisma.sql`SELECT ${row.id}, ${Prisma.join(row.values)}`
	);
	const sets = columns.map((column, index) => Prisma.raw(`p.${column} = v.c${index}`));
	await prisma.$executeRaw`
		UPDATE oc_product p JOIN (${Prisma.join(selects, ' UNION ALL ')}) v ON p.product_id = v.id
		SET ${Prisma.join([...sets, Prisma.raw('p.date_modified = NOW()')])}`;
};

/** Завантажує фото за посиланнями (по 6 одночасно) і підставляє у рядки збережені шляхи */
const downloadRowImages = async (rows: PlannedRow[], progress: ProgressReporter) => {
	const queue = new Map<string, PlannedRow>();
	for (const row of rows) for (const url of remoteImagesOf(row)) if (!queue.has(url)) queue.set(url, row);
	if (!queue.size) return;

	const saved = new Map<string, string>();
	const failed = new Map<string, string>();
	let done = 0;
	progress.stage(`Завантаження фото: 0 з ${queue.size}`);
	await runPool([...queue], 6, async ([url, row]) => {
		if (progress.cancelled()) return;
		try {
			saved.set(url, await downloadImage(url, row.imageFolder, row.name));
		} catch (error) {
			failed.set(url, error instanceof AdminError ? error.message : 'не вдалося завантажити');
		}
		progress.stage(`Завантаження фото: ${++done} з ${queue.size}`);
	});
	progress.stage(null);

	for (const row of rows) {
		const problems = remoteImagesOf(row).filter(url => failed.has(url) || !saved.has(url));
		problems.forEach(url => progress.note(row.line, `Фото не збережено (${failed.get(url) ?? 'імпорт зупинено'}): ${url.slice(0, 200)}`));
		const local = (list: string[]) => list.filter(item => !isRemoteImage(item) || saved.has(item)).map(item => saved.get(item) ?? item);
		if (row.action === 'create') {
			const s = row.parsed.scalars;
			if (s.image && isRemoteImage(s.image)) s.image = saved.get(s.image) ?? '';
			if (row.parsed.images) row.parsed.images = local(row.parsed.images);
		} else if (row.change) {
			const product = row.change.product;
			// Головне фото не завантажилось — лишаємо поточне
			if (product.image && isRemoteImage(product.image)) {
				if (saved.has(product.image)) product.image = saved.get(product.image)!;
				else delete product.image;
			}
			if (row.change.images) row.change.images = local(row.change.images);
		}
	}
};

export const applyProductImport = async (plan: ProductImportPlan, progress: ProgressReporter) => {
	try {
		// Спершу довідники: бренди, характеристики, категорії
		const reference = await loadReference();
		const manufacturers = new Map([...reference.manufacturers].map(([id, name]) => [name.toLowerCase(), id]));
		for (const name of plan.missingManufacturers) {
			if (!manufacturers.has(name.toLowerCase())) manufacturers.set(name.toLowerCase(), await createManufacturer(name));
		}
		const attributes = new Map<AttributeColumn, number>();
		for (const column of plan.newAttributes) attributes.set(column, await createAttribute(column.name));

		const paths = await loadCategoryPaths();
		const categoryIds = new Map<string, number>();
		for (const path of plan.missingCategories) categoryIds.set(path.toLowerCase(), await paths.ensure(path));
		const categoryId = (path: string) => {
			const known = categoryIds.get(path.toLowerCase()) ?? paths.resolve(path).id;
			if (!known) throw new AdminError(`Категорію «${path}» не знайдено`);
			return known;
		};
		const refs: Refs = { manufacturers, attributes, categoryId };

		await downloadRowImages(plan.rows, progress);
		if (progress.cancelled()) return;

		// Прості оновлення (лише поля oc_product) — пачками, згрупованими за набором полів
		const groups = new Map<string, { columns: string[]; rows: Array<{ row: PlannedRow; values: unknown[] }> }>();
		const single: PlannedRow[] = [];
		for (const row of plan.rows) {
			const simple = row.action === 'update' && row.change ? simpleProductUpdate(row.change, refs) : null;
			if (!simple) {
				// Головне фото не завантажилось і більше нічого не змінюється
				if (row.action === 'update' && row.change && !Object.keys(row.change.product).length && !row.change.categories && !row.change.images && !row.change.attributes.size && row.change.manufacturerId === undefined && !row.change.manufacturer) continue;
				single.push(row);
				continue;
			}
			const columns = simple.map(([column]) => column);
			const key = columns.join(',');
			const group = groups.get(key) ?? { columns, rows: [] };
			group.rows.push({ row, values: simple.map(([, value]) => value) });
			groups.set(key, group);
		}
		for (const group of groups.values()) {
			for (let index = 0; index < group.rows.length; index += BATCH_SIZE) {
				if (progress.cancelled()) return;
				const chunk = group.rows.slice(index, index + BATCH_SIZE);
				try {
					await applySimpleBatch(group.columns, chunk.map(item => ({ id: item.row.id!, values: item.values })));
					chunk.forEach(item => progress.step(item.row.line, 'updated', undefined, item.row.id!));
				} catch (error) {
					// Пачка не записалась — пишемо її товари по одному, щоб знайти проблемний рядок
					console.error('Import batch failed, retrying row by row:', error);
					single.push(...chunk.map(item => item.row));
				}
			}
		}

		// Решта: оновлення по 4 одночасно (окрім зміни SEO-адреси — щоб не зіткнулись однакові), створення — по черзі
		const writeRow = async (row: PlannedRow) => {
			if (progress.cancelled()) return;
			try {
				if (row.action === 'create') {
					const id = await applyCreate(row.parsed, refs);
					progress.step(row.line, 'created', undefined, id);
				} else {
					await applyUpdate(row.id!, row.change!, refs);
					progress.step(row.line, 'updated', undefined, row.id!);
				}
			} catch (error) {
				if (!(error instanceof AdminError)) console.error(`Import line ${row.line} failed:`, error);
				progress.step(row.line, 'failed', error instanceof AdminError ? error.message : 'Помилка запису в базу');
			}
		};
		const parallel = single.filter(row => row.action === 'update' && !row.change?.product.keyword);
		await runPool(parallel, 4, writeRow);
		for (const row of single.filter(row => !parallel.includes(row))) await writeRow(row);
	} finally {
		invalidateCatalog();
	}
};
