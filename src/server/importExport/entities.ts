/**
 * Імпорт і експорт «простих» даних: бренди, характеристики, фільтри, відгуки, клієнти, замовлення,
 * статуси замовлень і сторінки. Кожен тип описує колонки, ключі пошуку, читання з бази й запис;
 * перевірка (що створиться, що зміниться) і запис — спільні.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeText } from '../html';
import { invalidateCatalog } from '../catalog';
import { ensureSiteTables } from '../schema';
import { getShopSettings } from '../settings';
import { listPagesForAdmin, savePage } from '../pages';
import { getOrderStatusOptions, setOrderStatus } from '../admin/orderStatuses';
import {
	DEFAULT_ATTRIBUTE_GROUP_ID,
	imagePath,
	int,
	KEYWORD_PATTERN,
	LANGUAGE_ID,
	lastInsertId,
	money,
	setKeyword,
	slugify,
	str,
	STORE_ID,
	toNumber,
	uniqueKeyword,
	withConnection,
} from '../admin/common';
import { parseBool, type Table } from './format';
import { storeReport } from './report';
import type { ProgressReporter } from './products';
import type { ExportFilters, ImportEntity, ImportIssue, ImportOptions, ImportPreview, ReportRow } from '@/types/importExport';
import { PAYMENT_STATUS_NAMES } from '@/shared/paymentLabels';
import type { PaymentStatus } from '@/types/payments';
import { T, A } from '@/server/tables';

export interface EntityColumn {
	key: string;
	label: string;
	help?: string;
	exportOnly?: boolean;
	numeric?: boolean;
	required?: boolean; // обов’язкове для нового запису
	item?: boolean; // замовлення: поле рядка товару (кілька рядків файлу — одне замовлення)
}

interface ExistingRecord {
	id: number;
	values: Record<string, string>;
}

interface Context {
	options: ImportOptions;
	cache: Map<string, unknown>;
}

export interface EntityDef {
	title: string;
	columns: EntityColumn[];
	matchKeys: Array<{ value: string; label: string; key: (values: Record<string, string>) => string }>;
	load: () => Promise<ExistingRecord[]>;
	/** Перевірка й приведення значень до вигляду, як у load (щоб порівнювати); кидає AdminError */
	normalize: (values: Record<string, string>, ctx: Context) => Promise<Record<string, string>>;
	create?: (values: Record<string, string>, ctx: Context) => Promise<number>;
	update?: (id: number, changed: Record<string, string>, all: Record<string, string>, ctx: Context) => Promise<void>;
	/** Що змінилось; типово — поля з різними значеннями */
	changes?: (next: Record<string, string>, current: Record<string, string>) => string[];
	filter?: (record: ExistingRecord, filters: ExportFilters) => boolean;
	merge?: boolean; // рядки з однаковим ключем — один запис (позиції замовлення)
	noCreateMessage?: string;
	after?: () => void; // скинути кеші після запису
}

// ---------- допоміжне ----------

const bool01 = (value: string, label: string) => (value === '' ? '' : parseBool(value, label) ? '1' : '0');
const intText = (value: string, label: string, min = -1_000_000, max = 1_000_000) =>
	value === '' ? '' : String(int(value.replace(/[\s ]/g, ''), label, { min, max }));
const lower = (text: string) => text.trim().toLowerCase();
const phoneDigits = (text: string) => text.replace(/\D/g, '').replace(/^380/, '0').replace(/^80/, '0');

const pad = (value: number) => String(value).padStart(2, '0');
/** Дата з бази (місцевий час, прочитаний Prisma як UTC) → «2026-12-17 10:30:00» без зсуву */
const dbDate = (value: Date | string | null) => {
	if (!value) return '';
	if (typeof value === 'string') return value.startsWith('0000') ? '' : value.slice(0, 19);
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';
	return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
};
/** «17.12.2026», «2026-12-17 10:30», Excel-число → «2026-12-17 10:30:00» */
export const parseDateText = (value: string, label: string): string => {
	const text = value.trim();
	if (!text) return '';
	if (/^\d{5}(\.\d+)?$/.test(text)) return dbDate(new Date(Math.round((Number(text) - 25569) * 86400 * 1000)));
	const parts = text
		.split(/[^\d]+/)
		.filter(Boolean)
		.map(Number);
	if (parts.length < 3) throw new AdminError(`«${label}»: невідома дата «${text}» (очікується 2026-12-17 або 17.12.2026)`);
	const [year, month, day] = parts[0] > 999 ? parts : [parts[2] < 100 ? parts[2] + 2000 : parts[2], parts[1], parts[0]];
	const [hours = 0, minutes = 0, seconds = 0] = parts.slice(3);
	const date = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));
	if (Number.isNaN(date.getTime()) || month > 12 || day > 31) throw new AdminError(`«${label}»: невідома дата «${text}»`);
	return dbDate(date);
};
const inDates = (date: string, filters: ExportFilters) =>
	(!filters.dateFrom || date.slice(0, 10) >= filters.dateFrom) && (!filters.dateTo || date.slice(0, 10) <= filters.dateTo);

const nowText = () => dbDate(new Date(Date.now() - new Date().getTimezoneOffset() * 60_000));

/** Пише набір колонок одного рядка таблиці; назви колонок — лише з білого списку */
const setSql = (
	map: Record<string, string>,
	changed: Record<string, string>,
	convert: (key: string, value: string) => unknown = (_, value) => value
) =>
	Object.entries(changed)
		.filter(([key]) => Object.hasOwn(map, key) && /^[a-z_]+$/.test(map[key]))
		.map(([key, value]) => Prisma.sql`${Prisma.raw(map[key])} = ${convert(key, value)}`);

const cachedValue = async <T>(ctx: Context, key: string, load: () => Promise<T>): Promise<T> => {
	if (!ctx.cache.has(key)) ctx.cache.set(key, await load());
	return ctx.cache.get(key) as T;
};

// ---------- бренди ----------

const MANUFACTURER_SQL = { name: 'name', image: 'image', sortOrder: 'sort_order', indexable: 'noindex' };
const MANUFACTURER_DESCRIPTION_SQL = { description: 'description', metaTitle: 'meta_title', metaDescription: 'meta_description', metaH1: 'meta_h1' };

const manufacturers: EntityDef = {
	title: 'Бренди',
	columns: [
		{ key: 'id', label: 'ID', numeric: true },
		{ key: 'name', label: 'Назва', required: true },
		{ key: 'image', label: 'Логотип', help: 'Шлях до фото на сайті або посилання' },
		{ key: 'sortOrder', label: 'Порядок', numeric: true },
		{ key: 'indexable', label: 'Індексувати', numeric: true, help: '1 — так, 0 — ні' },
		{ key: 'description', label: 'Опис' },
		{ key: 'metaTitle', label: 'Meta title' },
		{ key: 'metaDescription', label: 'Meta description' },
		{ key: 'metaH1', label: 'H1' },
		{ key: 'keyword', label: 'SEO-адреса' },
		{ key: 'products', label: 'Товарів', exportOnly: true, numeric: true },
	],
	matchKeys: [
		{ value: 'id', label: 'ID', key: values => values.id ?? '' },
		{ value: 'name', label: 'Назва', key: values => lower(values.name ?? '') },
	],
	load: async () => {
		const [rows, keywords] = await Promise.all([
			prisma.$queryRaw<
				Array<{
					id: number;
					name: string;
					image: string | null;
					sortOrder: number;
					noindex: number;
					description: string | null;
					metaTitle: string | null;
					metaDescription: string | null;
					metaH1: string | null;
					products: bigint;
				}>
			>`
				SELECT m.manufacturer_id AS id, m.name, m.image, m.sort_order AS sortOrder, m.noindex, md.description, md.meta_title AS metaTitle,
					md.meta_description AS metaDescription, md.meta_h1 AS metaH1,
					(SELECT COUNT(*) FROM ${T.product} p WHERE p.manufacturer_id = m.manufacturer_id) AS products
				FROM ${T.manufacturer} m
				LEFT JOIN ${T.manufacturer_description} md ON md.manufacturer_id = m.manufacturer_id AND md.language_id = ${LANGUAGE_ID}
				ORDER BY m.sort_order, m.name`,
			prisma.$queryRaw<Array<{ query: string; keyword: string }>>`
				SELECT query, keyword FROM ${T.seo_url} WHERE store_id = ${STORE_ID} AND language_id = ${LANGUAGE_ID} AND query LIKE 'manufacturer_id=%'`,
		]);
		const keywordOf = new Map(keywords.map(row => [Number(row.query.slice('manufacturer_id='.length)), row.keyword]));
		return rows.map(row => ({
			id: toNumber(row.id),
			values: {
				id: String(row.id),
				name: decodeText(row.name),
				image: row.image ?? '',
				sortOrder: String(toNumber(row.sortOrder)),
				indexable: toNumber(row.noindex) ? '1' : '0',
				description: decodeText(row.description ?? ''),
				metaTitle: decodeText(row.metaTitle ?? ''),
				metaDescription: decodeText(row.metaDescription ?? ''),
				metaH1: decodeText(row.metaH1 ?? ''),
				keyword: keywordOf.get(toNumber(row.id)) ?? '',
				products: String(toNumber(row.products)),
			},
		}));
	},
	normalize: async values => {
		const out: Record<string, string> = {};
		if (values.id !== undefined) out.id = values.id;
		if (values.name !== undefined) out.name = str(values.name, 64, 'Назва');
		if (values.image !== undefined) out.image = values.image ? imagePath(values.image, 'Логотип') : '';
		if (values.sortOrder !== undefined) out.sortOrder = intText(values.sortOrder, 'Порядок');
		if (values.indexable !== undefined) out.indexable = bool01(values.indexable, 'Індексувати');
		if (values.description !== undefined) out.description = str(values.description, 60000, 'Опис');
		if (values.metaTitle !== undefined) out.metaTitle = str(values.metaTitle, 255, 'Meta title');
		if (values.metaDescription !== undefined) out.metaDescription = str(values.metaDescription, 255, 'Meta description');
		if (values.metaH1 !== undefined) out.metaH1 = str(values.metaH1, 255, 'H1');
		if (values.keyword !== undefined) {
			out.keyword = str(values.keyword, 200, 'SEO-адреса').toLowerCase();
			if (out.keyword && !KEYWORD_PATTERN.test(out.keyword)) throw new AdminError('SEO-адреса: латинські літери, цифри й дефіси');
		}
		return out;
	},
	create: async values => {
		const id = await withConnection(async tx => {
			await tx.$executeRaw`
				INSERT INTO ${T.manufacturer} (name, image, sort_order, noindex)
				VALUES (${values.name}, ${values.image ?? ''}, ${Number(values.sortOrder || 0)}, ${values.indexable === '0' ? 0 : 1})`;
			const id = await lastInsertId(tx);
			await tx.$executeRaw`INSERT IGNORE INTO ${T.manufacturer_to_store} (manufacturer_id, store_id) VALUES (${id}, ${STORE_ID})`;
			await tx.$executeRaw`
				INSERT IGNORE INTO ${T.manufacturer_description}
					(manufacturer_id, language_id, description, description3, meta_description, meta_keyword, meta_title, meta_h1)
				VALUES (${id}, ${LANGUAGE_ID}, ${values.description ?? ''}, '', ${values.metaDescription ?? ''}, '', ${values.metaTitle ?? ''}, ${values.metaH1 ?? ''})`;
			return id;
		});
		await setKeyword(prisma, `manufacturer_id=${id}`, values.keyword || (await uniqueKeyword(slugify(values.name) || `brand-${id}`)));
		return id;
	},
	update: async (id, changed) => {
		const sets = setSql(MANUFACTURER_SQL, changed, (key, value) => (key === 'sortOrder' || key === 'indexable' ? Number(value || 0) : value));
		if (sets.length) await prisma.$executeRaw`UPDATE ${T.manufacturer} SET ${Prisma.join(sets)} WHERE manufacturer_id = ${id}`;
		const descriptionSets = setSql(MANUFACTURER_DESCRIPTION_SQL, changed);
		if (descriptionSets.length) {
			// У цій таблиці OpenCart немає унікального ключа — INSERT IGNORE дублював би рядок
			await prisma.$executeRaw`
				INSERT INTO ${T.manufacturer_description}
					(manufacturer_id, language_id, description, description3, meta_description, meta_keyword, meta_title, meta_h1)
				SELECT ${id}, ${LANGUAGE_ID}, '', '', '', '', '', '' FROM DUAL
				WHERE NOT EXISTS (SELECT 1 FROM ${T.manufacturer_description} WHERE manufacturer_id = ${id} AND language_id = ${LANGUAGE_ID})`;
			await prisma.$executeRaw`
				UPDATE ${T.manufacturer_description} SET ${Prisma.join(descriptionSets)} WHERE manufacturer_id = ${id} AND language_id = ${LANGUAGE_ID}`;
		}
		if (changed.keyword) await setKeyword(prisma, `manufacturer_id=${id}`, changed.keyword);
	},
	changes: (next, current) =>
		Object.keys(next).filter(key => key !== 'id' && !(key === 'keyword' && next.keyword === '') && next[key] !== (current[key] ?? '')),
	after: invalidateCatalog,
};

// ---------- характеристики ----------

const attributeGroups = async (ctx: Context) =>
	cachedValue(ctx, 'attributeGroups', async () => {
		const rows = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT attribute_group_id AS id, name FROM ${T.attribute_group_description} WHERE language_id = ${LANGUAGE_ID}`;
		return new Map(rows.map(row => [lower(decodeText(row.name)), toNumber(row.id)]));
	});

const ensureAttributeGroup = async (name: string, ctx: Context) => {
	if (!name) return DEFAULT_ATTRIBUTE_GROUP_ID;
	const groups = await attributeGroups(ctx);
	const known = groups.get(lower(name));
	if (known) return known;
	if (!ctx.options.createMissing) throw new AdminError(`Немає групи характеристик «${name}» (створення вимкнено)`);
	const id = await withConnection(async tx => {
		await tx.$executeRaw`INSERT INTO ${T.attribute_group} (sort_order) VALUES (0)`;
		const id = await lastInsertId(tx);
		await tx.$executeRaw`INSERT INTO ${T.attribute_group_description} (attribute_group_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})`;
		return id;
	});
	groups.set(lower(name), id);
	return id;
};

const attributes: EntityDef = {
	title: 'Характеристики',
	columns: [
		{ key: 'id', label: 'ID', numeric: true },
		{ key: 'name', label: 'Назва', required: true },
		{ key: 'group', label: 'Група', help: 'Назва групи; немає — створиться (якщо дозволено)' },
		{ key: 'sortOrder', label: 'Порядок', numeric: true },
		{ key: 'products', label: 'Товарів', exportOnly: true, numeric: true },
	],
	matchKeys: [
		{ value: 'id', label: 'ID', key: values => values.id ?? '' },
		{ value: 'name', label: 'Назва', key: values => lower(values.name ?? '') },
		{ value: 'groupName', label: 'Група + назва', key: values => (values.name ? `${lower(values.group ?? '')}|${lower(values.name)}` : '') },
	],
	load: async () => {
		const rows = await prisma.$queryRaw<Array<{ id: number; name: string | null; groupName: string | null; sortOrder: number; products: bigint }>>`
			SELECT a.attribute_id AS id, ad.name, agd.name AS groupName, a.sort_order AS sortOrder, COALESCE(pc.products, 0) AS products
			FROM ${T.attribute} a
			LEFT JOIN (
				SELECT attribute_id, COUNT(*) AS products FROM ${T.product_attribute} WHERE language_id = ${LANGUAGE_ID} GROUP BY attribute_id
			) pc ON pc.attribute_id = a.attribute_id
			LEFT JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.attribute_group_description} agd ON agd.attribute_group_id = a.attribute_group_id AND agd.language_id = ${LANGUAGE_ID}
			ORDER BY agd.name, a.sort_order, ad.name`;
		return rows.map(row => ({
			id: toNumber(row.id),
			values: {
				id: String(row.id),
				name: decodeText(row.name ?? ''),
				group: decodeText(row.groupName ?? ''),
				sortOrder: String(toNumber(row.sortOrder)),
				products: String(toNumber(row.products)),
			},
		}));
	},
	normalize: async values => {
		const out: Record<string, string> = {};
		if (values.id !== undefined) out.id = values.id;
		if (values.name !== undefined) out.name = str(values.name, 64, 'Назва');
		if (values.group !== undefined) out.group = str(values.group, 64, 'Група');
		if (values.sortOrder !== undefined) out.sortOrder = intText(values.sortOrder, 'Порядок');
		return out;
	},
	create: async (values, ctx) => {
		const groupId = await ensureAttributeGroup(values.group ?? '', ctx);
		return withConnection(async tx => {
			await tx.$executeRaw`INSERT INTO ${T.attribute} (attribute_group_id, sort_order) VALUES (${groupId}, ${Number(values.sortOrder || 0)})`;
			const id = await lastInsertId(tx);
			await tx.$executeRaw`INSERT INTO ${T.attribute_description} (attribute_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${values.name})`;
			return id;
		});
	},
	update: async (id, changed, _all, ctx) => {
		if (changed.name !== undefined) {
			await prisma.$executeRaw`
				INSERT INTO ${T.attribute_description} (attribute_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${changed.name})
				ON DUPLICATE KEY UPDATE name = VALUES(name)`;
		}
		if (changed.group !== undefined) {
			const groupId = await ensureAttributeGroup(changed.group, ctx);
			await prisma.$executeRaw`UPDATE ${T.attribute} SET attribute_group_id = ${groupId} WHERE attribute_id = ${id}`;
		}
		if (changed.sortOrder !== undefined)
			await prisma.$executeRaw`UPDATE ${T.attribute} SET sort_order = ${Number(changed.sortOrder || 0)} WHERE attribute_id = ${id}`;
	},
	after: invalidateCatalog,
};

// ---------- фільтри ----------

const filterGroups = async (ctx: Context) =>
	cachedValue(ctx, 'filterGroups', async () => {
		const rows = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT filter_group_id AS id, name FROM ${T.filter_group_description} WHERE language_id = ${LANGUAGE_ID}`;
		return new Map(rows.map(row => [lower(decodeText(row.name)), toNumber(row.id)]));
	});

export const ensureFilterGroup = async (name: string, createMissing: boolean, cache: Map<string, number>) => {
	const known = cache.get(lower(name));
	if (known) return known;
	if (!createMissing) throw new AdminError(`Немає групи фільтрів «${name}» (створення вимкнено)`);
	const id = await withConnection(async tx => {
		await tx.$executeRaw`INSERT INTO ${T.filter_group} (sort_order) VALUES (0)`;
		const id = await lastInsertId(tx);
		await tx.$executeRaw`INSERT INTO ${T.filter_group_description} (filter_group_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})`;
		return id;
	});
	cache.set(lower(name), id);
	return id;
};

const filters: EntityDef = {
	title: 'Фільтри',
	columns: [
		{ key: 'id', label: 'ID', numeric: true },
		{ key: 'group', label: 'Група', required: true },
		{ key: 'name', label: 'Назва', required: true },
		{ key: 'sortOrder', label: 'Порядок', numeric: true },
		{ key: 'products', label: 'Товарів', exportOnly: true, numeric: true },
	],
	matchKeys: [
		{ value: 'groupName', label: 'Група + назва', key: values => (values.name ? `${lower(values.group ?? '')}|${lower(values.name)}` : '') },
		{ value: 'id', label: 'ID', key: values => values.id ?? '' },
	],
	load: async () => {
		const rows = await prisma.$queryRaw<Array<{ id: number; name: string | null; groupName: string | null; sortOrder: number; products: bigint }>>`
			SELECT f.filter_id AS id, fd.name, fgd.name AS groupName, f.sort_order AS sortOrder, COALESCE(pc.products, 0) AS products
			FROM ${T.filter} f
			LEFT JOIN (SELECT filter_id, COUNT(*) AS products FROM ${T.product_filter} GROUP BY filter_id) pc ON pc.filter_id = f.filter_id
			LEFT JOIN ${T.filter_description} fd ON fd.filter_id = f.filter_id AND fd.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.filter_group_description} fgd ON fgd.filter_group_id = f.filter_group_id AND fgd.language_id = ${LANGUAGE_ID}
			ORDER BY fgd.name, f.sort_order, fd.name`;
		return rows.map(row => ({
			id: toNumber(row.id),
			values: {
				id: String(row.id),
				group: decodeText(row.groupName ?? ''),
				name: decodeText(row.name ?? ''),
				sortOrder: String(toNumber(row.sortOrder)),
				products: String(toNumber(row.products)),
			},
		}));
	},
	normalize: async values => {
		const out: Record<string, string> = {};
		if (values.id !== undefined) out.id = values.id;
		if (values.group !== undefined) out.group = str(values.group, 64, 'Група');
		if (values.name !== undefined) out.name = str(values.name, 64, 'Назва');
		if (values.sortOrder !== undefined) out.sortOrder = intText(values.sortOrder, 'Порядок');
		return out;
	},
	create: async (values, ctx) => {
		const groupId = await ensureFilterGroup(values.group, ctx.options.createMissing, await filterGroups(ctx));
		return withConnection(async tx => {
			await tx.$executeRaw`INSERT INTO ${T.filter} (filter_group_id, sort_order) VALUES (${groupId}, ${Number(values.sortOrder || 0)})`;
			const id = await lastInsertId(tx);
			await tx.$executeRaw`
				INSERT INTO ${T.filter_description} (filter_id, language_id, filter_group_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${groupId}, ${values.name})`;
			return id;
		});
	},
	update: async (id, changed, _all, ctx) => {
		if (changed.group !== undefined) {
			const groupId = await ensureFilterGroup(changed.group, ctx.options.createMissing, await filterGroups(ctx));
			await prisma.$executeRaw`UPDATE ${T.filter} SET filter_group_id = ${groupId} WHERE filter_id = ${id}`;
			await prisma.$executeRaw`UPDATE ${T.filter_description} SET filter_group_id = ${groupId} WHERE filter_id = ${id}`;
		}
		if (changed.name !== undefined)
			await prisma.$executeRaw`UPDATE ${T.filter_description} SET name = ${changed.name} WHERE filter_id = ${id} AND language_id = ${LANGUAGE_ID}`;
		if (changed.sortOrder !== undefined)
			await prisma.$executeRaw`UPDATE ${T.filter} SET sort_order = ${Number(changed.sortOrder || 0)} WHERE filter_id = ${id}`;
	},
	after: invalidateCatalog,
};

// ---------- відгуки ----------

/** Товар за ID або артикулом / моделлю */
const productLookup = async (ctx: Context) =>
	cachedValue(ctx, 'products', async () => {
		const rows = await prisma.$queryRaw<Array<{ id: number; sku: string; model: string }>>`SELECT product_id AS id, sku, model FROM ${T.product}`;
		const ids = new Set(rows.map(row => toNumber(row.id)));
		const bySku = new Map<string, number[]>();
		for (const row of rows) {
			for (const key of new Set([lower(row.sku ?? ''), lower(decodeText(row.model ?? ''))]))
				if (key) bySku.set(key, [...(bySku.get(key) ?? []), toNumber(row.id)]);
		}
		return { ids, bySku };
	});

const resolveProduct = async (value: string, ctx: Context): Promise<number> => {
	const { ids, bySku } = await productLookup(ctx);
	const text = value.trim();
	if (/^\d+$/.test(text) && ids.has(Number(text)) && !bySku.has(text)) return Number(text);
	const found = bySku.get(lower(text)) ?? [];
	if (found.length === 1) return found[0];
	if (/^\d+$/.test(text) && ids.has(Number(text))) return Number(text);
	if (found.length > 1) throw new AdminError(`Кілька товарів з артикулом «${text}» — вкажіть ID товару`);
	throw new AdminError(`Товар «${text}» не знайдено`);
};

const REVIEW_SQL = { product: 'product_id', author: 'author', text: 'text', rating: 'rating', status: 'status', dateAdded: 'date_added' };

const reviews: EntityDef = {
	title: 'Відгуки',
	columns: [
		{ key: 'id', label: 'ID', numeric: true },
		{ key: 'product', label: 'Товар', required: true, help: 'ID товару, артикул або модель' },
		{ key: 'productName', label: 'Назва товару', exportOnly: true },
		{ key: 'author', label: 'Автор', required: true },
		{ key: 'text', label: 'Текст', required: true },
		{ key: 'rating', label: 'Оцінка', numeric: true, help: '1–5' },
		{ key: 'status', label: 'Увімкнено', numeric: true },
		{ key: 'dateAdded', label: 'Дата', help: '2026-12-17 або 17.12.2026' },
	],
	matchKeys: [{ value: 'id', label: 'ID', key: values => values.id ?? '' }],
	load: async () => {
		const rows = await prisma.$queryRaw<
			Array<{
				id: number;
				productId: number;
				name: string | null;
				author: string;
				text: string;
				rating: number;
				status: number;
				dateAdded: string | null;
			}>
		>`
			SELECT r.review_id AS id, r.product_id AS productId, pd.name, r.author, r.text, r.rating, r.status, CAST(r.date_added AS CHAR) AS dateAdded
			FROM ${T.review} r
			LEFT JOIN ${T.product_description} pd ON pd.product_id = r.product_id AND pd.language_id = ${LANGUAGE_ID}
			ORDER BY r.review_id`;
		return rows.map(row => ({
			id: toNumber(row.id),
			values: {
				id: String(row.id),
				product: String(row.productId),
				productName: decodeText(row.name ?? ''),
				author: decodeText(row.author),
				text: decodeText(row.text),
				rating: String(toNumber(row.rating)),
				status: toNumber(row.status) ? '1' : '0',
				dateAdded: dbDate(row.dateAdded),
			},
		}));
	},
	normalize: async (values, ctx) => {
		const out: Record<string, string> = {};
		if (values.id !== undefined) out.id = values.id;
		if (values.product !== undefined && values.product !== '') out.product = String(await resolveProduct(values.product, ctx));
		if (values.author !== undefined) out.author = str(values.author, 64, 'Автор');
		if (values.text !== undefined) out.text = str(values.text, 10000, 'Текст');
		if (values.rating !== undefined) out.rating = intText(values.rating, 'Оцінка', 1, 5);
		if (values.status !== undefined) out.status = bool01(values.status, 'Увімкнено');
		if (values.dateAdded !== undefined) out.dateAdded = parseDateText(values.dateAdded, 'Дата');
		return out;
	},
	create: async values =>
		withConnection(async tx => {
			const date = values.dateAdded || nowText();
			await tx.$executeRaw`
				INSERT INTO ${T.review} (product_id, customer_id, author, text, rating, status, date_added, date_modified)
				VALUES (${Number(values.product)}, 0, ${values.author}, ${values.text}, ${Number(values.rating || 5)}, ${values.status === '0' ? 0 : 1}, ${date}, ${date})`;
			return lastInsertId(tx);
		}),
	update: async (id, changed) => {
		const sets = setSql(REVIEW_SQL, changed, (key, value) => (['product', 'rating', 'status'].includes(key) ? Number(value || 0) : value || null));
		if (sets.length)
			await prisma.$executeRaw`UPDATE ${T.review} SET ${Prisma.join([...sets, Prisma.sql`date_modified = NOW()`])} WHERE review_id = ${id}`;
	},
	filter: (record, filters) =>
		inDates(record.values.dateAdded, filters) && (!filters.status || record.values.status === (filters.status === 'on' ? '1' : '0')),
	after: invalidateCatalog,
};

// ---------- клієнти ----------

const CUSTOMER_SQL = {
	firstname: 'firstname',
	lastname: 'lastname',
	email: 'email',
	telephone: 'telephone',
	status: 'status',
	newsletter: 'newsletter',
	dateAdded: 'date_added',
};

const customers: EntityDef = {
	title: 'Клієнти',
	columns: [
		{ key: 'id', label: 'ID', numeric: true },
		{ key: 'firstname', label: 'Ім’я', required: true },
		{ key: 'lastname', label: 'Прізвище' },
		{ key: 'email', label: 'Email' },
		{ key: 'telephone', label: 'Телефон' },
		{ key: 'status', label: 'Увімкнено', numeric: true },
		{ key: 'newsletter', label: 'Розсилка', numeric: true },
		{ key: 'dateAdded', label: 'Дата реєстрації' },
		{ key: 'orders', label: 'Замовлень', exportOnly: true, numeric: true },
	],
	matchKeys: [
		{ value: 'email', label: 'Email', key: values => lower(values.email ?? '') },
		{ value: 'telephone', label: 'Телефон', key: values => phoneDigits(values.telephone ?? '') },
		{ value: 'id', label: 'ID', key: values => values.id ?? '' },
	],
	load: async () => {
		const rows = await prisma.$queryRaw<
			Array<{
				id: number;
				firstname: string;
				lastname: string;
				email: string;
				telephone: string;
				status: number;
				newsletter: number;
				dateAdded: string | null;
				orders: bigint;
			}>
		>`
			SELECT c.customer_id AS id, c.firstname, c.lastname, c.email, c.telephone, c.status, c.newsletter, CAST(c.date_added AS CHAR) AS dateAdded,
				(SELECT COUNT(*) FROM ${T.order} o WHERE o.customer_id = c.customer_id) AS orders
			FROM ${T.customer} c ORDER BY c.customer_id`;
		return rows.map(row => ({
			id: toNumber(row.id),
			values: {
				id: String(row.id),
				firstname: decodeText(row.firstname),
				lastname: decodeText(row.lastname),
				email: row.email,
				telephone: row.telephone,
				status: toNumber(row.status) ? '1' : '0',
				newsletter: toNumber(row.newsletter) ? '1' : '0',
				dateAdded: dbDate(row.dateAdded),
				orders: String(toNumber(row.orders)),
			},
		}));
	},
	normalize: async values => {
		const out: Record<string, string> = {};
		if (values.id !== undefined) out.id = values.id;
		if (values.firstname !== undefined) out.firstname = str(values.firstname, 32, 'Ім’я');
		if (values.lastname !== undefined) out.lastname = str(values.lastname, 32, 'Прізвище');
		if (values.email !== undefined) {
			out.email = str(values.email, 96, 'Email').toLowerCase();
			if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new AdminError(`Email «${out.email}» невірний`);
		}
		if (values.telephone !== undefined) out.telephone = str(values.telephone, 32, 'Телефон');
		if (values.status !== undefined) out.status = bool01(values.status, 'Увімкнено');
		if (values.newsletter !== undefined) out.newsletter = bool01(values.newsletter, 'Розсилка');
		if (values.dateAdded !== undefined) out.dateAdded = parseDateText(values.dateAdded, 'Дата реєстрації');
		return out;
	},
	// Без пароля: клієнт задасть його сам через «Забули пароль» (якщо вхід для покупців буде увімкнено)
	create: async values => {
		const settings = await getShopSettings();
		return withConnection(async tx => {
			await tx.$executeRaw`
				INSERT INTO ${T.customer} SET customer_group_id = ${settings.customerGroupId}, store_id = ${STORE_ID}, language_id = ${LANGUAGE_ID},
					firstname = ${values.firstname ?? ''}, lastname = ${values.lastname ?? ''}, email = ${values.email ?? ''},
					telephone = ${values.telephone ?? ''}, fax = '', password = '', salt = '', cart = '', wishlist = '',
					newsletter = ${values.newsletter === '1' ? 1 : 0}, address_id = 0, custom_field = '', ip = '', status = ${values.status === '0' ? 0 : 1},
					safe = 0, token = '', code = '', date_added = ${values.dateAdded || nowText()}`;
			return lastInsertId(tx);
		});
	},
	update: async (id, changed) => {
		const sets = setSql(CUSTOMER_SQL, changed, (key, value) =>
			key === 'status' || key === 'newsletter' ? Number(value || 0) : key === 'dateAdded' ? value || null : value
		);
		if (sets.length) await prisma.$executeRaw`UPDATE ${T.customer} SET ${Prisma.join(sets)} WHERE customer_id = ${id}`;
	},
	filter: (record, filters) =>
		inDates(record.values.dateAdded, filters) && (!filters.status || record.values.status === (filters.status === 'on' ? '1' : '0')),
};

// ---------- статуси замовлень ----------

const statusIdOf = async (value: string, ctx: Context) => {
	const options = await cachedValue(ctx, 'orderStatuses', async () => {
		const rows = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT order_status_id AS id, name FROM ${T.order_status} WHERE language_id = ${LANGUAGE_ID}`;
		return rows.map(row => ({ id: toNumber(row.id), name: decodeText(row.name) }));
	});
	const text = value.trim();
	const found = options.find(option => String(option.id) === text) ?? options.find(option => lower(option.name) === lower(text));
	if (!found) throw new AdminError(`Невідомий статус «${text}» (є: ${options.map(option => option.name).join(', ')})`);
	return found;
};

const orderStatus: EntityDef = {
	title: 'Статуси замовлень',
	columns: [
		{ key: 'id', label: 'Номер замовлення', required: true, numeric: true },
		{ key: 'status', label: 'Статус', help: 'Назва статусу або його ID' },
		{ key: 'comment', label: 'Коментар', help: 'Додається в історію замовлення' },
		{ key: 'waybill', label: 'ЕН', help: 'Номер накладної — додається в коментар історії' },
	],
	matchKeys: [{ value: 'id', label: 'Номер замовлення', key: values => (values.id ?? '').replace(/\D/g, '') }],
	load: async () => {
		await ensureSiteTables();
		const rows = await prisma.$queryRaw<Array<{ id: number; status: string | null; waybill: string | null }>>`
			SELECT o.order_id AS id, os.name AS status, s.number AS waybill
			FROM ${T.order} o
			LEFT JOIN ${T.order_status} os ON os.order_status_id = o.order_status_id AND os.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${A.order_shipment} s ON s.order_id = o.order_id
			WHERE o.order_status_id > 0`;
		return rows.map(row => ({
			id: toNumber(row.id),
			values: { id: String(row.id), status: decodeText(row.status ?? ''), comment: '', waybill: row.waybill ?? '' },
		}));
	},
	normalize: async (values, ctx) => {
		const out: Record<string, string> = {};
		if (values.id !== undefined) out.id = values.id.replace(/\D/g, '');
		if (values.status !== undefined && values.status !== '') out.status = (await statusIdOf(values.status, ctx)).name;
		if (values.comment !== undefined) out.comment = str(values.comment, 2000, 'Коментар');
		if (values.waybill !== undefined) out.waybill = str(values.waybill, 40, 'ЕН').replace(/\s/g, '');
		return out;
	},
	changes: (next, current) =>
		Object.keys(next).filter(key => key !== 'id' && next[key] !== '' && (key === 'comment' || lower(next[key]) !== lower(current[key] ?? ''))),
	update: async (id, changed, all, ctx) => {
		const status = await statusIdOf(changed.status ?? all.status ?? '', ctx).catch(() => null);
		const comment = [changed.comment ?? '', changed.waybill ? `ЕН: ${changed.waybill}` : ''].filter(Boolean).join('\n');
		const [current] = await prisma.$queryRaw<Array<{ statusId: number }>>`SELECT order_status_id AS statusId FROM ${T.order} WHERE order_id = ${id}`;
		await setOrderStatus(id, status?.id ?? toNumber(current?.statusId), comment);
	},
	noCreateMessage: 'Замовлення не знайдено',
};

// ---------- замовлення ----------

const orders: EntityDef = {
	title: 'Замовлення',
	merge: true,
	columns: [
		{ key: 'id', label: 'Номер', numeric: true, help: 'Кілька рядків з однаковим номером — одне замовлення з кількома товарами' },
		{ key: 'dateAdded', label: 'Дата' },
		{ key: 'status', label: 'Статус' },
		{ key: 'firstname', label: 'Ім’я', required: true },
		{ key: 'lastname', label: 'Прізвище' },
		{ key: 'telephone', label: 'Телефон', required: true },
		{ key: 'email', label: 'Email' },
		{ key: 'city', label: 'Місто' },
		{ key: 'address', label: 'Адреса / відділення' },
		{ key: 'shipping', label: 'Доставка' },
		{ key: 'payment', label: 'Оплата' },
		{ key: 'paymentStatus', label: 'Статус оплати', exportOnly: true },
		{ key: 'carrier', label: 'Перевізник', exportOnly: true },
		{ key: 'waybill', label: 'ЕН', exportOnly: true },
		{ key: 'comment', label: 'Коментар' },
		{ key: 'total', label: 'Сума', numeric: true, exportOnly: true },
		{ key: 'itemSku', label: 'Товар: артикул', item: true, help: 'Артикул, модель або ID товару' },
		{ key: 'itemName', label: 'Товар: назва', item: true },
		{ key: 'itemQuantity', label: 'Товар: кількість', item: true, numeric: true },
		{ key: 'itemPrice', label: 'Товар: ціна', item: true, numeric: true },
	],
	matchKeys: [{ value: 'id', label: 'Номер', key: values => (values.id ?? '').replace(/\D/g, '') }],
	load: async () => {
		const [rows, items] = await Promise.all([
			prisma.$queryRaw<
				Array<{
					id: number;
					dateAdded: string | null;
					status: string | null;
					statusId: number;
					firstname: string;
					lastname: string;
					telephone: string;
					email: string;
					city: string;
					address: string;
					shipping: string;
					payment: string;
					comment: string;
					total: Prisma.Decimal;
					paymentStatus: string | null;
					carrier: string | null;
					shippingCode: string;
					waybill: string | null;
				}>
			>`
				SELECT o.order_id AS id, CAST(o.date_added AS CHAR) AS dateAdded, os.name AS status, o.order_status_id AS statusId, o.firstname, o.lastname, o.telephone, o.email,
					o.shipping_city AS city, o.shipping_address_1 AS address, o.shipping_method AS shipping, o.payment_method AS payment, o.comment, o.total,
					pay.status AS paymentStatus, d.carrier, o.shipping_code AS shippingCode, s.number AS waybill
				FROM ${T.order} o
				LEFT JOIN ${T.order_status} os ON os.order_status_id = o.order_status_id AND os.language_id = ${LANGUAGE_ID}
				LEFT JOIN ${A.order_payment} pay ON pay.order_id = o.order_id
				LEFT JOIN ${A.order_delivery} d ON d.order_id = o.order_id
				LEFT JOIN ${A.order_shipment} s ON s.order_id = o.order_id
				WHERE o.order_status_id > 0
				ORDER BY o.order_id DESC`,
			prisma.$queryRaw<
				Array<{ orderId: number; productId: number; sku: string | null; model: string; name: string; quantity: number; price: Prisma.Decimal }>
			>`
				SELECT op.order_id AS orderId, op.product_id AS productId, p.sku, op.model, op.name, op.quantity, op.price
				FROM ${T.order_product} op LEFT JOIN ${T.product} p ON p.product_id = op.product_id
				ORDER BY op.order_product_id`,
		]);
		const itemsOf = new Map<number, typeof items>();
		for (const item of items) itemsOf.set(toNumber(item.orderId), [...(itemsOf.get(toNumber(item.orderId)) ?? []), item]);
		return rows.map(row => {
			const list = itemsOf.get(toNumber(row.id)) ?? [];
			return {
				id: toNumber(row.id),
				values: {
					id: String(row.id),
					statusId: String(toNumber(row.statusId)),
					dateAdded: dbDate(row.dateAdded),
					status: decodeText(row.status ?? ''),
					firstname: decodeText(row.firstname),
					lastname: decodeText(row.lastname),
					telephone: row.telephone,
					email: row.email,
					city: decodeText(row.city),
					address: decodeText(row.address),
					shipping: decodeText(row.shipping),
					payment: decodeText(row.payment),
					comment: row.comment,
					paymentStatus: PAYMENT_STATUS_NAMES[(row.paymentStatus ?? 'unpaid') as PaymentStatus] ?? row.paymentStatus ?? '',
					carrier:
						CARRIER_NAMES[
							row.carrier ?? (row.shippingCode.startsWith('novaposhta') ? 'novaposhta' : row.shippingCode.startsWith('ukrposhta') ? 'ukrposhta' : '')
						] ?? '',
					waybill: row.waybill ?? '',
					total: String(toNumber(row.total)),
					itemSku: list.map(item => item.sku || item.model || (toNumber(item.productId) ? String(item.productId) : '')).join('\n'),
					itemName: list.map(item => decodeText(item.name)).join('\n'),
					itemQuantity: list.map(item => String(toNumber(item.quantity))).join('\n'),
					itemPrice: list.map(item => String(toNumber(item.price))).join('\n'),
				},
			};
		});
	},
	normalize: async (values, ctx) => {
		const out: Record<string, string> = {};
		if (values.id !== undefined) out.id = values.id.replace(/\D/g, '');
		if (values.dateAdded !== undefined) out.dateAdded = parseDateText(values.dateAdded, 'Дата');
		if (values.status !== undefined && values.status !== '') out.status = (await statusIdOf(values.status, ctx)).name;
		for (const [key, max] of [
			['firstname', 32],
			['lastname', 32],
			['telephone', 32],
			['email', 96],
			['city', 128],
			['address', 128],
			['shipping', 128],
			['payment', 128],
			['comment', 2000],
		] as const) {
			if (values[key] !== undefined) out[key] = str(values[key], max, key);
		}
		for (const key of ['itemSku', 'itemName', 'itemQuantity', 'itemPrice']) if (values[key] !== undefined) out[key] = values[key];
		return out;
	},
	changes: () => [], // наявні замовлення не змінюються (статус — окремим типом імпорту)
	create: async (values, ctx) => {
		const skus = (values.itemSku ?? '').split('\n');
		const names = (values.itemName ?? '').split('\n');
		const quantities = (values.itemQuantity ?? '').split('\n');
		const prices = (values.itemPrice ?? '').split('\n');
		const count = Math.max(skus.length, names.length);
		const lines: Array<{ productId: number; name: string; model: string; quantity: number; price: number }> = [];
		for (let index = 0; index < count; index++) {
			const sku = (skus[index] ?? '').trim();
			const name = (names[index] ?? '').trim();
			if (!sku && !name) continue;
			const productId = sku ? await resolveProduct(sku, ctx).catch(() => 0) : 0;
			const quantity = int((quantities[index] ?? '1').trim() || '1', 'Товар: кількість', { min: 1, max: 100_000 });
			const price = money((prices[index] ?? '0').trim().replace(',', '.') || '0', 'Товар: ціна');
			lines.push({ productId, name: (name || sku).slice(0, 255), model: sku.slice(0, 64), quantity, price });
		}
		if (!lines.length) throw new AdminError('У замовленні немає товарів (колонки «Товар: артикул» / «Товар: назва»)');
		const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
		const [settings, statuses] = await Promise.all([getShopSettings(), getOrderStatusOptions()]);
		const statusId = values.status ? (await statusIdOf(values.status, ctx)).id : statuses[0].id;
		const explicitId = values.id ? Number(values.id) : null;
		const date = values.dateAdded || nowText();
		return withConnection(async tx => {
			await tx.$executeRaw`
				INSERT INTO ${T.order} SET ${explicitId ? Prisma.sql`order_id = ${explicitId},` : Prisma.empty}
					invoice_no = 0, invoice_prefix = ${settings.invoicePrefix}, novaposhta_cn_number = '', novaposhta_cn_ref = '',
					store_id = ${STORE_ID}, store_name = '', store_url = '', customer_id = 0, customer_group_id = ${settings.customerGroupId},
					firstname = ${values.firstname ?? ''}, lastname = ${values.lastname ?? ''}, email = ${values.email ?? ''},
					telephone = ${values.telephone ?? ''}, fax = '', custom_field = '[]',
					payment_firstname = ${values.firstname ?? ''}, payment_lastname = ${values.lastname ?? ''}, payment_company = '',
					payment_address_1 = ${values.address ?? ''}, payment_address_2 = '', payment_city = ${values.city ?? ''},
					payment_postcode = '', payment_country = 'Україна', payment_country_id = ${settings.countryId},
					payment_zone = '', payment_zone_id = 0, payment_address_format = '', payment_custom_field = '[]',
					payment_method = ${values.payment ?? ''}, payment_code = '',
					shipping_firstname = ${values.firstname ?? ''}, shipping_lastname = ${values.lastname ?? ''}, shipping_company = '',
					shipping_address_1 = ${values.address ?? ''}, shipping_address_2 = '', shipping_city = ${values.city ?? ''},
					shipping_postcode = '', shipping_country = 'Україна', shipping_country_id = ${settings.countryId},
					shipping_zone = '', shipping_zone_id = 0, shipping_address_format = '', shipping_custom_field = '[]',
					shipping_method = ${values.shipping ?? ''}, shipping_code = '',
					comment = ${values.comment ?? ''}, total = ${total}, order_status_id = ${statusId},
					affiliate_id = 0, commission = 0, marketing_id = 0, tracking = '',
					language_id = ${LANGUAGE_ID}, currency_id = 1, currency_code = ${settings.currencyCode}, currency_value = 1,
					ip = '', forwarded_ip = '', user_agent = 'import', accept_language = '',
					date_added = ${date}, date_modified = ${date}`;
			const orderId = explicitId ?? (await lastInsertId(tx));
			for (const line of lines) {
				await tx.$executeRaw`
					INSERT INTO ${T.order_product} SET order_id = ${orderId}, product_id = ${line.productId}, name = ${line.name}, model = ${line.model},
						quantity = ${line.quantity}, price = ${line.price}, total = ${line.price * line.quantity}, tax = 0, reward = 0`;
			}
			await tx.$executeRaw`
				INSERT INTO ${T.order_total} (order_id, code, title, value, sort_order) VALUES (${orderId}, 'total', 'Разом', ${total}, 9)`;
			await tx.$executeRaw`
				INSERT INTO ${T.order_history} (order_id, order_status_id, notify, comment, date_added) VALUES (${orderId}, ${statusId}, 0, 'Імпорт', ${date})`;
			return orderId;
		});
	},
	filter: (record, filters) =>
		inDates(record.values.dateAdded, filters) && (!filters.orderStatusIds.length || filters.orderStatusIds.includes(Number(record.values.statusId))),
};

// ---------- сторінки ----------

const pages: EntityDef = {
	title: 'Сторінки',
	columns: [
		{ key: 'id', label: 'ID', numeric: true },
		{ key: 'slug', label: 'Адреса', help: 'Латиницею: dostavka-i-oplata' },
		{ key: 'title', label: 'Заголовок', required: true },
		{ key: 'content', label: 'Текст' },
		{ key: 'metaTitle', label: 'Meta title' },
		{ key: 'metaDescription', label: 'Meta description' },
		{ key: 'status', label: 'Увімкнено', numeric: true },
		{ key: 'showInMenu', label: 'У меню', numeric: true },
		{ key: 'sortOrder', label: 'Порядок', numeric: true },
	],
	matchKeys: [
		{ value: 'slug', label: 'Адреса', key: values => lower(values.slug ?? '') },
		{ value: 'id', label: 'ID', key: values => values.id ?? '' },
	],
	load: async () =>
		(await listPagesForAdmin()).map(page => ({
			id: page.id,
			values: {
				id: String(page.id),
				slug: page.slug,
				title: page.title,
				content: page.content,
				metaTitle: page.metaTitle,
				metaDescription: page.metaDescription,
				status: page.status ? '1' : '0',
				showInMenu: page.showInMenu ? '1' : '0',
				sortOrder: String(page.sortOrder),
			},
		})),
	normalize: async values => {
		const out: Record<string, string> = {};
		if (values.id !== undefined) out.id = values.id;
		if (values.slug !== undefined) out.slug = str(values.slug, 100, 'Адреса').toLowerCase();
		if (values.title !== undefined) out.title = str(values.title, 255, 'Заголовок');
		if (values.content !== undefined) out.content = str(values.content, 500_000, 'Текст');
		if (values.metaTitle !== undefined) out.metaTitle = str(values.metaTitle, 255, 'Meta title');
		if (values.metaDescription !== undefined) out.metaDescription = str(values.metaDescription, 500, 'Meta description');
		if (values.status !== undefined) out.status = bool01(values.status, 'Увімкнено');
		if (values.showInMenu !== undefined) out.showInMenu = bool01(values.showInMenu, 'У меню');
		if (values.sortOrder !== undefined) out.sortOrder = intText(values.sortOrder, 'Порядок', -10000, 10000);
		return out;
	},
	create: async values => (await savePage(null, { status: '1', ...values })).id,
	update: async (id, changed, all) => {
		await savePage(id, { ...all, ...changed });
	},
	filter: (record, filters) => !filters.status || record.values.status === (filters.status === 'on' ? '1' : '0'),
};

export const ENTITY_DEFS: Partial<Record<ImportEntity, EntityDef>> = {
	manufacturers,
	attributes,
	filters,
	reviews,
	customers,
	orders,
	orderStatus,
	pages,
};

export const getEntityDef = (entity: string): EntityDef => {
	const def = ENTITY_DEFS[entity as ImportEntity];
	if (!def) throw new AdminError('Невідомий тип даних');
	return def;
};

// ---------- експорт ----------

const CARRIER_NAMES: Record<string, string> = { novaposhta: 'Нова Пошта', ukrposhta: 'Укрпошта' };

const SEARCH_KEYS = ['name', 'title', 'slug', 'path', 'group', 'firstname', 'lastname', 'email', 'telephone', 'author', 'productName', 'itemName'];

export const exportEntity = async (
	entity: string,
	filters: ExportFilters,
	fields: string[],
	ids?: Set<number> // лише ці записи (напр. замовлення, обрані галками)
): Promise<{ headers: string[]; rows: string[][] }> => {
	const def = getEntityDef(entity);
	const columns = fields.length
		? fields.map(key => def.columns.find(column => column.key === key)).filter((column): column is EntityColumn => Boolean(column))
		: def.columns;
	const term = filters.name.trim().toLowerCase();
	const min = filters.priceMin === '' ? null : Number(filters.priceMin);
	const max = filters.priceMax === '' ? null : Number(filters.priceMax);
	let records = (await def.load()).filter(
		record =>
			(!ids || ids.has(record.id)) &&
			(!def.filter || def.filter(record, filters)) &&
			// «Назва містить»: назва, заголовок, ім’я, email, телефон, автор, група
			(!term || SEARCH_KEYS.some(key => (record.values[key] ?? '').toLowerCase().includes(term))) &&
			// Сума замовлення
			(record.values.total === undefined ||
				((min === null || Number(record.values.total) >= min) && (max === null || Number(record.values.total) <= max)))
	);
	records = records.slice(filters.start || 0, filters.limit ? (filters.start || 0) + filters.limit : undefined);
	const rows: string[][] = [];
	for (const record of records) {
		// Замовлення: рядок на кожен товар
		const items = def.merge ? Math.max(1, (record.values.itemSku ?? '').split('\n').length) : 1;
		for (let index = 0; index < items; index++) {
			rows.push(
				columns.map(column => (column.item ? ((record.values[column.key] ?? '').split('\n')[index] ?? '') : (record.values[column.key] ?? '')))
			);
		}
	}
	return { headers: columns.map(column => column.label), rows };
};

// ---------- імпорт ----------

interface PlannedRecord {
	line: number;
	action: 'create' | 'update';
	id: number | null;
	name: string;
	values: Record<string, string>; // усі значення рядка (після перевірки)
	changed: Record<string, string>;
}

export interface EntityImportPlan {
	entity: ImportEntity;
	preview: ImportPreview;
	rows: PlannedRecord[];
	options: ImportOptions;
}

const nameOf = (values: Record<string, string>) =>
	values.name ||
	values.title ||
	[values.firstname, values.lastname].filter(Boolean).join(' ') ||
	values.author ||
	values.email ||
	values.slug ||
	(values.id ? `№${values.id}` : '');

export const planEntityImport = async (entity: ImportEntity, table: Table, options: ImportOptions): Promise<EntityImportPlan> => {
	const def = getEntityDef(entity);
	await ensureSiteTables();
	const ctx: Context = { options, cache: new Map() };
	const keyDef = def.matchKeys.find(item => item.value === options.matchBy) ?? def.matchKeys[0];
	const byLabel = new Map(def.columns.filter(column => !column.exportOnly).map(column => [column.label.toLowerCase(), column]));
	const columnIndex = table.headers.map(header => byLabel.get(header.trim().toLowerCase()) ?? null);
	if (!columnIndex.some(Boolean)) throw new AdminError('Не співставлено жодного поля');

	const existing = await def.load();
	const index = new Map<string, ExistingRecord[]>();
	for (const record of existing) {
		const key = keyDef.key(record.values);
		if (key) index.set(key, [...(index.get(key) ?? []), record]);
	}

	const issues: ImportIssue[] = [];
	const report: ReportRow[] = [];
	const counts = { create: 0, update: 0, unchanged: 0, skipped: 0, errors: 0 };
	const changedFields = new Map<string, number>();
	const samples: ImportPreview['samples'] = [];
	const rows: PlannedRecord[] = [];

	// Рядки → записи (для замовлень рядки з одним номером об’єднуються)
	const records: Array<{ line: number; values: Record<string, string>; skip?: string }> = [];
	const merged = new Map<string, (typeof records)[number]>();
	for (const row of table.rows) {
		const values: Record<string, string> = {};
		columnIndex.forEach((column, position) => {
			if (!column) return;
			const value = (row.cells[position] ?? '').trim();
			if (value === '' && options.skipEmpty && column.key !== 'id' && !column.item) return;
			values[column.key] = value;
		});
		if (def.merge) {
			const key = keyDef.key(values);
			const previous = key ? merged.get(key) : undefined;
			if (previous) {
				for (const column of def.columns.filter(item => item.item))
					previous.values[column.key] = `${previous.values[column.key] ?? ''}\n${values[column.key] ?? ''}`;
				continue;
			}
			const record = { line: row.line, values, skip: row.skip };
			if (key) merged.set(key, record);
			records.push(record);
		} else records.push({ line: row.line, values, skip: row.skip });
	}

	const seen = new Map<string, number>();
	for (const record of records) {
		const add = (action: ReportRow['action'], message: string, id: number | null = null, name = nameOf(record.values)) => {
			if (report.length < 100_000) report.push({ line: record.line, action, id, name, message, values: record.values });
		};
		if (record.skip) {
			counts.skipped++;
			add('skip', record.skip);
			continue;
		}
		try {
			const values = await def.normalize(record.values, ctx);
			const key = keyDef.key(values);
			if (key) {
				const previous = seen.get(key);
				if (previous) throw new AdminError(`Той самий запис уже є у рядку ${previous}`);
				seen.set(key, record.line);
			}
			const found = key ? (index.get(key) ?? []) : [];
			if (found.length > 1)
				throw new AdminError(
					`У базі кілька записів з таким ключем (id ${found
						.slice(0, 5)
						.map(item => item.id)
						.join(', ')}) — оберіть інший спосіб пошуку`
				);
			if (!found.length) {
				if (!def.create) throw new AdminError(def.noCreateMessage ?? 'Створення нових записів цього типу не підтримується');
				if (!options.createNew) {
					counts.skipped++;
					add('skip', 'Немає в базі — створення вимкнено');
					continue;
				}
				const missing = def.columns.filter(column => column.required && !values[column.key]).map(column => column.label);
				if (missing.length) throw new AdminError(`Новий запис: заповніть ${missing.map(label => `«${label}»`).join(', ')}`);
				counts.create++;
				rows.push({ line: record.line, action: 'create', id: null, name: nameOf(values), values, changed: values });
				add('create', 'Буде створено', null, nameOf(values));
				if (samples.length < 30) samples.push({ line: record.line, action: 'create', id: null, name: nameOf(values), fields: [] });
				continue;
			}
			const current = found[0];
			if (!options.updateExisting) {
				counts.skipped++;
				add('skip', 'Вже є в базі — оновлення вимкнено', current.id);
				continue;
			}
			const changedKeys = def.changes
				? def.changes(values, current.values)
				: Object.keys(values).filter(key => key !== 'id' && (values[key] ?? '') !== (current.values[key] ?? ''));
			if (!changedKeys.length) {
				counts.unchanged++;
				add('unchanged', 'Без змін', current.id, nameOf(current.values));
				continue;
			}
			const labels = changedKeys.map(key => def.columns.find(column => column.key === key)?.label ?? key);
			labels.forEach(label => changedFields.set(label, (changedFields.get(label) ?? 0) + 1));
			counts.update++;
			const changed = Object.fromEntries(changedKeys.map(key => [key, values[key]]));
			rows.push({
				line: record.line,
				action: 'update',
				id: current.id,
				name: nameOf(current.values),
				values: { ...current.values, ...values },
				changed,
			});
			add('update', `Зміниться: ${labels.join(', ')}`, current.id, nameOf(current.values));
			if (samples.length < 30) samples.push({ line: record.line, action: 'update', id: current.id, name: nameOf(current.values), fields: labels });
		} catch (error) {
			if (!(error instanceof AdminError)) throw error;
			counts.errors++;
			issues.push({ line: record.line, message: error.message });
			add('error', error.message);
		}
	}

	return {
		entity,
		options,
		rows,
		preview: {
			entity,
			total: records.length,
			...counts,
			columns: columnIndex.filter((column): column is EntityColumn => Boolean(column)).map(column => column.label),
			changedFields: [...changedFields].map(([field, count]) => ({ field, count })).sort((a, b) => b.count - a.count),
			willCreate: { categories: [], manufacturers: [], attributes: [] },
			samples,
			issues: issues.slice(0, 300),
			issueCount: issues.length,
			reportId: storeReport(report),
		},
	};
};

export const applyEntityImport = async (plan: EntityImportPlan, progress: ProgressReporter) => {
	const def = getEntityDef(plan.entity);
	const ctx: Context = { options: plan.options, cache: new Map() };
	try {
		for (const row of plan.rows) {
			if (await progress.halt()) return;
			try {
				if (row.action === 'create') {
					const id = await def.create!(row.values, ctx);
					progress.step(row.line, 'created', undefined, id);
				} else {
					await def.update!(row.id!, row.changed, row.values, ctx);
					progress.step(row.line, 'updated', undefined, row.id!);
				}
			} catch (error) {
				if (!(error instanceof AdminError)) console.error(`Import ${plan.entity} line ${row.line} failed:`, error);
				progress.step(row.line, 'failed', error instanceof AdminError ? error.message : 'Помилка запису в базу');
			}
		}
	} finally {
		def.after?.();
	}
};
