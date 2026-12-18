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
import { deleteProducts, saveProduct, setProductsStatus } from '../admin/products';
import { getShopSettings } from '../settings';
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
import { MULTI_SEPARATOR, parseBool, splitMulti, type Table, type TableRow, type XmlLayout } from './format';
import { ensureFilterGroup, parseDateText } from './entities';
import { storeReport } from './report';
import { compileTemplate, renderTemplate, TemplateError } from './xmlTemplate';
import { DEFAULT_YML_TEMPLATE } from '@/shared/ymlTemplate';
import type { ExportFilters, ExportOptions, ImportIssue, ImportOptions, ImportPreview, ProductMatchKey, ReportRow } from '@/types/importExport';
import { T, A } from '@/server/tables';

// ---------- колонки ----------

export type ProductField =
	| 'id'
	| 'sku'
	| 'model'
	| 'name'
	| 'manufacturer'
	| 'price'
	| 'special'
	| 'quantity'
	| 'minimum'
	| 'subtract'
	| 'stockStatus'
	| 'status'
	| 'sortOrder'
	| 'categories'
	| 'mainCategory'
	| 'image'
	| 'images'
	| 'description'
	| 'metaTitle'
	| 'metaDescription'
	| 'metaH1'
	| 'keyword'
	| 'indexable'
	| 'imageAlt'
	| 'ean'
	| 'upc'
	| 'mpn'
	| 'jan'
	| 'isbn'
	| 'location'
	| 'weight'
	| 'length'
	| 'width'
	| 'height'
	| 'dateAvailable'
	| 'filters'
	| 'related'
	| 'label'
	| 'dateAdded'
	| 'dateModified'
	| 'url';

export interface ProductColumn {
	key: ProductField;
	label: string;
	list?: string;
	exportOnly?: boolean;
	numeric?: boolean;
	help?: string; // підказка: формат значення
	quick?: boolean; // доступне у «Швидкому оновленні»
}

export const PRODUCT_COLUMNS: ProductColumn[] = [
	{ key: 'id', label: 'ID', numeric: true, quick: true, help: 'Номер товару в базі сайту. Для нових товарів — порожньо.' },
	{ key: 'sku', label: 'Артикул', quick: true, help: 'Артикул (SKU), до 64 символів. Найзручніший ключ для пошуку товарів.' },
	{ key: 'model', label: 'Модель', quick: true, help: 'Код моделі, до 64 символів.' },
	{ key: 'name', label: 'Назва', help: 'Обов’язково для нових товарів, до 255 символів.' },
	{ key: 'manufacturer', label: 'Бренд', help: 'Назва бренду; якщо його немає — створиться (коли дозволено створення).' },
	{
		key: 'price',
		label: 'Ціна',
		numeric: true,
		quick: true,
		help: 'Число: 125.50 або 125,50. Пробіли й «грн» прибираються функцією «Перетворити на число».',
	},
	{
		key: 'special',
		label: 'Акційна ціна',
		numeric: true,
		quick: true,
		help: 'Ціна зі знижкою: «99» або «99:2026-12-01:2026-12-31» (з датами дії). Порожньо — прибрати акцію.',
	},
	{
		key: 'quantity',
		label: 'Кількість',
		numeric: true,
		quick: true,
		help: 'Залишок, ціле число. Режим «додати / відняти» — у налаштуваннях імпорту.',
	},
	{ key: 'minimum', label: 'Мінімальне замовлення', numeric: true, help: 'Ціле число, типово 1.' },
	{ key: 'subtract', label: 'Списувати зі складу', numeric: true, help: '1 / 0, так / ні.' },
	{ key: 'stockStatus', label: 'Статус, коли немає', quick: true, help: 'Назва статусу («Немає в наявності», «Під замовлення») або його ID.' },
	{ key: 'status', label: 'Увімкнено', numeric: true, quick: true, help: '1 / 0, так / ні, on / off, true / false.' },
	{ key: 'sortOrder', label: 'Порядок', numeric: true, help: 'Ціле число; менше — вище в списку.' },
	{
		key: 'categories',
		label: 'Категорії',
		list: 'category',
		help: 'Шляхи через « > », кілька — через « | »: «Кліпси > Бампер | Кліпси > Двері». Немає — створяться.',
	},
	{ key: 'mainCategory', label: 'Основна категорія', help: 'Шлях однієї категорії; від неї будується адреса товару.' },
	{ key: 'image', label: 'Головне фото', help: 'Посилання https://… (завантажиться на сайт) або шлях на сайті.' },
	{ key: 'images', label: 'Додаткові фото', list: 'image', help: 'Кілька посилань через « | » або з різних колонок.' },
	{ key: 'description', label: 'Опис', help: 'HTML або текст.' },
	{ key: 'metaTitle', label: 'Meta title' },
	{ key: 'metaDescription', label: 'Meta description' },
	{ key: 'metaH1', label: 'H1' },
	{ key: 'keyword', label: 'SEO-адреса', help: 'Латиниця, цифри, дефіси. Порожньо — згенерується з назви.' },
	{ key: 'indexable', label: 'Індексувати', numeric: true, help: '1 — індексувати пошуковиками, 0 — noindex.' },
	{ key: 'imageAlt', label: 'Alt фото' },
	{ key: 'ean', label: 'EAN', quick: true, help: 'Штрихкод EAN-13, до 14 символів.' },
	{ key: 'upc', label: 'UPC', help: 'Штрихкод UPC, до 12 символів.' },
	{ key: 'mpn', label: 'MPN', help: 'Код виробника (Manufacturer Part Number), до 64 символів.' },
	{ key: 'jan', label: 'JAN', help: 'До 13 символів.' },
	{ key: 'isbn', label: 'ISBN', help: 'До 17 символів.' },
	{ key: 'location', label: 'Розташування', quick: true, help: 'Місце на складі, до 128 символів.' },
	{ key: 'weight', label: 'Вага', numeric: true, help: 'Число в одиницях ваги товару (кг).' },
	{ key: 'length', label: 'Довжина', numeric: true },
	{ key: 'width', label: 'Ширина', numeric: true },
	{ key: 'height', label: 'Висота', numeric: true },
	{ key: 'dateAvailable', label: 'Дата надходження', help: '2026-12-17 або 17.12.2026.' },
	{
		key: 'filters',
		label: 'Фільтри',
		list: 'filter',
		help: '«Група: Значення», кілька через « | »: «Колір: Чорний | Діаметр: 8 мм». Немає — створяться.',
	},
	{
		key: 'related',
		label: 'Супутні товари',
		list: 'related',
		help: 'Товари тим самим ключем, що й пошук (артикул, модель, ID…), через « | ». Зв’язок двосторонній.',
	},
	{
		key: 'label',
		label: 'Мітка імпорту',
		quick: true,
		help: 'Довільний текст до 64 символів (поле import_batch). Зручно для «вимкнути товари постачальника, яких немає у файлі».',
	},
	{ key: 'dateAdded', label: 'Дата додавання', exportOnly: true },
	{ key: 'dateModified', label: 'Дата зміни', exportOnly: true },
	{ key: 'url', label: 'Посилання на сайті', exportOnly: true },
];

const LABEL: Record<ProductField, string> = Object.fromEntries(PRODUCT_COLUMNS.map(column => [column.key, column.label])) as Record<
	ProductField,
	string
>;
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
	ean: string;
	upc: string;
	mpn: string;
	jan: string;
	isbn: string;
	location: string;
	weight: number;
	length: number;
	width: number;
	height: number;
	dateAvailable: string;
	label: string;
	dateAdded: string;
	dateModified: string;
	categoryIds: number[];
	mainCategoryId: number | null;
	images: string[];
	attributes: Map<number, string>;
	filters: string[]; // «Група: Значення» (лише якщо завантажені)
	related: number[];
	special: string; // «99» або «99:2026-12-01:2026-12-31»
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
			FROM ${T.attribute} a
			LEFT JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.attribute_group} ag ON ag.attribute_group_id = a.attribute_group_id`,
		prisma.$queryRaw<Array<{ id: number; name: string }>>`SELECT manufacturer_id AS id, name FROM ${T.manufacturer}`,
		prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT stock_status_id AS id, name FROM ${T.stock_status} WHERE language_id = ${LANGUAGE_ID}`,
	]);
	return {
		attributes: new Map(
			attributes.map(row => [
				toNumber(row.id),
				{
					id: toNumber(row.id),
					name: decodeText(row.name ?? '') || `Характеристика ${row.id}`,
					groupSort: toNumber(row.groupSort),
					sort: toNumber(row.sort),
				},
			])
		),
		manufacturers: new Map(manufacturers.map(row => [toNumber(row.id), decodeText(row.name)])),
		stockStatuses: new Map(stockStatuses.map(row => [toNumber(row.id), decodeText(row.name)])),
	};
};

/** DATE / DATETIME з бази текстом (CAST … AS CHAR: нульові дати OpenCart «0000-00-00» Prisma не читає) */
const dbDate = (value: string | null, withTime = false) => {
	if (!value || value.startsWith('0000')) return '';
	return withTime ? value.slice(0, 19) : value.slice(0, 10);
};

const FAR_PAST = '2000-01-01';
const FAR_FUTURE = '2099-12-31';
const specialText = (price: number, start: string, end: string) =>
	start === FAR_PAST && end === FAR_FUTURE ? String(price) : `${price}:${start === FAR_PAST ? '' : start}:${end === FAR_FUTURE ? '' : end}`;

export interface StateExtras {
	filters?: boolean;
	related?: boolean;
	special?: boolean;
}

/** Усі товари (або лише ids) одним набором запитів — для експорту й порівняння під час імпорту */
const loadProductStates = async (ids?: number[], withDescription = true, extras: StateExtras = {}): Promise<Map<number, ProductState>> => {
	await ensureSiteTables();
	if (ids && !ids.length) return new Map();
	const filter = (column: Prisma.Sql) => (ids ? Prisma.sql`WHERE ${column} IN (${Prisma.join(ids)})` : Prisma.empty);
	const description = withDescription ? Prisma.sql`pd.description` : Prisma.sql`''`;

	const [rows, categories, attributes, images, keywords, filterRows, relatedRows, specialRows] = await Promise.all([
		prisma.$queryRaw<
			Array<{
				id: number;
				sku: string;
				model: string;
				name: string | null;
				manufacturerId: number;
				price: Prisma.Decimal;
				quantity: number;
				minimum: number;
				subtract: number;
				stockStatusId: number;
				status: number;
				sortOrder: number;
				image: string | null;
				description: string | null;
				metaTitle: string | null;
				metaDescription: string | null;
				metaH1: string | null;
				noindex: number;
				imageAlt: string | null;
				ean: string;
				upc: string;
				mpn: string;
				jan: string;
				isbn: string;
				location: string;
				weight: Prisma.Decimal;
				length: Prisma.Decimal;
				width: Prisma.Decimal;
				height: Prisma.Decimal;
				dateAvailable: string | null;
				label: string | null;
				dateAdded: string | null;
				dateModified: string | null;
			}>
		>`
			SELECT p.product_id AS id, p.sku, p.model, pd.name, p.manufacturer_id AS manufacturerId, p.price, p.quantity, p.minimum,
				p.subtract, p.stock_status_id AS stockStatusId, p.status, p.sort_order AS sortOrder, p.image,
				${description} AS description, pd.meta_title AS metaTitle, pd.meta_description AS metaDescription, pd.meta_h1 AS metaH1,
				p.noindex, ks.image_alt AS imageAlt, p.ean, p.upc, p.mpn, p.jan, p.isbn, p.location, p.weight, p.length, p.width, p.height,
				CAST(p.date_available AS CHAR) AS dateAvailable, p.import_batch AS label, CAST(p.date_added AS CHAR) AS dateAdded,
				CAST(p.date_modified AS CHAR) AS dateModified
			FROM ${T.product} p
			LEFT JOIN ${T.product_description} pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${A.product_seo} ks ON ks.product_id = p.product_id
			${filter(Prisma.sql`p.product_id`)}
			ORDER BY p.product_id`,
		prisma.$queryRaw<Array<{ productId: number; categoryId: number; main: number }>>`
			SELECT product_id AS productId, category_id AS categoryId, main_category AS main FROM ${T.product_to_category}
			${filter(Prisma.sql`product_id`)}`,
		prisma.$queryRaw<Array<{ productId: number; attributeId: number; text: string }>>`
			SELECT product_id AS productId, attribute_id AS attributeId, text FROM ${T.product_attribute}
			${ids ? Prisma.sql`WHERE product_id IN (${Prisma.join(ids)}) AND` : Prisma.sql`WHERE`} language_id = ${LANGUAGE_ID}`,
		prisma.$queryRaw<Array<{ productId: number; image: string | null }>>`
			SELECT product_id AS productId, image FROM ${T.product_image} ${filter(Prisma.sql`product_id`)}
			ORDER BY product_id, sort_order, product_image_id`,
		prisma.$queryRaw<Array<{ query: string; keyword: string }>>`
			SELECT query, keyword FROM ${T.seo_url}
			WHERE store_id = ${STORE_ID} AND language_id = ${LANGUAGE_ID} AND query LIKE 'product_id=%'`,
		extras.filters
			? prisma.$queryRaw<Array<{ productId: number; name: string | null; groupName: string | null }>>`
				SELECT pf.product_id AS productId, fd.name, fgd.name AS groupName FROM ${T.product_filter} pf
				JOIN ${T.filter} f ON f.filter_id = pf.filter_id
				LEFT JOIN ${T.filter_description} fd ON fd.filter_id = f.filter_id AND fd.language_id = ${LANGUAGE_ID}
				LEFT JOIN ${T.filter_group_description} fgd ON fgd.filter_group_id = f.filter_group_id AND fgd.language_id = ${LANGUAGE_ID}
				${filter(Prisma.sql`pf.product_id`)}`
			: Promise.resolve([]),
		extras.related
			? prisma.$queryRaw<Array<{ productId: number; relatedId: number }>>`
				SELECT product_id AS productId, related_id AS relatedId FROM ${T.product_related} ${filter(Prisma.sql`product_id`)}`
			: Promise.resolve([]),
		extras.special
			? prisma.$queryRaw<Array<{ productId: number; price: Prisma.Decimal; dateStart: string | null; dateEnd: string | null }>>`
				SELECT product_id AS productId, price, CAST(date_start AS CHAR) AS dateStart, CAST(date_end AS CHAR) AS dateEnd FROM ${T.product_special}
				${filter(Prisma.sql`product_id`)} ORDER BY priority, price`
			: Promise.resolve([]),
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
			ean: row.ean ?? '',
			upc: row.upc ?? '',
			mpn: row.mpn ?? '',
			jan: row.jan ?? '',
			isbn: row.isbn ?? '',
			location: decodeText(row.location ?? ''),
			weight: toNumber(row.weight),
			length: toNumber(row.length),
			width: toNumber(row.width),
			height: toNumber(row.height),
			dateAvailable: dbDate(row.dateAvailable),
			label: row.label ?? '',
			dateAdded: dbDate(row.dateAdded, true),
			dateModified: dbDate(row.dateModified, true),
			categoryIds: [],
			mainCategoryId: null,
			images: [],
			attributes: new Map(),
			filters: [],
			related: [],
			special: '',
		});
	}
	for (const row of filterRows) {
		states.get(toNumber(row.productId))?.filters.push(`${decodeText(row.groupName ?? '')}: ${decodeText(row.name ?? '')}`);
	}
	for (const row of relatedRows) states.get(toNumber(row.productId))?.related.push(toNumber(row.relatedId));
	for (const row of specialRows) {
		const state = states.get(toNumber(row.productId));
		if (state && !state.special)
			state.special = specialText(toNumber(row.price), dbDate(row.dateStart) || FAR_PAST, dbDate(row.dateEnd) || FAR_FUTURE);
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
	filters: ExportFilters;
	options: ExportOptions;
	fields?: string[]; // ключі колонок у потрібному порядку; порожньо — усі
	attributes?: 'all' | 'none';
	origin?: string; // адреса сайту для повних посилань на фото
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

const inRange = (value: number, min: string, max: string) =>
	(min.trim() === '' || value >= Number(min.replace(',', '.'))) && (max.trim() === '' || value <= Number(max.replace(',', '.')));

const formatDate = (value: string, format: ExportOptions['dateFormat']) => {
	if (!value || format === 'datetime') return value;
	if (format === 'eu') {
		const [day, time] = value.split(' ');
		const [year, month, date] = day.split('-');
		return `${date}.${month}.${year}${time ? ` ${time}` : ''}`;
	}
	return value.slice(0, 10);
};

/** Товари за фільтрами експорту */
export const selectProducts = async (filters: ExportFilters, extras: StateExtras = {}, withDescription = true) => {
	let ids: number[] | undefined;
	if (filters.categoryIds.length) {
		const branches = (await Promise.all(filters.categoryIds.map(id => getBranchIds(id)))).flat();
		const rows = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT DISTINCT product_id AS id FROM ${T.product_to_category} WHERE category_id IN (${Prisma.join([...new Set(branches)])})`;
		ids = rows.map(row => toNumber(row.id));
	}
	const states = await loadProductStates(ids, withDescription, extras);
	const models = filters.models
		.split('|')
		.map(item => item.trim().toLowerCase())
		.filter(Boolean);
	const name = filters.name.trim().toLowerCase();
	const list = [...states.values()].filter(
		state =>
			(!filters.status || state.status === (filters.status === 'on')) &&
			(!filters.manufacturerIds.length || filters.manufacturerIds.includes(state.manufacturerId)) &&
			(!name || state.name.toLowerCase().includes(name)) &&
			(!models.length || models.includes(state.model.toLowerCase()) || models.includes(state.sku.toLowerCase())) &&
			(!filters.label || state.label === filters.label) &&
			inRange(state.price, filters.priceMin, filters.priceMax) &&
			inRange(state.quantity, filters.quantityMin, filters.quantityMax) &&
			(!filters.dateFrom || state.dateAdded.slice(0, 10) >= filters.dateFrom) &&
			(!filters.dateTo || state.dateAdded.slice(0, 10) <= filters.dateTo) &&
			(!filters.modifiedFrom || state.dateModified.slice(0, 10) >= filters.modifiedFrom)
	);
	const start = Math.max(0, filters.start || 0);
	return filters.limit ? list.slice(start, start + filters.limit) : list.slice(start);
};

export const exportProducts = async (filter: ProductExportFilter): Promise<{ headers: string[]; rows: string[][] }> => {
	const { filters, options } = filter;
	const columns = filter.fields?.length
		? filter.fields.map(key => PRODUCT_COLUMNS.find(column => column.key === key)).filter((column): column is ProductColumn => Boolean(column))
		: PRODUCT_COLUMNS;
	const keys = new Set(columns.map(column => column.key));
	const [products, reference, paths] = await Promise.all([
		selectProducts(filters, { filters: keys.has('filters'), related: keys.has('related'), special: keys.has('special') }, keys.has('description')),
		loadReference(),
		loadCategoryPaths(),
	]);
	const skuOf = keys.has('related')
		? new Map((await loadProductStates(undefined, false)).values().map(state => [state.id, state.sku || String(state.id)]))
		: new Map<number, string>();

	const attributes =
		filter.attributes === 'none'
			? []
			: attributeHeaders(
					reference,
					products.flatMap(product => [...product.attributes.keys()])
				);
	const origin = (filter.origin ?? '').replace(/\/+$/, '');
	const picture = (path: string) => {
		if (!path) return '';
		if (options.imagePath !== 'absolute') return path;
		const url = imageUrl(path) ?? '';
		return url.startsWith('/') ? `${origin}${url}` : url;
	};
	const multiplier = options.priceMultiplier > 0 ? options.priceMultiplier : 1;
	const price = (value: number) => {
		const result = value * multiplier;
		return String(options.priceRound === '' ? Math.round(result * 10000) / 10000 : Number(result.toFixed(Number(options.priceRound))));
	};

	// Фото окремими колонками: «Фото 1», «Фото 2»… замість «Головне фото» + «Додаткові фото»
	const photoColumns = options.imageMode === 'columns' && (keys.has('image') || keys.has('images'));
	const photoCount = photoColumns ? Math.max(1, ...products.map(product => (product.image ? 1 : 0) + product.images.length)) : 0;
	const baseColumns = photoColumns ? columns.filter(column => column.key !== 'image' && column.key !== 'images') : columns;
	const headers = [
		...baseColumns.map(column => column.label),
		...Array.from({ length: photoCount }, (_, index) => `Фото ${index + 1}`),
		...attributes.map(attribute => attribute.header),
	];

	const rows = products.map(product => {
		const mainPath = product.mainCategoryId ? paths.pathOf.get(product.mainCategoryId) : undefined;
		const keyword = product.keyword && product.keyword.endsWith(`-${product.id}`) ? product.keyword : `${product.keyword || 'tovar'}-${product.id}`;
		const special = product.special ? product.special.replace(/^[\d.]+/, value => price(Number(value))) : '';
		const values: Record<ProductField, string> = {
			id: String(product.id),
			sku: product.sku,
			model: product.model,
			name: product.name,
			manufacturer: reference.manufacturers.get(product.manufacturerId) ?? '',
			price: price(product.price),
			special,
			quantity: String(product.quantity),
			minimum: String(product.minimum),
			subtract: product.subtract ? '1' : '0',
			stockStatus: reference.stockStatuses.get(product.stockStatusId) ?? '',
			status: product.status ? '1' : '0',
			sortOrder: String(product.sortOrder),
			categories: product.categoryIds
				.map(id => paths.pathOf.get(id))
				.filter(Boolean)
				.join(MULTI_SEPARATOR),
			mainCategory: mainPath ?? '',
			image: picture(product.image),
			images: product.images.map(picture).join(MULTI_SEPARATOR),
			description: product.description,
			metaTitle: product.metaTitle,
			metaDescription: product.metaDescription,
			metaH1: product.metaH1,
			keyword: product.keyword,
			indexable: product.indexable ? '1' : '0',
			imageAlt: product.imageAlt,
			ean: product.ean,
			upc: product.upc,
			mpn: product.mpn,
			jan: product.jan,
			isbn: product.isbn,
			location: product.location,
			weight: product.weight ? String(product.weight) : '',
			length: product.length ? String(product.length) : '',
			width: product.width ? String(product.width) : '',
			height: product.height ? String(product.height) : '',
			dateAvailable: formatDate(product.dateAvailable, options.dateFormat),
			filters: product.filters.join(MULTI_SEPARATOR),
			related: product.related.map(id => skuOf.get(id) ?? String(id)).join(MULTI_SEPARATOR),
			label: product.label,
			dateAdded: formatDate(product.dateAdded, options.dateFormat),
			dateModified: formatDate(product.dateModified, options.dateFormat),
			url:
				mainPath && product.mainCategoryId
					? `${origin}/categories/${encodeURIComponent(paths.slugOf(product.mainCategoryId))}/${encodeURIComponent(keyword)}`
					: '',
		};
		const photos = photoColumns ? [product.image, ...product.images].filter(Boolean).map(picture) : [];
		return [
			...baseColumns.map(column => values[column.key]),
			...Array.from({ length: photoCount }, (_, index) => photos[index] ?? ''),
			...attributes.map(attribute => product.attributes.get(attribute.id) ?? ''),
		];
	});
	return { headers, rows };
};

/** Дані для шаблону XML-прайсу: магазин, категорії, товари (див. YML_TEMPLATE_VARIABLES) */
export const buildYmlData = async (filter: ProductExportFilter, shopName: string) => {
	const { filters, options } = filter;
	const [products, reference, paths] = await Promise.all([selectProducts(filters, { special: true }), loadReference(), loadCategoryPaths()]);
	const origin = (filter.origin ?? '').replace(/\/+$/, '');
	const picture = (path: string) => {
		const url = imageUrl(path) ?? '';
		return url.startsWith('/') ? `${origin}${url}` : url;
	};
	const multiplier = options.priceMultiplier > 0 ? options.priceMultiplier : 1;
	const price = (value: number) => {
		const result = value * multiplier;
		return String(options.priceRound === '' ? Math.round(result * 100) / 100 : Number(result.toFixed(Number(options.priceRound))));
	};
	const categoryIds = new Set(products.map(product => product.mainCategoryId ?? product.categoryIds[0]).filter((id): id is number => Boolean(id)));
	// Батьківські категорії теж мають бути в списку
	for (const id of [...categoryIds]) {
		let parent = paths.parentOf.get(id);
		while (parent) {
			categoryIds.add(parent);
			parent = paths.parentOf.get(parent);
		}
	}
	// Бренд для маркетплейсів (Rozetka вимагає <vendor>): виробник товару, а якщо не вказаний — характеристика «Бренд»
	const brandAttributes = new Set(
		[...reference.attributes.values()].filter(item => /^(бренд|brand|виробник|торгова марка|марка)$/i.test(item.name.trim())).map(item => item.id)
	);
	const brandOf = (product: (typeof products)[number]) =>
		reference.manufacturers.get(product.manufacturerId) ??
		[...product.attributes].find(([id, value]) => brandAttributes.has(id) && value.trim())?.[1].trim() ??
		'';
	const offers = products.map(product => {
		const categoryId = product.mainCategoryId ?? product.categoryIds[0];
		const keyword = product.keyword && product.keyword.endsWith(`-${product.id}`) ? product.keyword : `${product.keyword || 'tovar'}-${product.id}`;
		const special = product.special ? Number(product.special.split(':')[0]) : 0;
		const onSale = special > 0 && special < product.price;
		const pictures = [product.image, ...product.images].filter(Boolean).slice(0, 10).map(picture);
		const inStock = product.quantity > 0 && product.status;
		return {
			id: product.id,
			available: inStock ? 'true' : 'false',
			inStock,
			status: product.status,
			url: categoryId ? `${origin}/categories/${encodeURIComponent(paths.slugOf(categoryId))}/${encodeURIComponent(keyword)}` : '',
			price: price(onSale ? special : product.price),
			oldPrice: onSale ? price(product.price) : '',
			regularPrice: price(product.price),
			currency: 'UAH',
			categoryId: categoryId ?? '',
			categoryName: categoryId ? paths.nameOf(categoryId) : '',
			categoryPath: categoryId ? (paths.pathOf.get(categoryId) ?? '') : '',
			name: product.name,
			model: product.model,
			sku: product.sku,
			vendorCode: product.sku,
			vendor: brandOf(product),
			quantity: Math.max(0, product.quantity),
			description: product.description,
			picture: pictures[0] ?? '',
			pictures,
			params: [...product.attributes].filter(([, value]) => value).map(([id, value]) => ({ name: reference.attributes.get(id)?.name ?? '', value })),
			ean: product.ean,
			upc: product.upc,
			mpn: product.mpn,
			weight: product.weight || '',
			length: product.length || '',
			width: product.width || '',
			height: product.height || '',
			label: product.label,
		};
	});
	return {
		date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv', dateStyle: 'short', timeStyle: 'short' }).format(new Date()),
		shop: { name: shopName, company: shopName, url: origin, currency: 'UAH' },
		count: offers.length,
		categories: [...categoryIds].map(id => ({
			id,
			parentId: paths.parentOf.get(id) ?? '',
			name: paths.nameOf(id),
			path: paths.pathOf.get(id) ?? '',
		})),
		offers,
	};
};

/** Шаблон профілю або стандартний; помилку в шаблоні показуємо адміну зрозуміло */
const compileYml = (template: string) => {
	try {
		return compileTemplate(template.trim() ? template : DEFAULT_YML_TEMPLATE);
	} catch (error) {
		if (error instanceof TemplateError) throw new AdminError(`Структура XML: ${error.message}`);
		throw error;
	}
};

/** XML-прайс для маркетплейсів (YML: Prom.ua, Rozetka, Hotline…) за структурою з профілю */
export const exportProductsYml = async (filter: ProductExportFilter, shopName: string, template = '') => {
	const nodes = compileYml(template);
	const data = await buildYmlData(filter, shopName);
	return { data: Buffer.from(renderTemplate(nodes, data).text, 'utf8'), rows: data.count };
};

/** Попередній перегляд у редакторі структури: перші кілька товарів і змінні, яких немає в даних */
export const previewProductsYml = async (filter: ProductExportFilter, shopName: string, template: string, limit = 3) => {
	const nodes = compileYml(template);
	const filters = { ...filter.filters, limit: Math.min(filter.filters.limit || limit, limit) };
	const data = await buildYmlData({ ...filter, filters }, shopName);
	const { text, missing } = renderTemplate(nodes, data);
	return { text, missing, rows: data.count };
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
	skip?: string; // пропущено функцією
	remove?: TableRow['remove']; // вимкнути / обнулити / видалити (функція «Вимкнути / видалити, якщо…»)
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
				if (!reference.attributes.has(explicitId))
					issues.push({ line: 1, message: `Колонка «${header}»: характеристики з id ${explicitId} немає — пропущено` });
				else attributes.push({ index, header, id: explicitId, name: reference.attributes.get(explicitId)!.name });
				return;
			}
			const ids = attributeIdsByName.get(name.toLowerCase()) ?? [];
			if (ids.length > 1) {
				issues.push({
					line: 1,
					message: `Колонка «${header}»: у базі кілька характеристик з такою назвою — додайте id, наприклад «${ATTRIBUTE_PREFIX}${name} [${ids[0]}]». Пропущено`,
				});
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
		return { line: row.line, values, attributes: attributeValues, skip: row.skip, remove: row.remove };
	});

// ---------- імпорт: план ----------

type ScalarKey =
	| 'sku'
	| 'model'
	| 'name'
	| 'price'
	| 'quantity'
	| 'minimum'
	| 'subtract'
	| 'stockStatusId'
	| 'status'
	| 'sortOrder'
	| 'image'
	| 'description'
	| 'metaTitle'
	| 'metaDescription'
	| 'metaH1'
	| 'keyword'
	| 'indexable'
	| 'imageAlt'
	| 'ean'
	| 'upc'
	| 'mpn'
	| 'jan'
	| 'isbn'
	| 'location'
	| 'weight'
	| 'length'
	| 'width'
	| 'height'
	| 'dateAvailable'
	| 'label'
	| 'special';

/** Значення з файлу, перевірені й приведені до типів; посилання (бренд, категорії) — ще назвами */
interface ParsedValues {
	scalars: Partial<Pick<ProductState, ScalarKey>>;
	manufacturer?: string; // '' — без бренду
	categories?: string[]; // шляхи
	mainCategory?: string;
	images?: string[];
	filters?: string[]; // «Група: Значення»
	related?: string[]; // ідентифікатори з файлу
	attributes: Map<AttributeColumn, string>;
}

const IMAGE_BASE = imageUrl('x')!.slice(0, -1);
/** Фото OpenCart за повним посиланням — шлях від image/; посилання, вже завантажене раніше, — збережений файл */
const toImagePath = (value: string, field: string, known: Map<string, string>) => {
	const text = value.startsWith(IMAGE_BASE) ? decodeURI(value.slice(IMAGE_BASE.length)) : value;
	return known.get(text) ?? imagePath(text, field);
};

const number = (value: string) => value.replace(/[\s ]/g, '').replace(',', '.');
const decimal = (value: string, field: string) => {
	if (value.trim() === '') return 0;
	const result = Number(number(value));
	if (!Number.isFinite(result) || result < 0 || result > 10_000_000) throw new AdminError(`«${field}»: очікується число від 0`);
	return Math.round(result * 1e6) / 1e6;
};

/** «Група: Значення» → нормалізований вигляд; група обов’язкова */
const filterName = (text: string) => {
	const index = text.indexOf(':');
	const group = index > 0 ? text.slice(0, index).trim() : '';
	const name = index > 0 ? text.slice(index + 1).trim() : '';
	if (!group || !name) throw new AdminError(`«${LABEL.filters}»: «${text}» — потрібно «Група: Значення»`);
	return `${group.slice(0, 64)}: ${name.slice(0, 64)}`;
};

const parseSpecial = (value: string): string => {
	if (!value.trim()) return '';
	const [priceText, startText = '', endText = ''] = value.split(/\s*:\s*/);
	const price = money(number(priceText), LABEL.special);
	const start = startText ? parseDateText(startText, LABEL.special).slice(0, 10) : FAR_PAST;
	const end = endText ? parseDateText(endText, LABEL.special).slice(0, 10) : FAR_FUTURE;
	return specialText(price, start, end);
};

const parseValues = (desired: Desired, reference: Reference, stockStatusIds: Map<string, number>, knownImages: Map<string, string>): ParsedValues => {
	const { values } = desired;
	const parsed: ParsedValues = { scalars: {}, attributes: desired.attributes };
	const s = parsed.scalars;
	if (values.sku !== undefined) s.sku = str(values.sku, 64, LABEL.sku);
	if (values.model !== undefined) s.model = str(values.model, 64, LABEL.model);
	if (values.name !== undefined) s.name = str(values.name, 255, LABEL.name, true);
	if (values.price !== undefined) s.price = values.price === '' ? 0 : money(number(values.price), LABEL.price);
	if (values.quantity !== undefined && values.quantity !== '')
		s.quantity = int(number(values.quantity), LABEL.quantity, { min: -1_000_000, max: 1_000_000 });
	if (values.minimum !== undefined && values.minimum !== '') s.minimum = int(number(values.minimum), LABEL.minimum, { min: 0, max: 100_000 });
	if (values.subtract !== undefined && values.subtract !== '') s.subtract = parseBool(values.subtract, LABEL.subtract);
	if (values.status !== undefined && values.status !== '') s.status = parseBool(values.status, LABEL.status);
	if (values.indexable !== undefined && values.indexable !== '') s.indexable = parseBool(values.indexable, LABEL.indexable);
	if (values.sortOrder !== undefined && values.sortOrder !== '')
		s.sortOrder = int(number(values.sortOrder), LABEL.sortOrder, { min: -1_000_000, max: 1_000_000 });
	if (values.stockStatus !== undefined && values.stockStatus !== '') {
		const id =
			/^\d+$/.test(values.stockStatus) && reference.stockStatuses.has(Number(values.stockStatus))
				? Number(values.stockStatus)
				: stockStatusIds.get(values.stockStatus.toLowerCase());
		if (!id)
			throw new AdminError(
				`«${LABEL.stockStatus}»: невідомий статус «${values.stockStatus}» (є: ${[...reference.stockStatuses.values()].join(', ')})`
			);
		s.stockStatusId = id;
	}
	if (values.image !== undefined) s.image = toImagePath(values.image, LABEL.image, knownImages);
	if (values.description !== undefined) s.description = str(values.description, 60000, LABEL.description);
	if (values.metaTitle !== undefined) s.metaTitle = str(values.metaTitle, 255, LABEL.metaTitle);
	if (values.metaDescription !== undefined) s.metaDescription = str(values.metaDescription, 255, LABEL.metaDescription);
	if (values.metaH1 !== undefined) s.metaH1 = str(values.metaH1, 255, LABEL.metaH1);
	if (values.keyword !== undefined) s.keyword = str(values.keyword, 200, LABEL.keyword).toLowerCase();
	if (values.imageAlt !== undefined) s.imageAlt = str(values.imageAlt, 255, LABEL.imageAlt);
	if (values.ean !== undefined) s.ean = str(values.ean, 14, LABEL.ean);
	if (values.upc !== undefined) s.upc = str(values.upc, 12, LABEL.upc);
	if (values.mpn !== undefined) s.mpn = str(values.mpn, 64, LABEL.mpn);
	if (values.jan !== undefined) s.jan = str(values.jan, 13, LABEL.jan);
	if (values.isbn !== undefined) s.isbn = str(values.isbn, 17, LABEL.isbn);
	if (values.location !== undefined) s.location = str(values.location, 128, LABEL.location);
	for (const key of ['weight', 'length', 'width', 'height'] as const) if (values[key] !== undefined) s[key] = decimal(values[key]!, LABEL[key]);
	if (values.dateAvailable !== undefined && values.dateAvailable !== '')
		s.dateAvailable = parseDateText(values.dateAvailable, LABEL.dateAvailable).slice(0, 10);
	if (values.label !== undefined) s.label = str(values.label, 64, LABEL.label);
	if (values.special !== undefined) s.special = parseSpecial(values.special);
	if (values.manufacturer !== undefined) parsed.manufacturer = str(values.manufacturer, 64, LABEL.manufacturer);
	if (values.categories !== undefined) parsed.categories = [...new Set(splitMulti(values.categories).map(normalizePath))].slice(0, 50);
	if (values.mainCategory !== undefined) parsed.mainCategory = normalizePath(values.mainCategory);
	if (values.images !== undefined)
		parsed.images = [...new Set(splitMulti(values.images).map(item => toImagePath(item, LABEL.images, knownImages)))].slice(0, 50);
	if (values.filters !== undefined) parsed.filters = [...new Set(splitMulti(values.filters).map(filterName))].slice(0, 100);
	if (values.related !== undefined) parsed.related = [...new Set(splitMulti(values.related))].slice(0, 100);
	for (const [column, value] of desired.attributes) if (value.length > 5000) throw new AdminError(`«${column.header}»: задовге значення`);
	return parsed;
};

// HTML-сутності (&quot; і ") на сайті виглядають однаково, а Excel їх розкодовує — порівнюємо без них
const normalizeText = (text: string) => decodeEntities(decodeEntities(text)).replace(/\r\n?/g, '\n').trim();
const sameText = (a: string, b: string) => normalizeText(a) === normalizeText(b);
const sameList = (a: Array<string | number>, b: Array<string | number>) =>
	a
		.map(item => String(item).toLowerCase())
		.sort()
		.join('\n') ===
	b
		.map(item => String(item).toLowerCase())
		.sort()
		.join('\n');

interface Change {
	product: Partial<ProductState>; // поля product / опису / SEO, які змінюються
	manufacturer?: string; // назва бренду, якого ще немає
	manufacturerId?: number;
	categories?: string[];
	mainCategory?: string | null;
	images?: string[];
	filters?: string[];
	related?: number[];
	attributes: Map<AttributeColumn, string>;
	labels: string[]; // назви змінених полів для звіту
}

const labelOfKey = (key: string) => (key === 'stockStatusId' ? LABEL.stockStatus : (LABEL[key as ProductField] ?? key));

/** Що зміниться в товарі порівняно з базою */
const diff = (
	state: ProductState,
	parsed: ParsedValues,
	related: number[] | undefined,
	paths: CategoryPaths,
	manufacturerIds: Map<string, number>
): Change => {
	const change: Change = { product: {}, attributes: new Map(), labels: [] };
	const s = parsed.scalars;
	for (const key of Object.keys(s) as ScalarKey[]) {
		const next = s[key];
		const current = state[key];
		const changed = typeof next === 'string' ? !sameText(next, String(current ?? '')) : next !== current;
		// Порожня SEO-адреса — «згенерувати автоматично»: якщо адреса вже є, не чіпаємо
		if (key === 'keyword' && next === '') continue;
		if (changed) {
			(change.product as Record<string, unknown>)[key] = next;
			change.labels.push(labelOfKey(key));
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
		const nextPaths = [...(parsed.categories ?? currentPaths)];
		const currentMain = state.mainCategoryId ? (paths.pathOf.get(state.mainCategoryId) ?? null) : null;
		let nextMain = parsed.mainCategory !== undefined ? parsed.mainCategory || null : currentMain;
		if (nextMain && !nextPaths.some(path => path.toLowerCase() === nextMain!.toLowerCase())) nextPaths.push(nextMain);
		if (!nextMain || !nextPaths.some(path => path.toLowerCase() === nextMain!.toLowerCase())) nextMain = nextPaths[0] ?? null;
		if (!sameList(nextPaths, currentPaths) || (nextMain ?? '').toLowerCase() !== (currentMain ?? '').toLowerCase()) {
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
	if (parsed.filters !== undefined && !sameList(parsed.filters, state.filters)) {
		change.filters = parsed.filters;
		change.labels.push(LABEL.filters);
	}
	if (related !== undefined && !sameList(related, state.related)) {
		change.related = related;
		change.labels.push(LABEL.related);
	}
	for (const [column, value] of parsed.attributes) {
		const current = column.id ? (state.attributes.get(column.id) ?? '') : '';
		if (!sameText(value, current)) {
			change.attributes.set(column, value);
			change.labels.push(column.header);
		}
	}
	return change;
};

interface KeySource {
	id?: number;
	sku: string;
	model: string;
	manufacturer: string;
	ean: string;
	upc: string;
	mpn: string;
	name: string;
}

const keyOf = (matchBy: ProductMatchKey, state: KeySource) => {
	switch (matchBy) {
		case 'sku':
			return state.sku.trim().toLowerCase();
		case 'model':
			return state.model.trim().toLowerCase();
		case 'brandSku':
			return state.sku ? `${state.manufacturer.trim().toLowerCase()}|${state.sku.trim().toLowerCase()}` : '';
		case 'ean':
			return state.ean.trim();
		case 'upc':
			return state.upc.trim();
		case 'mpn':
			return state.mpn.trim().toLowerCase();
		case 'name':
			return normalizeText(state.name).toLowerCase();
		default:
			return state.id ? String(state.id) : '';
	}
};

const KEY_FIELD: Record<ProductMatchKey, ProductField> = {
	id: 'id',
	sku: 'sku',
	brandSku: 'sku',
	model: 'model',
	ean: 'ean',
	upc: 'upc',
	mpn: 'mpn',
	name: 'name',
};

interface PlannedRow {
	line: number;
	action: 'create' | 'update';
	id: number | null;
	name: string;
	parsed: ParsedValues;
	change: Change | null; // для оновлення (для створення — лише супутні)
	imageFolder: string; // папка для фото за посиланнями — за основною категорією
	imageFailed?: boolean; // фото не завантажилось, а налаштовано «пропустити товар»
	pendingRelated?: string[]; // супутні, яких ще немає в базі, але вони створюються цим же файлом
	createdId?: number;
}

const lastSegment = (path: string | null | undefined) => (path ? (path.split(PATH_SEPARATOR).pop() ?? '') : '');

/** Фото рядка, які ще треба завантажити за посиланням */
const remoteImagesOf = (row: PlannedRow) =>
	(row.action === 'create'
		? [row.parsed.scalars.image ?? '', ...(row.parsed.images ?? [])]
		: [row.change?.product.image ?? '', ...(row.change?.images ?? [])]
	).filter(isRemoteImage);

export type RemovalAction = 'disable' | 'zero' | 'delete';

export interface ProductImportPlan {
	preview: ImportPreview;
	rows: PlannedRow[];
	missingCategories: string[];
	missingManufacturers: string[];
	newAttributes: AttributeColumn[];
	removals: Array<{ id: number; action: RemovalAction }>;
	options: ImportOptions;
}

const REMOVAL_TEXT: Record<RemovalAction, string> = { disable: 'Буде вимкнено', zero: 'Кількість стане 0', delete: 'Буде видалено' };
const REMOVAL_STAGE: Record<RemovalAction, string> = { disable: 'Вимкнення', zero: 'Обнулення залишків', delete: 'Видалення' };

/** Наявні фільтри: «група: назва» (малими) → id */
const loadFilterIds = async () => {
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string | null; groupName: string | null }>>`
		SELECT f.filter_id AS id, fd.name, fgd.name AS groupName FROM ${T.filter} f
		LEFT JOIN ${T.filter_description} fd ON fd.filter_id = f.filter_id AND fd.language_id = ${LANGUAGE_ID}
		LEFT JOIN ${T.filter_group_description} fgd ON fgd.filter_group_id = f.filter_group_id AND fgd.language_id = ${LANGUAGE_ID}`;
	return new Map(rows.map(row => [`${decodeText(row.groupName ?? '')}: ${decodeText(row.name ?? '')}`.toLowerCase(), toNumber(row.id)]));
};

export const planProductImport = async (
	table: Table,
	options: ImportOptions,
	entity: 'products' | 'productUpdate' = 'products'
): Promise<ProductImportPlan> => {
	const issues: ImportIssue[] = [];
	const report: ReportRow[] = [];
	const [reference, paths] = await Promise.all([loadReference(), loadCategoryPaths()]);
	const { fields, attributes } = resolveHeaders(table, reference, issues, options);
	const fieldSet = new Set(fields.values());
	if (!fields.size && !attributes.length)
		throw new AdminError('У файлі не знайдено жодної відомої колонки. Завантажте експорт, щоб побачити формат.');

	const matchBy = (Object.hasOwn(KEY_FIELD, options.matchBy) ? options.matchBy : 'sku') as ProductMatchKey;
	const keyField = KEY_FIELD[matchBy];
	if (!fieldSet.has(keyField) || (matchBy === 'brandSku' && !fieldSet.has('manufacturer'))) {
		if (matchBy !== 'id' || !options.createNew) {
			throw new AdminError(
				matchBy === 'brandSku'
					? 'Для пошуку за брендом і артикулом мають бути співставлені «Бренд» і «Артикул»'
					: `Для пошуку товарів співставте колонку з полем «${LABEL[keyField]}»`
			);
		}
	}

	const desired = readRows(table, fields, attributes, options.skipEmpty);
	// Для порівняння потрібні описи, лише якщо у файлі є колонка опису
	const states = await loadProductStates(undefined, fieldSet.has('description'), {
		filters: fieldSet.has('filters'),
		related: fieldSet.has('related'),
		special: fieldSet.has('special'),
	});
	const manufacturerIds = new Map([...reference.manufacturers].map(([id, name]) => [name.toLowerCase(), id]));
	const stockStatusIds = new Map([...reference.stockStatuses].map(([id, name]) => [name.toLowerCase(), id]));
	const filterIds = fieldSet.has('filters') ? await loadFilterIds() : new Map<string, number>();
	// Посилання на фото, які вже завантажувалися попередніми імпортами, — не нові зміни
	const knownImages = await knownImageSources(
		desired
			.flatMap(row => [row.values.image ?? '', ...splitMulti(row.values.images ?? '')])
			.filter(value => isRemoteImage(value) && !value.startsWith(IMAGE_BASE))
	);

	const keySource = (state: ProductState): KeySource => ({ ...state, manufacturer: reference.manufacturers.get(state.manufacturerId) ?? '' });
	// Індекс товарів бази за вибраним ключем; неоднозначні ключі — список id
	const index = new Map<string, number[]>();
	for (const state of states.values()) {
		const key = keyOf(matchBy, keySource(state));
		if (key) index.set(key, [...(index.get(key) ?? []), state.id]);
	}
	const keyList = options.matchMode === 'contains' ? [...index.entries()] : [];
	const findIds = (key: string) => {
		const exact = index.get(key) ?? [];
		if (exact.length || options.matchMode !== 'contains' || key.length < 3) return exact;
		return [...new Set(keyList.filter(([candidate]) => candidate.includes(key)).flatMap(([, ids]) => ids))];
	};
	// Супутні товари: тим самим ключем, далі — артикул, модель, ID
	const bySku = new Map<string, number>();
	const byModel = new Map<string, number>();
	if (fieldSet.has('related')) {
		for (const state of states.values()) {
			if (state.sku) bySku.set(state.sku.toLowerCase(), state.id);
			if (state.model) byModel.set(state.model.toLowerCase(), state.id);
		}
	}
	// Ідентифікатори всіх рядків файлу: супутній може бути новим товаром з цього ж файлу
	const fileKeys = new Set(
		fieldSet.has('related')
			? desired.flatMap(row =>
					[row.values.sku, row.values.model, row.values.ean, row.values.mpn, row.values.upc].filter(Boolean).map(value => value!.trim().toLowerCase())
				)
			: []
	);
	const resolveRelated = (line: number, identifiers: string[] | undefined) => {
		if (identifiers === undefined) return undefined;
		const result: number[] = [];
		const pending: string[] = [];
		for (const identifier of identifiers) {
			const text = identifier.trim().toLowerCase();
			const found =
				(index.get(text) ?? [])[0] ??
				bySku.get(text) ??
				byModel.get(text) ??
				(/^\d+$/.test(text) && states.has(Number(text)) ? Number(text) : undefined);
			if (found) result.push(found);
			else if (fileKeys.has(text)) pending.push(text);
			else issues.push({ line, message: `Супутній товар «${identifier}» не знайдено — пропущено` });
		}
		return { ids: [...new Set(result)], pending };
	};

	// Прив’язка категорій файлу до категорій сайту
	const bindings = new Map(Object.entries(options.bindings?.map ?? {}).map(([source, id]) => [normalizePath(source).toLowerCase(), Number(id)]));
	const bindingMode = options.bindings?.mode ?? 'mixed';
	const applyBindings = (parsed: ParsedValues): string | null => {
		if (!bindings.size || (parsed.categories === undefined && parsed.mainCategory === undefined)) return null;
		const bound = (path: string) => {
			const id = bindings.get(path.toLowerCase());
			return id ? paths.pathOf.get(id) : undefined;
		};
		const mapped: string[] = [];
		const unbound: string[] = [];
		for (const path of parsed.categories ?? []) {
			const target = bound(path);
			if (target) mapped.push(target);
			else unbound.push(path);
		}
		if (bindingMode === 'skipUnbound' && unbound.length) return `Категорію не прив’язано: ${unbound.join('; ')}`;
		if (bindingMode === 'exclusiveSkip' && !mapped.length) return 'Жодну категорію товару не прив’язано';
		if (parsed.categories !== undefined) {
			const next = bindingMode === 'mixed' ? [...mapped, ...unbound] : mapped;
			parsed.categories = next.length || bindingMode === 'mixed' ? [...new Set(next)] : undefined;
		}
		if (parsed.mainCategory) parsed.mainCategory = bound(parsed.mainCategory) ?? (bindingMode === 'mixed' ? parsed.mainCategory : undefined);
		return null;
	};
	const withParents = (list: string[]) => {
		if (!options.includeParents || options.includeParents === 'none') return list;
		return [
			...new Set(
				list.flatMap(path => {
					const parts = path.split(PATH_SEPARATOR);
					if (parts.length < 2) return [path];
					const parents =
						options.includeParents === 'all'
							? parts.slice(0, -1).map((_, position) => parts.slice(0, position + 1).join(PATH_SEPARATOR))
							: [parts.slice(0, -1).join(PATH_SEPARATOR)];
					return [...parents, path];
				})
			),
		];
	};

	const imageFolderOverride = options.images?.folder ? imageFolder(options.images.folder) : '';
	const rows: PlannedRow[] = [];
	const counts = { create: 0, update: 0, unchanged: 0, skipped: 0, errors: 0 };
	const seenKeys = new Map<string, number>();
	const seenIds = new Set<number>(); // товари бази, присутні у файлі (для «відсутніх»)
	const fileBrands = new Set<number>();
	const fileCategories = new Set<number>();
	const missingCategories = new Set<string>();
	const missingManufacturers = new Set<string>();
	const missingFilters = new Set<string>();
	const changedFields = new Map<string, number>();
	const samples: ImportPreview['samples'] = [];
	const removals = new Map<number, RemovalAction>();

	for (const row of desired) {
		const add = (action: ReportRow['action'], message: string, id: number | null = null, name = row.values.name ?? '') => {
			if (report.length < 100_000) report.push({ line: row.line, action, id, name, message, values: row.values as Record<string, string> });
		};
		const key = keyOf(matchBy, {
			id: row.values.id && /^\d+$/.test(row.values.id) ? Number(row.values.id) : undefined,
			sku: row.values.sku ?? '',
			model: row.values.model ?? '',
			manufacturer: row.values.manufacturer ?? '',
			ean: row.values.ean ?? '',
			upc: row.values.upc ?? '',
			mpn: row.values.mpn ?? '',
			name: row.values.name ?? '',
		});
		const found = key ? findIds(key) : [];
		const foundId = found.length === 1 ? found[0] : null;
		const fail = (message: string) => {
			counts.errors++;
			issues.push({ line: row.line, message });
			add('error', message, foundId);
		};
		// Товар з рядка з помилкою чи пропущеного функцією не вважається «відсутнім у файлі»
		const markSeen = () => {
			if (foundId) seenIds.add(foundId);
		};

		if (row.skip) {
			counts.skipped++;
			if (options.missing?.keepSkipped !== false) markSeen();
			add('skip', row.skip, foundId);
			continue;
		}
		if (row.remove) {
			if (foundId) {
				removals.set(foundId, row.remove);
				seenIds.add(foundId);
				add(row.remove, REMOVAL_TEXT[row.remove], foundId, states.get(foundId)?.name ?? '');
			} else {
				counts.skipped++;
				add('skip', found.length ? 'Кілька товарів з таким ключем — не вимкнено' : 'Товар не знайдено — нічого вимикати');
			}
			continue;
		}
		try {
			if (matchBy === 'id' && row.values.id && !/^\d+$/.test(row.values.id)) {
				fail(`ID «${row.values.id}» — не число`);
				continue;
			}
			markSeen();
			const parsed = parseValues(row, reference, stockStatusIds, knownImages);
			if (key) {
				const previous = seenKeys.get(key);
				if (previous) {
					fail(`Той самий товар уже є у рядку ${previous} — рядок пропущено`);
					continue;
				}
				seenKeys.set(key, row.line);
			}
			if (found.length > 1) {
				fail(
					`У базі кілька товарів з таким ключем (id ${found.slice(0, 5).join(', ')}${found.length > 5 ? '…' : ''}) — оберіть інший спосіб пошуку або ID`
				);
				continue;
			}
			if (!foundId && !options.createNew) {
				counts.skipped++;
				add('skip', 'Немає в базі — створення нових вимкнено');
				continue;
			}
			if (foundId && options.updateExisting === false) {
				counts.skipped++;
				add('skip', 'Вже є в базі — оновлення вимкнено', foundId, states.get(foundId)?.name ?? '');
				continue;
			}

			const bindingSkip = applyBindings(parsed);
			if (bindingSkip) {
				counts.skipped++;
				add('skip', bindingSkip, foundId);
				continue;
			}
			if (parsed.categories) parsed.categories = withParents(parsed.categories);
			if (options.label && row.values.label === undefined) parsed.scalars.label = options.label;

			// Категорії, бренди й фільтри, яких ще немає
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
			const unknownFilters = (parsed.filters ?? []).filter(name => !filterIds.has(name.toLowerCase()));
			if (unknownFilters.length && !options.createMissing) {
				fail(`Немає фільтрів: ${unknownFilters.join('; ')} (створення вимкнено)`);
				continue;
			}
			const relatedResult = resolveRelated(row.line, parsed.related);
			const related = relatedResult?.ids;
			const pendingRelated = relatedResult?.pending.length ? relatedResult.pending : undefined;

			for (const path of parsed.categories ?? []) {
				const id = paths.resolve(path).id;
				if (id) fileCategories.add(id);
			}
			if (parsed.manufacturer) {
				const id = manufacturerIds.get(parsed.manufacturer.toLowerCase());
				if (id) fileBrands.add(id);
			}

			if (!foundId) {
				if (!parsed.scalars.name) {
					fail('Новий товар: заповніть «Назва»');
					continue;
				}
				unknownPaths.forEach(path => missingCategories.add(path));
				unknownFilters.forEach(name => missingFilters.add(name));
				if (parsed.manufacturer && !manufacturerIds.has(parsed.manufacturer.toLowerCase())) missingManufacturers.add(parsed.manufacturer);
				counts.create++;
				const folder = imageFolderOverride || imageFolder(lastSegment(parsed.mainCategory || parsed.categories?.[0]));
				const change: Change = { product: {}, attributes: new Map(), labels: [], related };
				rows.push({ line: row.line, action: 'create', id: null, name: parsed.scalars.name, parsed, change, imageFolder: folder, pendingRelated });
				add('create', 'Буде створено', null, parsed.scalars.name);
				if (samples.length < 30) samples.push({ line: row.line, action: 'create', id: null, name: parsed.scalars.name, fields: [] });
				continue;
			}

			const state = states.get(foundId)!;
			fileBrands.add(state.manufacturerId);
			state.categoryIds.forEach(id => fileCategories.add(id));
			if (parsed.scalars.quantity !== undefined && options.quantityMode === 'add') parsed.scalars.quantity = state.quantity + parsed.scalars.quantity;
			if (parsed.scalars.quantity !== undefined && options.quantityMode === 'subtract')
				parsed.scalars.quantity = state.quantity - parsed.scalars.quantity;
			if (options.statusOnUpdate && parsed.scalars.status === undefined) parsed.scalars.status = options.statusOnUpdate === 'on';

			const change = diff(state, parsed, related, paths, manufacturerIds);
			// Зв’язок з новим товаром файлу: список супутніх зміниться після створення
			if (pendingRelated && !change.related) {
				change.related = related ?? [];
				change.labels.push(LABEL.related);
			}
			if (!change.labels.length) {
				counts.unchanged++;
				add('unchanged', 'Без змін', state.id, state.name);
				continue;
			}
			unknownPaths.forEach(path => missingCategories.add(path));
			unknownFilters.forEach(name => missingFilters.add(name));
			if (change.manufacturer) missingManufacturers.add(change.manufacturer);
			counts.update++;
			change.labels.forEach(label => changedFields.set(label, (changedFields.get(label) ?? 0) + 1));
			const mainPath =
				change.mainCategory ?? (state.mainCategoryId ? paths.pathOf.get(state.mainCategoryId) : null) ?? paths.pathOf.get(state.categoryIds[0]);
			rows.push({
				line: row.line,
				action: 'update',
				id: state.id,
				name: state.name,
				parsed,
				change,
				imageFolder: imageFolderOverride || imageFolder(lastSegment(mainPath)),
				pendingRelated,
			});
			add('update', `Зміниться: ${change.labels.join(', ')}`, state.id, state.name);
			if (samples.length < 30) samples.push({ line: row.line, action: 'update', id: state.id, name: state.name, fields: change.labels });
		} catch (error) {
			if (error instanceof AdminError) fail(error.message);
			else throw error;
		}
	}

	// Товари бази, яких немає у файлі
	const missing = options.missing;
	if (missing && missing.mode !== 'none') {
		if (!seenIds.size) {
			issues.push({
				line: 0,
				message: 'Жоден товар файлу не знайдено в базі — обробку відсутніх товарів пропущено (щоб помилково не вимкнути весь каталог)',
			});
		} else {
			for (const state of states.values()) {
				if (seenIds.has(state.id) || removals.has(state.id)) continue;
				if (missing.scope === 'label' && state.label !== missing.scopeLabel) continue;
				if (missing.scope === 'noLabel' && state.label !== '') continue;
				if (missing.mode === 'missingBrand' && !fileBrands.has(state.manufacturerId)) continue;
				if (missing.mode === 'missingCategory' && !state.categoryIds.some(id => fileCategories.has(id))) continue;
				if (missing.action === 'disable' && !state.status) continue;
				if (missing.action === 'zero' && state.quantity === 0) continue;
				removals.set(state.id, missing.action);
				if (report.length < 100_000) {
					report.push({
						line: 0,
						action: missing.action,
						id: state.id,
						name: state.name,
						message: `Немає у файлі — ${REMOVAL_TEXT[missing.action].toLowerCase()}`,
						values: {},
					});
				}
			}
		}
	}

	const removalGroups = (['disable', 'zero', 'delete'] as const)
		.map(action => {
			const ids = [...removals].filter(([, value]) => value === action).map(([id]) => id);
			return { action, count: ids.length, samples: ids.slice(0, 20).map(id => ({ id, name: states.get(id)?.name ?? '' })) };
		})
		.filter(group => group.count);

	const newAttributes = attributes.filter(column => column.id === null);
	const downloads = options.images?.download === false ? 0 : new Set(rows.flatMap(remoteImagesOf)).size;
	return {
		rows,
		options,
		missingCategories: [...missingCategories],
		missingManufacturers: [...missingManufacturers],
		newAttributes,
		removals: [...removals].map(([id, action]) => ({ id, action })),
		preview: {
			entity,
			total: desired.length,
			imagesToDownload: downloads,
			...counts,
			removals: removalGroups,
			columns: [...fields.values()].map(field => LABEL[field]).concat(attributes.map(column => column.header)),
			changedFields: [...changedFields].map(([field, count]) => ({ field, count })).sort((a, b) => b.count - a.count),
			willCreate: {
				categories: [...missingCategories],
				manufacturers: [...missingManufacturers],
				attributes: newAttributes.map(column => column.name),
				filters: [...missingFilters],
			},
			samples,
			issues: issues.slice(0, 300),
			issueCount: issues.length,
			reportId: storeReport(report),
		},
	};
};

// ---------- імпорт: запис ----------

const createManufacturer = async (name: string): Promise<number> =>
	withConnection(async tx => {
		await tx.$executeRaw`INSERT INTO ${T.manufacturer} (name, image, sort_order, noindex) VALUES (${name}, '', 0, 1)`;
		const id = await lastInsertId(tx);
		await tx.$executeRaw`INSERT IGNORE INTO ${T.manufacturer_to_store} (manufacturer_id, store_id) VALUES (${id}, ${STORE_ID})`;
		await tx.$executeRaw`
			INSERT IGNORE INTO ${T.manufacturer_description}
				(manufacturer_id, language_id, description, description3, meta_description, meta_keyword, meta_title, meta_h1)
			VALUES (${id}, ${LANGUAGE_ID}, '', '', '', '', '', '')`;
		return id;
	});

const createAttribute = async (name: string): Promise<number> =>
	withConnection(async tx => {
		await tx.$executeRaw`INSERT INTO ${T.attribute} (attribute_group_id, sort_order) VALUES (${DEFAULT_ATTRIBUTE_GROUP_ID}, 0)`;
		const id = await lastInsertId(tx);
		await tx.$executeRaw`INSERT INTO ${T.attribute_description} (attribute_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})`;
		return id;
	});

export interface ProgressReporter {
	step: (line: number, outcome: 'created' | 'updated' | 'failed', message?: string, id?: number) => void;
	note: (line: number, message: string) => void; // зауваження без провалу рядка
	stage: (text: string | null) => void; // що зараз робиться (завантаження фото…)
	cancelled: () => boolean; // адміністратор натиснув «Зупинити»
	/** Пауза: чекає, поки її знімуть; true — імпорт зупинено */
	halt: () => Promise<boolean>;
	removed: (count: number) => void; // вимкнено / обнулено / видалено відсутніх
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
	ean: 'ean',
	upc: 'upc',
	mpn: 'mpn',
	jan: 'jan',
	isbn: 'isbn',
	location: 'location',
	weight: 'weight',
	length: 'length',
	width: 'width',
	height: 'height',
	dateAvailable: 'date_available',
	label: 'import_batch',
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

type Refs = {
	manufacturers: Map<string, number>;
	attributes: Map<AttributeColumn, number>;
	categoryId: (path: string) => number;
	filterId: (name: string) => Promise<number>;
	customerGroupId: number;
	filterToCategory: boolean;
};

const applyUpdate = async (id: number, change: Change, refs: Refs) => {
	const product = { ...change.product } as Partial<ProductState>;
	if (change.manufacturerId !== undefined) product.manufacturerId = change.manufacturerId;
	if (change.manufacturer) product.manufacturerId = refs.manufacturers.get(change.manufacturer.toLowerCase());
	// Фільтри створюються до запису товару (окремими запитами)
	const filterIds: number[] = [];
	for (const name of change.filters ?? []) filterIds.push(await refs.filterId(name));

	await withConnection(async tx => {
		const productSets = Object.entries(product)
			.filter(([key]) => columnOf(PRODUCT_COLUMN_SQL, key))
			.map(([key, value]) => Prisma.sql`${Prisma.raw(columnOf(PRODUCT_COLUMN_SQL, key)!)} = ${sqlValue(value)}`);
		await tx.$executeRaw`UPDATE ${T.product} SET ${Prisma.join([...productSets, Prisma.sql`date_modified = NOW()`])} WHERE product_id = ${id}`;

		const descriptionSets = Object.entries(product)
			.filter(([key]) => columnOf(DESCRIPTION_COLUMN_SQL, key))
			.map(([key, value]) => Prisma.sql`${Prisma.raw(columnOf(DESCRIPTION_COLUMN_SQL, key)!)} = ${value}`);
		if (descriptionSets.length) {
			await tx.$executeRaw`
				INSERT IGNORE INTO ${T.product_description}
					(product_id, language_id, name, description, tag, meta_title, meta_description, meta_keyword, meta_h1)
				VALUES (${id}, ${LANGUAGE_ID}, '', '', '', '', '', '', '')`;
			await tx.$executeRaw`
				UPDATE ${T.product_description} SET ${Prisma.join(descriptionSets)} WHERE product_id = ${id} AND language_id = ${LANGUAGE_ID}`;
		}

		if (product.keyword) await setKeyword(tx, `product_id=${id}`, product.keyword);
		if (product.imageAlt !== undefined) {
			if (product.imageAlt) {
				await tx.$executeRaw`
					INSERT INTO ${A.product_seo} (product_id, image_alt) VALUES (${id}, ${product.imageAlt})
					ON DUPLICATE KEY UPDATE image_alt = VALUES(image_alt)`;
			} else await tx.$executeRaw`DELETE FROM ${A.product_seo} WHERE product_id = ${id}`;
		}

		if (product.special !== undefined) {
			await tx.$executeRaw`DELETE FROM ${T.product_special} WHERE product_id = ${id}`;
			if (product.special) {
				const [price, start = '', end = ''] = product.special.split(':');
				await tx.$executeRaw`
					INSERT INTO ${T.product_special} (product_id, customer_group_id, priority, price, date_start, date_end)
					VALUES (${id}, ${refs.customerGroupId}, 1, ${Number(price)}, ${start || FAR_PAST}, ${end || FAR_FUTURE})`;
			}
		}

		if (change.categories) {
			const ids = [...new Set(change.categories.map(refs.categoryId))];
			const main = change.mainCategory ? refs.categoryId(change.mainCategory) : ids[0];
			await tx.$executeRaw`DELETE FROM ${T.product_to_category} WHERE product_id = ${id}`;
			if (ids.length) {
				await tx.$executeRaw`
					INSERT INTO ${T.product_to_category} (product_id, category_id, main_category)
					VALUES ${Prisma.join(ids.map(categoryId => Prisma.sql`(${id}, ${categoryId}, ${categoryId === main ? 1 : 0})`))}`;
			}
		}

		if (change.images) {
			await tx.$executeRaw`DELETE FROM ${T.product_image} WHERE product_id = ${id}`;
			if (change.images.length) {
				await tx.$executeRaw`
					INSERT INTO ${T.product_image} (product_id, image, sort_order)
					VALUES ${Prisma.join(change.images.map((image, index) => Prisma.sql`(${id}, ${image}, ${index})`))}`;
			}
		}

		if (change.filters) {
			await tx.$executeRaw`DELETE FROM ${T.product_filter} WHERE product_id = ${id}`;
			const unique = [...new Set(filterIds)];
			if (unique.length) {
				await tx.$executeRaw`
					INSERT IGNORE INTO ${T.product_filter} (product_id, filter_id) VALUES ${Prisma.join(unique.map(filterId => Prisma.sql`(${id}, ${filterId})`))}`;
				if (refs.filterToCategory) {
					await tx.$executeRaw`
						INSERT IGNORE INTO ${T.category_filter} (category_id, filter_id)
						SELECT pc.category_id, pf.filter_id FROM ${T.product_to_category} pc
						JOIN ${T.product_filter} pf ON pf.product_id = pc.product_id
						WHERE pc.product_id = ${id}`;
				}
			}
		}

		// Супутні — в обидва боки, як в адмінці OpenCart
		if (change.related) {
			await tx.$executeRaw`DELETE FROM ${T.product_related} WHERE product_id = ${id}`;
			await tx.$executeRaw`DELETE FROM ${T.product_related} WHERE related_id = ${id}`;
			const related = change.related.filter(relatedId => relatedId !== id);
			if (related.length) {
				await tx.$executeRaw`
					INSERT IGNORE INTO ${T.product_related} (product_id, related_id)
					VALUES ${Prisma.join(related.flatMap(relatedId => [Prisma.sql`(${id}, ${relatedId})`, Prisma.sql`(${relatedId}, ${id})`]))}`;
			}
		}

		for (const [column, value] of change.attributes) {
			const attributeId = column.id ?? refs.attributes.get(column)!;
			await tx.$executeRaw`DELETE FROM ${T.product_attribute} WHERE product_id = ${id} AND attribute_id = ${attributeId}`;
			if (value) {
				await tx.$executeRaw`
					INSERT INTO ${T.product_attribute} (product_id, attribute_id, language_id, text) VALUES (${id}, ${attributeId}, ${LANGUAGE_ID}, ${value})`;
			}
		}
	});
};

/** Поля нового товару, яких немає у формі товару, — дописуються після створення */
const EXTRA_CREATE_KEYS: ScalarKey[] = [
	'ean',
	'upc',
	'mpn',
	'jan',
	'isbn',
	'location',
	'weight',
	'length',
	'width',
	'height',
	'dateAvailable',
	'label',
	'special',
];

/** Супутні між товарами, створеними цим же імпортом: зв’язуємо, коли вже відомі їхні ID */
const linkPendingRelated = async (rows: PlannedRow[]) => {
	const createdBy = new Map<string, number>();
	for (const row of rows) {
		if (!row.createdId) continue;
		const { sku, model, ean, mpn, upc } = row.parsed.scalars;
		for (const value of [sku, model, ean, mpn, upc]) if (value) createdBy.set(String(value).trim().toLowerCase(), row.createdId);
	}
	const links = new Set<string>();
	for (const row of rows) {
		const owner = row.id ?? row.createdId;
		if (!owner || !row.pendingRelated) continue;
		for (const identifier of row.pendingRelated) {
			const id = createdBy.get(identifier);
			if (id && id !== owner) links.add(`${owner}:${id}`).add(`${id}:${owner}`);
		}
	}
	if (!links.size) return;
	const pairs = [...links].map(item => item.split(':').map(Number));
	await prisma.$executeRaw`
		INSERT IGNORE INTO ${T.product_related} (product_id, related_id) VALUES ${Prisma.join(pairs.map(([a, b]) => Prisma.sql`(${a}, ${b})`))}`;
};

const applyCreate = async (parsed: ParsedValues, related: number[] | undefined, refs: Refs) => {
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
		manufacturerId: parsed.manufacturer ? (refs.manufacturers.get(parsed.manufacturer.toLowerCase()) ?? 0) : 0,
		description: s.description ?? '',
		metaTitle: s.metaTitle ?? '',
		metaDescription: s.metaDescription ?? '',
		metaH1: s.metaH1 ?? '',
		indexable: s.indexable ?? true,
		imageAlt: s.imageAlt ?? '',
		keyword: s.keyword ?? '',
		categoryIds,
		mainCategoryId: parsed.mainCategory ? refs.categoryId(parsed.mainCategory) : (categoryIds[0] ?? null),
		attributes: [...parsed.attributes]
			.filter(([, value]) => value)
			.map(([column, value]) => ({ attributeId: column.id ?? refs.attributes.get(column) ?? null, name: column.name, value })),
		image: s.image ?? '',
		images: parsed.images ?? [],
	});
	const extra: Change = { product: {}, attributes: new Map(), labels: [] };
	for (const key of EXTRA_CREATE_KEYS) if (s[key] !== undefined) (extra.product as Record<string, unknown>)[key] = s[key];
	if (parsed.filters?.length) extra.filters = parsed.filters;
	if (related?.length) extra.related = related;
	if (Object.keys(extra.product).length || extra.filters || extra.related) await applyUpdate(result.id, extra, refs);
	return result.id;
};

/** Поля product, які змінюються в рядку; null — рядок потребує окремого запису (опис, категорії, фото…) */
const simpleProductUpdate = (change: Change, refs: Refs): Array<[string, unknown]> | null => {
	if (change.categories || change.images || change.attributes.size || change.filters || change.related) return null;
	const product = { ...change.product } as Partial<ProductState>;
	if (change.manufacturerId !== undefined) product.manufacturerId = change.manufacturerId;
	if (change.manufacturer) product.manufacturerId = refs.manufacturers.get(change.manufacturer.toLowerCase());
	const entries = Object.entries(product);
	if (!entries.length || entries.some(([key, value]) => !columnOf(PRODUCT_COLUMN_SQL, key) || value === undefined)) return null;
	return entries.map(([key, value]) => [columnOf(PRODUCT_COLUMN_SQL, key)!, sqlValue(value)]);
};

const BATCH_SIZE = 500;

/**
 * Оновлення лише полів product (ціни, залишки, статус…) — пачками по 500 одним запитом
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
		UPDATE ${T.product} p JOIN (${Prisma.join(selects, ' UNION ALL ')}) v ON p.product_id = v.id
		SET ${Prisma.join([...sets, Prisma.raw('p.date_modified = NOW()')])}`;
};

/** Куди й під якою назвою зберегти фото за посиланням (налаштування «Фото») */
const imageTarget = (url: string, row: PlannedRow, options: ImportOptions['images'] | undefined) => {
	let folder = row.imageFolder;
	let baseName: string | undefined;
	if (!options) return { folder, baseName };
	try {
		const parsed = new URL(url);
		let pathname = decodeURIComponent(parsed.pathname);
		if (options.removePath) pathname = pathname.split(options.removePath).join('/');
		const parts = pathname.split('/').filter(Boolean);
		const param = options.nameParam ? parsed.searchParams.get(options.nameParam) : null;
		if (param) baseName = param.replace(/\.[a-z0-9]{2,5}$/i, '');
		else if (options.removePath || options.keepPath) baseName = (parts[parts.length - 1] ?? '').replace(/\.[a-z0-9]{2,5}$/i, '') || undefined;
		if (options.keepPath && parts.length > 1) folder = imageFolder(parts.slice(0, -1).join('-'));
	} catch {
		// невірне посилання — завантаження саме повідомить про помилку
	}
	return { folder, baseName };
};

/** Завантажує фото за посиланнями (по 6 одночасно) і підставляє у рядки збережені шляхи */
const downloadRowImages = async (rows: PlannedRow[], progress: ProgressReporter, options: ImportOptions['images'] | undefined) => {
	const queue = new Map<string, PlannedRow>();
	for (const row of rows) for (const url of remoteImagesOf(row)) if (!queue.has(url)) queue.set(url, row);
	if (!queue.size) return;

	const saved = new Map<string, string>();
	const failed = new Map<string, string>();
	let done = 0;
	progress.stage(`Завантаження фото: 0 з ${queue.size}`);
	await runPool([...queue], 6, async ([url, row]) => {
		if (await progress.halt()) return;
		try {
			const { folder, baseName } = imageTarget(url, row, options);
			saved.set(
				url,
				await downloadImage(url, folder, row.name, { baseName, exists: options?.exists, maxWidth: options?.maxWidth, maxHeight: options?.maxHeight })
			);
		} catch (error) {
			failed.set(url, error instanceof AdminError ? error.message : 'не вдалося завантажити');
		}
		progress.stage(`Завантаження фото: ${++done} з ${queue.size}`);
	});
	progress.stage(null);

	for (const row of rows) {
		const problems = remoteImagesOf(row).filter(url => failed.has(url) || !saved.has(url));
		if (problems.length && options?.notFound === 'skip') {
			row.imageFailed = true;
			continue;
		}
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

/** Вимикає / обнуляє / видаляє товари (відсутні у файлі або за функцією) пачками */
const applyRemovals = async (removals: ProductImportPlan['removals'], progress: ProgressReporter) => {
	for (const action of ['disable', 'zero', 'delete'] as const) {
		const ids = removals.filter(item => item.action === action).map(item => item.id);
		for (let index = 0; index < ids.length; index += BATCH_SIZE) {
			if (await progress.halt()) return;
			const chunk = ids.slice(index, index + BATCH_SIZE);
			progress.stage(`${REMOVAL_STAGE[action]}: ${index + chunk.length} з ${ids.length}`);
			if (action === 'disable') await setProductsStatus(chunk, false);
			else if (action === 'zero')
				await prisma.$executeRaw`UPDATE ${T.product} SET quantity = 0, date_modified = NOW() WHERE product_id IN (${Prisma.join(chunk)})`;
			else await deleteProducts(chunk);
			progress.removed(chunk.length);
		}
	}
	progress.stage(null);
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

		let filters: Map<string, number> | null = null;
		let filterGroups: Map<string, number> | null = null;
		const filterId = async (name: string) => {
			filters ??= await loadFilterIds();
			const known = filters.get(name.toLowerCase());
			if (known) return known;
			if (!filterGroups) {
				const rows = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
					SELECT filter_group_id AS id, name FROM ${T.filter_group_description} WHERE language_id = ${LANGUAGE_ID}`;
				filterGroups = new Map(rows.map(row => [decodeText(row.name).trim().toLowerCase(), toNumber(row.id)]));
			}
			const [group, ...rest] = name.split(':');
			const groupId = await ensureFilterGroup(group.trim(), plan.options.createMissing, filterGroups);
			const id = await withConnection(async tx => {
				await tx.$executeRaw`INSERT INTO ${T.filter} (filter_group_id, sort_order) VALUES (${groupId}, 0)`;
				const id = await lastInsertId(tx);
				await tx.$executeRaw`
					INSERT INTO ${T.filter_description} (filter_id, language_id, filter_group_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${groupId}, ${rest.join(':').trim()})`;
				return id;
			});
			filters.set(name.toLowerCase(), id);
			return id;
		};
		const { customerGroupId } = await getShopSettings();
		const refs: Refs = { manufacturers, attributes, categoryId, filterId, customerGroupId, filterToCategory: plan.options.filterToCategory };

		if (plan.options.images?.download !== false) await downloadRowImages(plan.rows, progress, plan.options.images);
		if (await progress.halt()) return;
		const rows = plan.rows.filter(row => {
			if (!row.imageFailed) return true;
			progress.step(row.line, 'failed', 'Пропущено: фото не завантажилось');
			return false;
		});

		// Прості оновлення (лише поля product) — пачками, згрупованими за набором полів
		const groups = new Map<string, { columns: string[]; rows: Array<{ row: PlannedRow; values: unknown[] }> }>();
		const single: PlannedRow[] = [];
		for (const row of rows) {
			const simple = row.action === 'update' && row.change ? simpleProductUpdate(row.change, refs) : null;
			if (!simple) {
				// Головне фото не завантажилось і більше нічого не змінюється
				const change = row.change;
				const nothing =
					row.action === 'update' &&
					change &&
					!Object.keys(change.product).length &&
					!change.categories &&
					!change.images &&
					!change.filters &&
					!change.related &&
					!change.attributes.size &&
					change.manufacturerId === undefined &&
					!change.manufacturer;
				if (!nothing) single.push(row);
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
				if (await progress.halt()) return;
				const chunk = group.rows.slice(index, index + BATCH_SIZE);
				try {
					await applySimpleBatch(
						group.columns,
						chunk.map(item => ({ id: item.row.id!, values: item.values }))
					);
					chunk.forEach(item => progress.step(item.row.line, 'updated', undefined, item.row.id!));
				} catch (error) {
					// Пачка не записалась — пишемо її товари по одному, щоб знайти проблемний рядок
					console.error('Import batch failed, retrying row by row:', error);
					single.push(...chunk.map(item => item.row));
				}
			}
		}

		// Решта: оновлення по 4 одночасно (окрім зміни SEO-адреси й фільтрів), створення — по черзі
		const writeRow = async (row: PlannedRow) => {
			if (await progress.halt()) return;
			try {
				if (row.action === 'create') {
					const id = await applyCreate(row.parsed, row.change?.related, refs);
					row.createdId = id;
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
		const parallel = single.filter(row => row.action === 'update' && !row.change?.product.keyword && !row.change?.filters);
		await runPool(parallel, 4, writeRow);
		for (const row of single.filter(row => !parallel.includes(row))) await writeRow(row);
		await linkPendingRelated(rows);

		if (plan.removals.length && !progress.cancelled()) await applyRemovals(plan.removals, progress);
	} finally {
		invalidateCatalog();
	}
};
