/**
 * Експорт за налаштуваннями профілю і публікація готових файлів (прайсів) на сайті:
 * storage/feeds/<файл> → https://сайт/feeds/<файл> — для маркетплейсів, партнерів, дропшиперів.
 */
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AdminError } from '../adminAuth';
import { getSiteSettings } from '../siteSettings';
import { CONTENT_TYPES, writeTable, type XmlLayout } from './format';
import { exportProducts, exportProductsYml, PRODUCT_COLUMNS, PRODUCT_NUMERIC_HEADERS, PRODUCT_XML } from './products';
import { CATEGORY_COLUMNS, CATEGORY_NUMERIC_HEADERS, CATEGORY_XML, exportCategories } from './categories';
import { ENTITY_DEFS, exportEntity } from './entities';
import type { ExportEntity, ExportFieldOption, ExportProfileSettings, FeedFile } from '@/types/importExport';

export const EXPORT_TITLES: Record<ExportEntity, string> = {
	products: 'Товари',
	categories: 'Категорії',
	manufacturers: 'Бренди',
	attributes: 'Характеристики',
	filters: 'Фільтри',
	reviews: 'Відгуки',
	customers: 'Клієнти',
	orders: 'Замовлення',
	pages: 'Сторінки',
};

export const exportFields = (): Record<ExportEntity, ExportFieldOption[]> => {
	const fields = (list: Array<{ key: string; label: string }>) => list.map(({ key, label }) => ({ key, label }));
	return {
		products: fields(PRODUCT_COLUMNS),
		categories: fields(CATEGORY_COLUMNS),
		manufacturers: fields(ENTITY_DEFS.manufacturers!.columns),
		attributes: fields(ENTITY_DEFS.attributes!.columns),
		filters: fields(ENTITY_DEFS.filters!.columns),
		reviews: fields(ENTITY_DEFS.reviews!.columns),
		customers: fields(ENTITY_DEFS.customers!.columns),
		orders: fields(ENTITY_DEFS.orders!.columns),
		pages: fields(ENTITY_DEFS.pages!.columns),
	};
};

/** Адреса сайту для повних посилань: з налаштувань сайту, SITE_URL або запиту */
export const siteOrigin = async (requestOrigin = '') => {
	const settings = await getSiteSettings();
	return (settings.siteUrl || process.env.SITE_URL || requestOrigin).replace(/\/+$/, '');
};

const genericLayout = (entity: ExportEntity, headers: string[]): XmlLayout => {
	const columns = ENTITY_DEFS[entity]?.columns ?? [];
	return {
		root: entity,
		item: entity === 'categories' ? 'category' : entity.replace(/s$/, '') || 'item',
		fields: headers.map(header => ({ header, tag: columns.find(column => column.label === header)?.key ?? 'field' })),
	};
};

export interface ExportFile {
	data: Buffer;
	contentType: string;
	extension: string;
	rows: number;
}

export const buildExport = async (settings: ExportProfileSettings, origin: string, ids?: Set<number>): Promise<ExportFile> => {
	const { entity, format } = settings;
	if (format === 'yml') {
		if (entity !== 'products') throw new AdminError('YML — лише для товарів');
		const site = await getSiteSettings();
		const data = await exportProductsYml({ filters: settings.filters, options: settings.options, origin }, site.companyName || 'Shop');
		return { data, contentType: CONTENT_TYPES.yml, extension: 'xml', rows: (data.toString('utf8').match(/<offer /g) ?? []).length };
	}
	const table =
		entity === 'products'
			? await exportProducts({
					filters: settings.filters,
					options: settings.options,
					fields: settings.fields,
					attributes: settings.attributes,
					origin,
				})
			: entity === 'categories'
				? await exportCategories(settings.fields)
				: await exportEntity(entity, settings.filters, settings.fields, ids);
	const numeric =
		entity === 'products'
			? PRODUCT_NUMERIC_HEADERS
			: entity === 'categories'
				? CATEGORY_NUMERIC_HEADERS
				: new Set((ENTITY_DEFS[entity]?.columns ?? []).filter(column => column.numeric).map(column => column.label));
	const layout = entity === 'products' ? PRODUCT_XML : entity === 'categories' ? CATEGORY_XML : genericLayout(entity, table.headers);
	const data = await writeTable(
		format,
		{ sheetName: EXPORT_TITLES[entity], layout, numeric, delimiter: settings.options.delimiter, header: settings.options.header },
		table.headers,
		table.rows
	);
	return { data, contentType: CONTENT_TYPES[format], extension: format, rows: table.rows.length };
};

// ---------- прайси на сайті ----------

export const feedsDir = () => path.resolve(process.env.FEEDS_DIR || path.join(process.cwd(), 'storage', 'feeds'));
const FEED_NAME = /^[a-z0-9][a-z0-9._-]{0,99}$/;

const feedPath = (name: string) => {
	if (!FEED_NAME.test(name) || name.includes('..')) return null;
	return path.join(feedsDir(), name);
};

export const FEED_TYPES: Record<string, string> = {
	xlsx: CONTENT_TYPES.xlsx,
	csv: CONTENT_TYPES.csv,
	xml: CONTENT_TYPES.xml,
	yml: CONTENT_TYPES.yml,
	json: CONTENT_TYPES.json,
};

/** Назва файлу прайсу з розширенням формату: «rozetka» + yml → «rozetka.xml» */
export const feedFileName = (settings: ExportProfileSettings) => {
	const extension = settings.format === 'yml' ? 'xml' : settings.format;
	const base = settings.publish.fileName.replace(/\.(xlsx|csv|xml|yml|json)$/i, '');
	return `${base}.${extension}`;
};

/** Формує файл профілю й кладе в папку прайсів (атомарно: спершу тимчасовий файл) */
export const publishFeed = async (settings: ExportProfileSettings, origin: string) => {
	if (!settings.publish.fileName) throw new AdminError('Вкажіть назву файлу прайсу');
	const name = feedFileName(settings);
	const file = feedPath(name);
	if (!file) throw new AdminError('Невірна назва файлу прайсу');
	const built = await buildExport(settings, origin);
	await mkdir(feedsDir(), { recursive: true });
	const temporary = `${file}.${process.pid}.tmp`;
	await writeFile(temporary, built.data);
	await rename(temporary, file);
	return { name, url: `${origin}/feeds/${name}`, rows: built.rows, size: built.data.length };
};

export const listFeeds = async (origin: string): Promise<FeedFile[]> => {
	let names: string[] = [];
	try {
		names = await readdir(feedsDir());
	} catch {
		return [];
	}
	const files = await Promise.all(
		names
			.filter(name => FEED_NAME.test(name) && !name.endsWith('.tmp'))
			.map(async name => {
				const info = await stat(path.join(feedsDir(), name));
				return { name, url: `${origin}/feeds/${name}`, size: info.size, updatedAt: info.mtime.toISOString() };
			})
	);
	return files.sort((a, b) => a.name.localeCompare(b.name));
};

export const readFeed = async (name: string) => {
	const file = feedPath(name);
	if (!file) return null;
	const extension = name.split('.').pop()?.toLowerCase() ?? '';
	if (!FEED_TYPES[extension]) return null;
	try {
		const [data, info] = await Promise.all([readFile(file), stat(file)]);
		return { data, type: FEED_TYPES[extension], updatedAt: info.mtime };
	} catch {
		return null;
	}
};
