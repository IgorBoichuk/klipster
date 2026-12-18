/** Збережені профілі імпорту й експорту (app_import_profile): співставлення, джерело, налаштування */
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { ensureSiteTables } from '../schema';
import { str, toNumber } from '../admin/common';
import { FUNCTION_BY_KEY } from '@/shared/importFunctions';
import { ENTITY_DEFS } from './entities';
import { compileTemplate, TemplateError } from './xmlTemplate';
import { DEFAULT_YML_TEMPLATE } from '@/shared/ymlTemplate';
import type {
	ColumnMapping,
	ExportEntity,
	ExportFilters,
	ExportOptions,
	ExportProfileSettings,
	IeProfile,
	ImportEntity,
	ImportOptions,
	ImportProfileSettings,
	ReadSettings,
	SourceSettings,
	TransformStep,
} from '@/types/importExport';
import { A } from '@/server/tables';

export const IMPORT_ENTITIES: ImportEntity[] = [
	'products',
	'productUpdate',
	'categories',
	'manufacturers',
	'attributes',
	'filters',
	'reviews',
	'customers',
	'orders',
	'orderStatus',
	'pages',
];
export const EXPORT_ENTITIES: ExportEntity[] = [
	'products',
	'categories',
	'manufacturers',
	'attributes',
	'filters',
	'reviews',
	'customers',
	'orders',
	'pages',
];
const FORMATS = ['xlsx', 'csv', 'xml', 'json', 'yml'] as const;

const PRODUCT_KEYS = ['sku', 'brandSku', 'model', 'id', 'ean', 'upc', 'mpn', 'name'];
export const matchKeysOf = (entity: ImportEntity): string[] => {
	if (entity === 'products' || entity === 'productUpdate') return PRODUCT_KEYS;
	if (entity === 'categories') return ['id', 'path'];
	return ENTITY_DEFS[entity]?.matchKeys.map(key => key.value) ?? ['id'];
};

const oneOf = <T extends string>(value: unknown, list: readonly T[], fallback: T): T => (list.includes(value as T) ? (value as T) : fallback);
const object = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const whole = (value: unknown, min: number, max: number, fallback = 0) => {
	const number = Math.trunc(Number(value));
	return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};
const plainText = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
const isHttp = (url: string) => /^https?:\/\//i.test(url);

const parseSource = (raw: unknown): SourceSettings => {
	const source = object(raw);
	const type = oneOf(source.type, ['file', 'url', 'ftp', 'api', 'path'] as const, 'file');
	if (type === 'url') {
		const url = str(source.url, 2000, 'Посилання');
		if (url && !isHttp(url) && !/^ftps?:\/\//i.test(url)) throw new AdminError('Посилання має починатися з http://, https:// або ftp://');
		return { type, url };
	}
	if (type === 'ftp') {
		const url = str(source.url, 2000, 'FTP-адреса');
		if (url && !/^ftps?:\/\//i.test(url)) throw new AdminError('FTP-адреса: ftp://логін:пароль@сервер/шлях/файл.csv');
		return { type, url };
	}
	if (type === 'api') {
		const api = object(source.api);
		const url = str(api.url, 2000, 'Адреса API');
		const authUrl = str(api.authUrl, 2000, 'Адреса авторизації');
		if (url && !isHttp(url)) throw new AdminError('Адреса API має починатися з https://');
		if (authUrl && !isHttp(authUrl)) throw new AdminError('Адреса авторизації має починатися з https://');
		return { type, api: { url, authUrl, auth: plainText(api.auth, 4000).trim(), field: str(api.field, 200, 'Поле даних') } };
	}
	if (type === 'path') {
		const path = str(source.path, 500, 'Файл на сервері');
		if (path.includes('..')) throw new AdminError('Файл має лежати в папці імпорту');
		return { type, path };
	}
	return { type: 'file' };
};

const parseRead = (raw: unknown, legacyItemPath: unknown): ReadSettings => {
	const read = object(raw);
	return {
		format: oneOf(read.format, ['auto', 'xlsx', 'csv', 'xml', 'json'] as const, 'auto'),
		encoding: oneOf(read.encoding, ['auto', 'utf-8', 'windows-1251', 'koi8-u', 'utf-16le', 'iso-8859-1'] as const, 'auto'),
		delimiter: oneOf(read.delimiter, ['auto', ';', ',', '\t', '|'] as const, 'auto'),
		quote: oneOf(read.quote, ['"', "'"] as const, '"'),
		headerRow: read.headerRow !== false,
		sheet: plainText(read.sheet, 100),
		itemPath: plainText(read.itemPath || legacyItemPath, 300).trim(),
		multiSeparator: plainText(read.multiSeparator, 10),
		startRow: whole(read.startRow, -1_000_000, 1_000_000, 1) || 1,
		maxRows: whole(read.maxRows, 0, 1_000_000),
	};
};

const parseFunctions = (raw: unknown): TransformStep[] => {
	if (!Array.isArray(raw)) return [];
	return raw
		.slice(0, 200)
		.map(item => object(item))
		.filter(item => typeof item.fn === 'string' && FUNCTION_BY_KEY.has(item.fn))
		.map((item, index) => ({
			id: plainText(item.id, 40) || `fn${index}`,
			fn: item.fn as string,
			column: plainText(item.column, 500),
			target: plainText(item.target, 200).trim(),
			params: Object.fromEntries(
				Object.entries(object(item.params))
					.filter(([key, value]) => /^[a-zA-Z]{1,30}$/.test(key) && typeof value === 'string')
					.map(([key, value]) => [key, (value as string).slice(0, 5000)])
			),
		}));
};

const parseOptions = (raw: unknown, entity: ImportEntity): ImportOptions => {
	const options = object(raw);
	const keys = matchKeysOf(entity);
	const missing = object(options.missing);
	const images = object(options.images);
	const bindings = object(options.bindings);
	const bindingMap: Record<string, number> = {};
	for (const [source, id] of Object.entries(object(bindings.map)).slice(0, 5000)) {
		const categoryId = Math.trunc(Number(id));
		if (source.length <= 500 && categoryId > 0) bindingMap[source] = categoryId;
	}
	return {
		matchBy: keys.includes(String(options.matchBy)) ? String(options.matchBy) : keys[0],
		matchMode: options.matchMode === 'contains' ? 'contains' : 'equals',
		createNew: options.createNew !== false,
		updateExisting: options.updateExisting !== false,
		skipEmpty: options.skipEmpty !== false,
		createMissing: options.createMissing !== false,
		quantityMode: oneOf(options.quantityMode, ['replace', 'add', 'subtract'] as const, 'replace'),
		includeParents: oneOf(options.includeParents, ['none', 'parent', 'all'] as const, 'none'),
		filterToCategory: options.filterToCategory === true,
		label: str(options.label, 64, 'Мітка імпорту'),
		statusOnUpdate: oneOf(options.statusOnUpdate, ['', 'on', 'off'] as const, ''),
		missing: {
			mode: oneOf(missing.mode, ['none', 'missing', 'missingBrand', 'missingCategory'] as const, 'none'),
			action: oneOf(missing.action, ['disable', 'zero', 'delete'] as const, 'disable'),
			scope: oneOf(missing.scope, ['any', 'label', 'noLabel'] as const, 'any'),
			scopeLabel: str(missing.scopeLabel, 64, 'Мітка'),
			keepSkipped: missing.keepSkipped !== false,
		},
		images: {
			download: images.download !== false,
			exists: oneOf(images.exists, ['keep', 'rename', 'overwrite'] as const, 'rename'),
			notFound: oneOf(images.notFound, ['continue', 'skip'] as const, 'continue'),
			folder: str(images.folder, 60, 'Папка фото'),
			keepPath: images.keepPath === true,
			removePath: str(images.removePath, 200, 'Прибрати з шляху'),
			nameParam: str(images.nameParam, 40, 'Параметр назви'),
			maxWidth: whole(images.maxWidth, 0, 10000),
			maxHeight: whole(images.maxHeight, 0, 10000),
		},
		bindings: { mode: oneOf(bindings.mode, ['mixed', 'exclusive', 'exclusiveSkip', 'skipUnbound'] as const, 'mixed'), map: bindingMap },
	};
};

export const parseImportSettings = (raw: unknown): ImportProfileSettings => {
	const body = object(raw);
	const entity = oneOf(body.entity, IMPORT_ENTITIES, 'products');

	const entries = Object.entries(object(body.mapping));
	if (entries.length > 3000) throw new AdminError('Забагато колонок у співставленні');
	const mapping: ColumnMapping = {};
	for (const [column, target] of entries) {
		if (typeof target !== 'string' || column.length > 500 || target.length > 200) continue;
		if (target === '' || /^(f:[a-zA-Z]+|a:\d+|n:.+)$/.test(target)) mapping[column] = target;
	}
	const defaults: Record<string, string> = {};
	for (const [target, value] of Object.entries(object(body.defaults)).slice(0, 300)) {
		if (/^(f:[a-zA-Z]+|a:\d+|n:.{1,64})$/.test(target) && typeof value === 'string' && value.length <= 5000) defaults[target] = value;
	}
	const extraFields = Array.isArray(body.extraFields)
		? body.extraFields.filter((item): item is string => typeof item === 'string' && item.trim().length > 0 && item.length <= 200).slice(0, 100)
		: [];

	return {
		entity,
		source: parseSource(body.source),
		read: parseRead(body.read, body.xmlItemPath),
		functions: parseFunctions(body.functions),
		extraFields,
		mapping,
		defaults,
		options: parseOptions(body.options, entity),
	};
};

const ids = (value: unknown, max = 500) =>
	Array.isArray(value) ? [...new Set(value.map(item => Math.trunc(Number(item))).filter(item => item > 0))].slice(0, max) : [];
const dateText = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '');
const numberText = (value: unknown) =>
	(typeof value === 'string' || typeof value === 'number') && String(value).trim() !== '' && Number.isFinite(Number(String(value).replace(',', '.')))
		? String(value).replace(',', '.').trim()
		: '';

export const DEFAULT_EXPORT_FILTERS: ExportFilters = {
	categoryIds: [],
	manufacturerIds: [],
	status: '',
	name: '',
	models: '',
	label: '',
	priceMin: '',
	priceMax: '',
	quantityMin: '',
	quantityMax: '',
	dateFrom: '',
	dateTo: '',
	modifiedFrom: '',
	orderStatusIds: [],
	start: 0,
	limit: 0,
};

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
	priceMultiplier: 1,
	priceRound: '',
	imageMode: 'inline',
	imagePath: 'relative',
	delimiter: ';',
	dateFormat: 'datetime',
	header: true,
};

/** Структура XML: перевіряємо одразу при збереженні, щоб помилка не виринула вночі в автозавданні */
const parseXmlTemplate = (raw: unknown) => {
	const text = typeof raw === 'string' ? raw.replace(/\r\n/g, '\n') : '';
	if (!text.trim() || text.trim() === DEFAULT_YML_TEMPLATE.trim()) return '';
	try {
		compileTemplate(text);
	} catch (error) {
		if (error instanceof TemplateError) throw new AdminError(`Структура XML: ${error.message}`);
		throw error;
	}
	return text;
};

export const parseExportSettings = (raw: unknown): ExportProfileSettings => {
	const body = object(raw);
	const entity = oneOf(body.entity, EXPORT_ENTITIES, 'products');
	let format = oneOf(body.format, FORMATS, 'xlsx');
	if (format === 'yml' && entity !== 'products') format = 'xml';
	const fields = Array.isArray(body.fields)
		? body.fields.filter((item): item is string => typeof item === 'string' && /^[a-zA-Z]{1,40}$/.test(item)).slice(0, 100)
		: [];
	const filters = object(body.filters);
	const options = object(body.options);
	const publish = object(body.publish);
	// Старі профілі: одна категорія і статус були на верхньому рівні
	const legacyCategory = Math.trunc(Number(body.categoryId) || 0);
	const fileName = str(publish.fileName, 100, 'Назва файлу').toLowerCase();
	if (fileName && !/^[a-z0-9][a-z0-9._-]*$/.test(fileName)) throw new AdminError('Назва файлу прайсу: латиниця, цифри, крапка, дефіс, підкреслення');
	const multiplier = Number(String(options.priceMultiplier ?? '1').replace(',', '.'));
	return {
		entity,
		format,
		fields,
		attributes: body.attributes === 'none' ? 'none' : 'all',
		filters: {
			categoryIds: ids(filters.categoryIds).length ? ids(filters.categoryIds) : legacyCategory > 0 ? [legacyCategory] : [],
			manufacturerIds: ids(filters.manufacturerIds),
			status: oneOf(filters.status ?? body.status, ['', 'on', 'off'] as const, ''),
			name: str(filters.name, 200, 'Назва'),
			models: str(filters.models, 5000, 'Артикули'),
			label: str(filters.label, 64, 'Мітка'),
			priceMin: numberText(filters.priceMin),
			priceMax: numberText(filters.priceMax),
			quantityMin: numberText(filters.quantityMin),
			quantityMax: numberText(filters.quantityMax),
			dateFrom: dateText(filters.dateFrom),
			dateTo: dateText(filters.dateTo),
			modifiedFrom: dateText(filters.modifiedFrom),
			orderStatusIds: ids(filters.orderStatusIds, 50),
			start: whole(filters.start, 0, 1_000_000),
			limit: whole(filters.limit, 0, 1_000_000),
		},
		options: {
			priceMultiplier: Number.isFinite(multiplier) && multiplier > 0 && multiplier < 1000 ? multiplier : 1,
			priceRound: oneOf(String(options.priceRound ?? ''), ['', '0', '1', '2'] as const, ''),
			imageMode: options.imageMode === 'columns' ? 'columns' : 'inline',
			imagePath: options.imagePath === 'absolute' ? 'absolute' : 'relative',
			delimiter: oneOf(options.delimiter, [';', ',', '\t'] as const, ';'),
			dateFormat: oneOf(options.dateFormat, ['iso', 'eu', 'datetime'] as const, 'datetime'),
			header: options.header !== false,
		},
		publish: { enabled: publish.enabled === true && Boolean(fileName), fileName },
		xmlTemplate: parseXmlTemplate(body.xmlTemplate),
	};
};

interface ProfileRow {
	id: number;
	kind: string;
	name: string;
	settings: string;
	updatedAt: Date;
}

const toProfile = (row: ProfileRow): IeProfile | null => {
	try {
		const json = JSON.parse(row.settings);
		const base = { id: toNumber(row.id), name: row.name, updatedAt: new Date(row.updatedAt).toISOString() };
		return row.kind === 'export'
			? { ...base, kind: 'export', settings: parseExportSettings(json) }
			: { ...base, kind: 'import', settings: parseImportSettings(json) };
	} catch {
		return null;
	}
};

export const listProfiles = async (): Promise<IeProfile[]> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<ProfileRow[]>`
		SELECT profile_id AS id, kind, name, settings, updated_at AS updatedAt FROM ${A.import_profile} ORDER BY name`;
	return rows.map(toProfile).filter((profile): profile is IeProfile => profile !== null);
};

export const getProfile = async (id: number) => {
	const profile = (await listProfiles()).find(item => item.id === id);
	if (!profile) throw new AdminError('Профіль не знайдено', 404);
	return profile;
};

export const saveProfile = async (id: number | null, body: Record<string, unknown>): Promise<IeProfile> => {
	await ensureSiteTables();
	const kind = body.kind === 'export' ? 'export' : 'import';
	const name = str(body.name, 100, 'Назва профілю', true);
	const settings = kind === 'export' ? parseExportSettings(body.settings) : parseImportSettings(body.settings);
	if (kind === 'export' && (settings as ExportProfileSettings).publish.enabled) {
		const fileName = (settings as ExportProfileSettings).publish.fileName;
		const others = (await listProfiles()).filter(
			profile => profile.kind === 'export' && profile.id !== id && profile.settings.publish.enabled && profile.settings.publish.fileName === fileName
		);
		if (others.length) throw new AdminError(`Файл «${fileName}» уже публікує профіль «${others[0].name}»`, 409);
	}
	const json = JSON.stringify(settings);

	const taken = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT profile_id AS id FROM ${A.import_profile} WHERE kind = ${kind} AND name = ${name} AND profile_id <> ${id ?? 0} LIMIT 1`;
	if (taken.length) throw new AdminError(`Профіль «${name}» вже є`, 409);

	let profileId = id;
	if (profileId) {
		const exists = await prisma.$queryRaw<Array<{ id: number }>>`SELECT profile_id AS id FROM ${A.import_profile} WHERE profile_id = ${profileId}`;
		if (!exists.length) throw new AdminError('Профіль не знайдено', 404);
		await prisma.$executeRaw`
			UPDATE ${A.import_profile} SET kind = ${kind}, name = ${name}, settings = ${json}, updated_at = NOW() WHERE profile_id = ${profileId}`;
	} else {
		await prisma.$executeRaw`
			INSERT INTO ${A.import_profile} (kind, name, settings, created_at, updated_at) VALUES (${kind}, ${name}, ${json}, NOW(), NOW())`;
		const [row] = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT profile_id AS id FROM ${A.import_profile} WHERE kind = ${kind} AND name = ${name} LIMIT 1`;
		profileId = toNumber(row.id);
	}
	return getProfile(profileId);
};

export const deleteProfile = async (id: number) => {
	await ensureSiteTables();
	const tasks = await prisma.$queryRaw<Array<{ name: string }>>`SELECT name FROM ${A.ie_task} WHERE profile_id = ${id} LIMIT 1`;
	if (tasks.length) throw new AdminError(`Профіль використовує автозавдання «${tasks[0].name}» — спершу видаліть або змініть його`, 409);
	await prisma.$executeRaw`DELETE FROM ${A.import_profile} WHERE profile_id = ${id}`;
	return { ok: true };
};
