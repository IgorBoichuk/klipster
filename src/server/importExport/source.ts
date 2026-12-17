/**
 * Джерело імпорту: файл з комп’ютера, посилання (у т. ч. Google Drive, Dropbox), FTP, API постачальника
 * або файл у папці імпорту на сервері. Файл тримається в пам’яті під токеном, поки налаштовується
 * співставлення, перевіряється й записується.
 * Далі: читання за налаштуваннями (кодування, роздільник, аркуш…) → функції перетворення → співставлення з полями бази.
 */
import { randomUUID } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { Writable } from 'node:stream';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeText } from '../html';
import { LANGUAGE_ID, toNumber } from '../admin/common';
import { detectFormat, MULTI_SEPARATOR, readTable, splitMulti, unpack, type FileFormat, type Table, type TableRow, type XmlTable } from './format';
import { ATTRIBUTE_PREFIX, PRODUCT_COLUMNS } from './products';
import { CATEGORY_COLUMNS } from './categories';
import { ENTITY_DEFS } from './entities';
import { normalizePath } from './categoryPaths';
import { assertPublicHost, fetchPublic } from '../net';
import { FUNCTION_BY_KEY, runFunction, stripTags, type FnContext } from '@/shared/importFunctions';
import type {
	ColumnMapping,
	ImportEntity,
	ImportProfileSettings,
	ReadSettings,
	SourceColumn,
	SourceInfo,
	SourceSettings,
	TargetOption,
	TransformStep,
} from '@/types/importExport';
import { T } from '@/server/tables';

export const MAX_SOURCE_BYTES = 120 * 1024 * 1024;
const MAX_ROWS = 100_000;

export const DEFAULT_READ: ReadSettings = {
	format: 'auto',
	encoding: 'auto',
	delimiter: 'auto',
	quote: '"',
	headerRow: true,
	sheet: '',
	itemPath: '',
	multiSeparator: '',
	startRow: 1,
	maxRows: 0,
};

// ---------- тимчасове сховище файлів ----------

interface StoredSource {
	data: Buffer;
	fileName: string;
	format: FileFormat;
	createdAt: number;
	itemPath?: string; // підказка від джерела (поле даних API)
	tableCache?: { key: string; table: XmlTable };
	transformCache?: { key: string; table: SourceTable };
}

const TTL = 2 * 60 * 60 * 1000;
const MAX_STORED = 4;
const store = globalThis as unknown as { storeImportSources?: Map<string, StoredSource> };
const sources = (store.storeImportSources ??= new Map());

const remember = (source: StoredSource) => {
	const now = Date.now();
	for (const [token, item] of sources) if (now - item.createdAt > TTL) sources.delete(token);
	while (sources.size >= MAX_STORED) sources.delete(sources.keys().next().value!);
	const token = randomUUID();
	sources.set(token, source);
	return token;
};

export const getSource = (token: string) => {
	const source = sources.get(token);
	if (!source) throw new AdminError('Файл уже не збережений на сервері — завантажте його ще раз', 410);
	return source;
};

export const storeUpload = async (raw: Buffer, rawName: string, itemPath?: string) => {
	if (!raw.length) throw new AdminError('Файл порожній');
	const { data, fileName } = await unpack(raw, rawName);
	if (!data.length) throw new AdminError('Файл порожній');
	return remember({ data, fileName, format: detectFormat(fileName, data), createdAt: Date.now(), itemPath });
};

// ---------- завантаження з інтернету ----------

/** Посилання «для перегляду» Google Drive / Google Таблиць / Dropbox → пряме завантаження файлу */
export const directLink = (raw: string): string => {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return raw.trim();
	}
	const host = url.hostname.toLowerCase();
	if (host === 'drive.google.com') {
		const id = /\/file\/d\/([^/]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get('id');
		if (id) return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
	}
	if (host === 'docs.google.com') {
		const sheet = /\/spreadsheets\/d\/([^/]+)/.exec(url.pathname)?.[1];
		if (sheet) return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheet)}/export?format=xlsx`;
	}
	if (host.endsWith('dropbox.com')) {
		url.searchParams.set('dl', '1');
		return url.toString();
	}
	return url.toString();
};

const fileNameOf = (url: URL, fallback: string) => {
	let name = url.pathname.split('/').pop() || '';
	try {
		name = decodeURIComponent(name);
	} catch {
		// лишаємо як є
	}
	return name || fallback;
};

/** Логін і пароль у посиланні (https://user:pass@host/…) → заголовок Authorization */
const splitCredentials = (raw: string) => {
	const url = new URL(raw);
	const headers: Record<string, string> = {};
	if (url.username || url.password) {
		headers.authorization = `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')}`;
		url.username = '';
		url.password = '';
	}
	return { url: url.toString(), headers };
};

const fromUrl = async (raw: string) => {
	const link = directLink(raw);
	if (/^ftps?:\/\//i.test(link)) return fromFtp(link);
	let parsed: { url: string; headers: Record<string, string> };
	try {
		parsed = splitCredentials(link);
	} catch {
		throw new AdminError('Невірне посилання');
	}
	const { data, url, contentType } = await fetchPublic(parsed.url, {
		maxBytes: MAX_SOURCE_BYTES,
		timeoutMs: 180_000,
		what: 'Файл',
		headers: parsed.headers,
	});
	if (/text\/html/i.test(contentType) && /^\s*<!doctype html|^\s*<html/i.test(data.subarray(0, 300).toString('utf8'))) {
		throw new AdminError(
			'За посиланням вебсторінка, а не файл. Для Google Drive відкрийте доступ «Усі, хто має посилання»; для Dropbox — посилання на файл.'
		);
	}
	return { data, fileName: fileNameOf(url, url.hostname) };
};

/** ftp://логін:пароль@сервер:21/папка/файл.csv (ftps:// — з шифруванням) */
const fromFtp = async (raw: string) => {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new AdminError('Невірне FTP-посилання');
	}
	await assertPublicHost(url.hostname);
	const { Client } = await import('basic-ftp');
	const client = new Client(60_000);
	const chunks: Buffer[] = [];
	let size = 0;
	const sink = new Writable({
		write(chunk: Buffer, _encoding, callback) {
			size += chunk.length;
			if (size > MAX_SOURCE_BYTES) {
				callback(new AdminError('Файл на FTP завеликий (максимум 120 МБ)'));
				return;
			}
			chunks.push(chunk);
			callback();
		},
	});
	try {
		await client.access({
			host: url.hostname,
			port: url.port ? Number(url.port) : 21,
			user: decodeURIComponent(url.username) || 'anonymous',
			password: decodeURIComponent(url.password) || 'anonymous',
			secure: url.protocol === 'ftps:',
		});
		await client.downloadTo(sink, decodeURIComponent(url.pathname));
	} catch (error) {
		if (error instanceof AdminError) throw error;
		throw new AdminError(`FTP: ${(error as Error).message?.slice(0, 200) || 'не вдалося завантажити файл'}`);
	} finally {
		client.close();
	}
	return { data: Buffer.concat(chunks), fileName: fileNameOf(url, 'ftp-file') };
};

/**
 * Авторизація API (одна з форм):
 * «логін:пароль» — Basic; «Bearer ТОКЕН»; «Назва-Заголовка: значення» (кілька — з нового рядка);
 * «GET|key=value&key2=value2» — параметри в посиланні; «POST|key=value&…» — форма; «JSON|{"key":"value"}» — JSON-запит
 */
const apiRequest = (rawUrl: string, auth: string) => {
	const text = auth.trim();
	let url = rawUrl.trim();
	const headers: Record<string, string> = { accept: 'application/json, application/xml, text/csv, */*' };
	let method: 'GET' | 'POST' = 'GET';
	let body: string | undefined;
	if (/^GET\|/i.test(text)) {
		const target = new URL(url);
		new URLSearchParams(text.slice(4)).forEach((value, key) => target.searchParams.set(key, value));
		url = target.toString();
	} else if (/^POST\|/i.test(text)) {
		method = 'POST';
		body = text.slice(5);
		headers['content-type'] = 'application/x-www-form-urlencoded';
	} else if (/^JSON\|/i.test(text)) {
		method = 'POST';
		body = text.slice(5);
		headers['content-type'] = 'application/json';
	} else if (/^bearer\s+/i.test(text)) headers.authorization = `Bearer ${text.replace(/^bearer\s+/i, '')}`;
	else if (/^[A-Za-z0-9-]+:\s/.test(text)) {
		for (const line of text.split(/\r?\n/)) {
			const match = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line.trim());
			if (match) headers[match[1].toLowerCase()] = match[2];
		}
	} else if (text.includes(':')) headers.authorization = `Basic ${Buffer.from(text).toString('base64')}`;
	return { url, method, headers, body };
};

const tokenFrom = (json: unknown): string => {
	if (!json || typeof json !== 'object') return '';
	const object = json as Record<string, unknown>;
	for (const key of ['access_token', 'accessToken', 'token', 'jwt', 'id_token']) if (typeof object[key] === 'string') return object[key] as string;
	for (const value of Object.values(object)) {
		const nested = typeof value === 'object' ? tokenFrom(value) : '';
		if (nested) return nested;
	}
	return '';
};

const fromApi = async (api: NonNullable<SourceSettings['api']>) => {
	if (!/^https?:\/\//i.test(api.url ?? '')) throw new AdminError('Вкажіть адресу API (https://…)');
	let request = apiRequest(api.url, api.auth ?? '');
	if (api.authUrl) {
		// Спершу отримуємо токен, потім запитуємо дані з ним
		const authRequest = apiRequest(api.authUrl, api.auth ?? '');
		const { data } = await fetchPublic(authRequest.url, { maxBytes: 1024 * 1024, timeoutMs: 60_000, what: 'Відповідь авторизації', ...authRequest });
		let token = '';
		try {
			token = tokenFrom(JSON.parse(data.toString('utf8')));
		} catch {
			token = data.toString('utf8').trim();
		}
		if (!token || token.length > 4000) throw new AdminError('API не повернуло токен авторизації');
		request = { ...apiRequest(api.url, ''), headers: { accept: 'application/json, */*', authorization: `Bearer ${token}` } };
	}
	const { data, url } = await fetchPublic(request.url, { maxBytes: MAX_SOURCE_BYTES, timeoutMs: 180_000, what: 'Відповідь API', ...request });
	return { data, fileName: fileNameOf(url, 'api'), itemPath: api.field?.trim() || undefined };
};

// ---------- файли в папці імпорту на сервері ----------

export const importDir = () => path.resolve(process.env.IMPORT_DIR || path.join(process.cwd(), 'storage', 'import'));

const safeServerPath = (name: string) => {
	const root = importDir();
	const file = path.resolve(root, name.replace(/^[\\/]+/, ''));
	if (!file.startsWith(root + path.sep)) throw new AdminError('Файл має лежати в папці імпорту');
	return file;
};

/** Файли в папці імпорту (storage/import): їх кладуть туди по FTP, скриптом постачальника тощо */
export const listServerFiles = async (): Promise<Array<{ name: string; size: number; updatedAt: string }>> => {
	const root = importDir();
	const result: Array<{ name: string; size: number; updatedAt: string }> = [];
	const walk = async (dir: string, depth: number) => {
		let entries: import('node:fs').Dirent[];
		try {
			entries = await readdir(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory() && depth < 2) await walk(full, depth + 1);
			else if (entry.isFile() && /\.(xlsx|csv|txt|tsv|xml|yml|json|zip|gz)$/i.test(entry.name)) {
				const info = await stat(full);
				result.push({ name: path.relative(root, full).split(path.sep).join('/'), size: info.size, updatedAt: info.mtime.toISOString() });
			}
		}
	};
	await walk(root, 0);
	return result.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 500);
};

const fromPath = async (name: string) => {
	if (!name.trim()) throw new AdminError('Оберіть файл у папці імпорту');
	const file = safeServerPath(name.trim());
	let info: import('node:fs').Stats;
	try {
		info = await stat(file);
	} catch {
		throw new AdminError(`Файл «${name}» не знайдено в папці імпорту`);
	}
	if (info.size > MAX_SOURCE_BYTES) throw new AdminError('Файл завеликий (максимум 120 МБ)');
	return { data: await readFile(file), fileName: path.basename(file) };
};

/** Завантажує файл із джерела профілю (посилання, FTP, API, папка на сервері) */
export const fetchSource = async (source: SourceSettings): Promise<string> => {
	let loaded: { data: Buffer; fileName: string; itemPath?: string };
	if (source.type === 'url' || source.type === 'ftp') {
		if (!source.url) throw new AdminError('Вкажіть посилання на файл');
		loaded = await fromUrl(source.url);
	} else if (source.type === 'api') loaded = await fromApi(source.api ?? { url: '', auth: '', authUrl: '', field: '' });
	else if (source.type === 'path') loaded = await fromPath(source.path ?? '');
	else throw new AdminError('Файл з комп’ютера завантажте вручну');
	return storeUpload(loaded.data, loaded.fileName, loaded.itemPath);
};

// ---------- читання й функції ----------

export interface SourceTable extends XmlTable {
	totalRows: number;
	extra: string[]; // додаткові поля, створені функціями
}

const readSettingsOf = (read: Partial<ReadSettings> | undefined): ReadSettings => ({ ...DEFAULT_READ, ...(read ?? {}) });

const readSource = async (token: string, read: ReadSettings) => {
	const source = getSource(token);
	const format: FileFormat = read.format === 'auto' ? source.format : read.format;
	const settings = { ...read, itemPath: read.itemPath || source.itemPath || '' };
	const key = JSON.stringify([format, settings.encoding, settings.delimiter, settings.quote, settings.headerRow, settings.sheet, settings.itemPath]);
	if (source.tableCache?.key !== key) {
		const table = await readTable(source.data, format, settings);
		if (!table.rows.length) throw new AdminError('У файлі немає рядків з даними');
		source.tableCache = { key, table };
	}
	return { source, format, table: source.tableCache.table };
};

/** Обмеження рядків: «з рядка» (від’ємне — останні N) і «не більше» */
const limitRows = (rows: TableRow[], read: ReadSettings) => {
	let list = rows;
	if (read.startRow < 0) list = list.slice(read.startRow);
	else if (read.startRow > 1) list = list.slice(read.startRow - 1);
	if (read.maxRows > 0) list = list.slice(0, read.maxRows);
	return list;
};

const runPool = async <T>(items: T[], limit: number, task: (item: T) => Promise<void>) => {
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (next < items.length) await task(items[next++]);
		})
	);
};

/** Віддалений вміст (функція «Завантажити вміст за посиланням»): до 5000 рядків, по 6 одночасно */
const fetchRemote = async (values: string[], strip: boolean) => {
	const unique = [...new Set(values.filter(value => /^https?:\/\//i.test(value.trim())))].slice(0, 5000);
	const result = new Map<string, string>();
	await runPool(unique, 6, async url => {
		try {
			const { data } = await fetchPublic(url.trim(), { maxBytes: 5 * 1024 * 1024, timeoutMs: 30_000, what: 'Сторінка' });
			const text = data.toString('utf8');
			result.set(url, strip ? stripTags(text) : text);
		} catch {
			result.set(url, '');
		}
	});
	return result;
};

/**
 * Функції перетворення по черзі над колонками рядка. Результат — у ту саму колонку
 * або в нове додаткове поле (воно з’являється як ще одна колонка файлу для співставлення).
 */
export const applyFunctions = async (table: Table, steps: TransformStep[], multiSeparator: string): Promise<{ table: Table; extra: string[] }> => {
	const headers = [...table.headers];
	const extra: string[] = [];
	const indexOf = new Map(headers.map((name, index) => [name || `Колонка ${index + 1}`, index]));
	const valid = steps.filter(step => FUNCTION_BY_KEY.has(step.fn) && (indexOf.has(step.column) || extra.includes(step.column) || step.target));
	for (const step of valid) {
		const target = step.target.trim();
		if (target && !indexOf.has(target)) {
			indexOf.set(target, headers.length);
			headers.push(target);
			extra.push(target);
		}
	}
	const separator = multiSeparator.replace(/\[\\n\]/g, '\n').replace(/\[\\t\]/g, '\t');
	const rows: TableRow[] = table.rows.map(row => {
		const cells = headers.map((_, index) => {
			const value = row.cells[index] ?? '';
			// Свій роздільник кількох значень у клітинці → стандартний « | »
			return separator && index < table.headers.length && value.includes(separator)
				? value
						.split(separator)
						.map(item => item.trim())
						.filter(Boolean)
						.join(MULTI_SEPARATOR)
				: value;
		});
		return { ...row, cells };
	});

	let uniqueCounter = 0;
	for (const step of valid) {
		const definition = FUNCTION_BY_KEY.get(step.fn)!;
		const sourceIndex = indexOf.get(step.column);
		const targetIndex = step.target.trim() ? indexOf.get(step.target.trim())! : sourceIndex;
		if (targetIndex === undefined) continue;
		const remote = definition.remote
			? await fetchRemote(
					rows.map(row => (sourceIndex === undefined ? '' : (row.cells[sourceIndex] ?? ''))),
					step.params.strip === 'text'
				)
			: null;
		for (const row of rows) {
			if (row.skip) continue;
			const current = sourceIndex === undefined ? '' : (row.cells[sourceIndex] ?? '');
			if (remote) {
				row.cells[targetIndex] = remote.get(current) ?? current;
				continue;
			}
			const context: FnContext = {
				row: Object.fromEntries(headers.map((name, index) => [name, row.cells[index] ?? ''])),
				line: row.line,
				uniqueId: () => `${Date.now().toString(36)}${(++uniqueCounter).toString(36)}`,
			};
			let result;
			try {
				result = runFunction(step.fn, step.params, current, context);
			} catch (error) {
				throw new AdminError(`Функція «${definition.label}» (${step.column}): ${(error as Error).message}`);
			}
			if (result.skip) row.skip = result.skip;
			if (result.deleteAction) row.remove = result.deleteAction;
			if (definition.kind !== 'skip' && definition.kind !== 'delete') row.cells[targetIndex] = result.value;
		}
	}
	return { table: { headers, rows }, extra };
};

interface PrepareSettings {
	read?: Partial<ReadSettings>;
	functions?: TransformStep[];
}

/** Файл після читання, обмеження рядків і функцій (кешується, поки налаштування ті самі) */
export const prepareTable = async (token: string, settings: PrepareSettings): Promise<SourceTable> => {
	const read = readSettingsOf(settings.read);
	const { source, table } = await readSource(token, read);
	const limited = limitRows(table.rows, read);
	if (!limited.length) throw new AdminError('Після обмеження рядків («з рядка», «не більше») не лишилось даних');
	if (limited.length > MAX_ROWS)
		throw new AdminError(`Забагато рядків (максимум ${MAX_ROWS.toLocaleString('uk')}) — обмежте кількість у налаштуваннях читання`);
	const functions = settings.functions ?? [];
	const key = JSON.stringify([source.tableCache?.key, read.startRow, read.maxRows, read.multiSeparator, functions]);
	if (source.transformCache?.key !== key) {
		const transformed = await applyFunctions({ headers: table.headers, rows: limited }, functions, read.multiSeparator);
		source.transformCache = {
			key,
			table: { ...table, headers: transformed.table.headers, rows: transformed.table.rows, totalRows: table.rows.length, extra: transformed.extra },
		};
	}
	return source.transformCache.table;
};

// ---------- цілі співставлення ----------

interface AttributeRef {
	id: number;
	name: string;
	group: string;
}

const loadAttributes = async (): Promise<AttributeRef[]> => {
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string | null; groupName: string | null }>>`
		SELECT a.attribute_id AS id, ad.name, agd.name AS groupName
		FROM ${T.attribute} a
		LEFT JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
		LEFT JOIN ${T.attribute_group_description} agd ON agd.attribute_group_id = a.attribute_group_id AND agd.language_id = ${LANGUAGE_ID}`;
	return rows
		.map(row => ({ id: toNumber(row.id), name: decodeText(row.name ?? '') || `Характеристика ${row.id}`, group: decodeText(row.groupName ?? '') }))
		.sort((a, b) => a.name.localeCompare(b.name, 'uk'));
};

// «Фото (перше — головне)»: одна колонка з кількома фото заповнює головне й додаткові
const PHOTOS_TARGET = 'f:photos';
const isProducts = (entity: ImportEntity) => entity === 'products' || entity === 'productUpdate';

/** Поля сутності (без характеристик) */
const fieldColumns = (entity: ImportEntity): Array<{ key: string; label: string; help?: string; exportOnly?: boolean; required?: boolean }> => {
	if (entity === 'products') return PRODUCT_COLUMNS;
	if (entity === 'productUpdate') return PRODUCT_COLUMNS.filter(column => column.quick);
	if (entity === 'categories') return CATEGORY_COLUMNS;
	return ENTITY_DEFS[entity]?.columns ?? [];
};

const targetsFor = (entity: ImportEntity, attributes: AttributeRef[]): TargetOption[] => {
	const group = entity === 'categories' ? 'Поля категорії' : isProducts(entity) ? 'Поля товару' : 'Поля';
	const fields = fieldColumns(entity)
		.filter(column => !column.exportOnly)
		.map(column => ({ value: `f:${column.key}`, label: column.label, group, help: column.help, required: column.required }));
	if (entity !== 'products') return fields;
	const duplicates = new Set(
		attributes
			.filter((item, index, list) => list.findIndex(other => other.name.toLowerCase() === item.name.toLowerCase()) !== index)
			.map(item => item.name.toLowerCase())
	);
	return [
		...fields,
		{
			value: PHOTOS_TARGET,
			label: 'Фото (перше — головне, решта — додаткові)',
			group,
			help: 'Одна або кілька колонок з посиланнями на фото; кілька фото в клітинці — через « | ».',
		},
		...attributes.map(item => ({
			value: `a:${item.id}`,
			label: `${item.name}${duplicates.has(item.name.toLowerCase()) ? ` (${item.group || 'без групи'}, id ${item.id})` : ''}`,
			group: 'Характеристики',
		})),
	];
};

// Поширені назви колонок у прайсах і YML
const SYNONYMS: Record<string, string> = {
	sku: 'sku',
	артикул: 'sku',
	vendorcode: 'sku',
	article: 'sku',
	код: 'sku',
	'артикул товару': 'sku',
	name: 'name',
	назва: 'name',
	найменування: 'name',
	название: 'name',
	наименование: 'name',
	title: 'name',
	price: 'price',
	ціна: 'price',
	цена: 'price',
	'ціна, грн': 'price',
	'роздрібна ціна': 'price',
	quantity: 'quantity',
	кількість: 'quantity',
	количество: 'quantity',
	qty: 'quantity',
	stock: 'quantity',
	залишок: 'quantity',
	остаток: 'quantity',
	quantity_in_stock: 'quantity',
	stock_quantity: 'quantity',
	vendor: 'manufacturer',
	brand: 'manufacturer',
	бренд: 'manufacturer',
	виробник: 'manufacturer',
	производитель: 'manufacturer',
	manufacturer: 'manufacturer',
	description: 'description',
	опис: 'description',
	описание: 'description',
	model: 'model',
	модель: 'model',
	picture: 'photos',
	pictures: 'photos',
	фото: 'photos',
	зображення: 'photos',
	images: 'photos',
	image: 'image',
	категорії: 'categories',
	categories: 'categories',
	'categories/category': 'categories',
	'images/image': 'images',
	ean: 'ean',
	barcode: 'ean',
	штрихкод: 'ean',
	'штрих-код': 'ean',
	upc: 'upc',
	mpn: 'mpn',
	weight: 'weight',
	вага: 'weight',
	oldprice: 'special',
};

const normalizeHeader = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** Автоматичне співставлення за назвами колонок; невпевнені колонки лишаються неспівставленими */
const suggestMapping = (entity: ImportEntity, columns: SourceColumn[], attributes: AttributeRef[], targets: TargetOption[]): ColumnMapping => {
	const available = new Set(targets.map(target => target.value));
	const byLabel = new Map<string, string>();
	for (const column of fieldColumns(entity).filter(item => !item.exportOnly)) {
		byLabel.set(column.label.toLowerCase(), `f:${column.key}`);
		byLabel.set(column.key.toLowerCase(), `f:${column.key}`);
	}
	const attributesByName = new Map<string, number[]>();
	for (const item of attributes) attributesByName.set(item.name.toLowerCase(), [...(attributesByName.get(item.name.toLowerCase()) ?? []), item.id]);
	const used = new Set<string>();

	const mapping: ColumnMapping = {};
	// Спершу заповнені колонки: порожня колонка не повинна «зайняти» поле
	const ordered = [...columns].sort((a, b) => Number(b.filled > 0) - Number(a.filled > 0));
	for (const { name: column, filled } of ordered) {
		if (!filled) {
			mapping[column] = '';
			continue;
		}
		const header = normalizeHeader(column);
		let target = byLabel.get(header) ?? '';
		if (!target && isProducts(entity)) {
			// «Характеристика: Колір [25]», «attributes/attribute[Колір]», «param[Колір]»
			const attribute =
				/^(?:характеристика|attr|attribute)\s*:\s*(.+?)(?:\s*\[(\d+)\])?$/i.exec(column.trim()) ??
				/(?:^|\/)(?:attribute|param|характеристика)\[(.+?)(?:\s*\[(\d+)\])?\]$/i.exec(column.trim());
			if (attribute) {
				if (entity === 'products') {
					const name = attribute[1].trim();
					const explicitId = attribute[2] ? Number(attribute[2]) : null;
					const ids = attributesByName.get(name.toLowerCase()) ?? [];
					if (explicitId && attributes.some(item => item.id === explicitId)) target = `a:${explicitId}`;
					else if (ids.length === 1) target = `a:${ids[0]}`;
					else if (!ids.length && /^(?:характеристика|attr|attribute)\s*:/i.test(column.trim())) target = `n:${name}`;
				}
			} else {
				const leaf = header.split('/').pop()!.replace(/^@/, '');
				const synonym = SYNONYMS[header] ?? (header.includes('@') ? undefined : SYNONYMS[leaf]);
				if (synonym) target = synonym === 'photos' ? PHOTOS_TARGET : `f:${synonym}`;
			}
		}
		if (target && !target.startsWith('a:') && !target.startsWith('n:') && !available.has(target)) target = '';
		// Одне поле — одна колонка (крім характеристик і фото, які можна зібрати з кількох)
		if (target.startsWith('f:') && target !== PHOTOS_TARGET && used.has(target)) target = '';
		if (target) used.add(target);
		mapping[column] = target;
	}
	return mapping;
};

/** Поля для співставлення — щоб показати збережений профіль ще до читання файлу */
export const getTargets = async (entity: ImportEntity) => targetsFor(entity, entity === 'products' ? await loadAttributes() : []);

// ---------- аналіз файлу ----------

export const analyzeSource = async (token: string, entity: ImportEntity, settings: PrepareSettings): Promise<SourceInfo> => {
	const [table, attributes] = await Promise.all([prepareTable(token, settings), entity === 'products' ? loadAttributes() : Promise.resolve([])]);
	const source = getSource(token);
	const extra = new Set(table.extra);
	const columns: SourceColumn[] = table.headers.map((name, index) => {
		const samples: string[] = [];
		let filled = 0;
		for (const row of table.rows) {
			const value = (row.cells[index] ?? '').trim();
			if (!value) continue;
			filled++;
			if (samples.length < 3 && !samples.includes(value)) samples.push(value.length > 120 ? `${value.slice(0, 120)}…` : value);
		}
		return { name: name || `Колонка ${index + 1}`, samples, filled, extra: extra.has(name) || undefined };
	});
	const targets = targetsFor(entity, attributes);
	const read = readSettingsOf(settings.read);
	return {
		token,
		fileName: source.fileName,
		format: read.format === 'auto' ? source.format : read.format,
		size: source.data.length,
		rows: table.rows.length,
		totalRows: table.totalRows,
		columns,
		sheets: table.sheets,
		xml: table.xml,
		encoding: table.encoding,
		delimiter: table.delimiter,
		suggested: suggestMapping(entity, columns, attributes, targets),
		targets,
	};
};

/** Різні значення колонки (для прив’язки категорій): значення → кількість рядків */
export const columnValues = async (token: string, settings: PrepareSettings, columns: string[]) => {
	const table = await prepareTable(token, settings);
	const indexes = columns.map(column => table.headers.indexOf(column)).filter(index => index >= 0);
	const counts = new Map<string, number>();
	for (const row of table.rows) {
		for (const index of indexes) {
			for (const value of splitMulti(row.cells[index] ?? '')) {
				const path = normalizePath(value);
				if (path) counts.set(path, (counts.get(path) ?? 0) + 1);
			}
		}
	}
	return [...counts]
		.map(([value, count]) => ({ value, count }))
		.sort((a, b) => a.value.localeCompare(b.value, 'uk'))
		.slice(0, 3000);
};

// ---------- перетворення за співставленням ----------

/**
 * Таблиця з колонками файлу → таблиця з колонками бази («Ціна», «Характеристика: Колір [25]»).
 * Кілька колонок в одне поле: для списків (категорії, фото, характеристики) значення об’єднуються, для решти — перше непорожнє.
 * Значення за замовчуванням підставляються в порожні клітинки (і для полів, яких немає у файлі).
 */
export const mapSource = async (
	token: string,
	settings: Pick<ImportProfileSettings, 'entity' | 'mapping' | 'read' | 'functions' | 'defaults'>
): Promise<Table> => {
	const { entity, mapping } = settings;
	const [table, attributes] = await Promise.all([prepareTable(token, settings), entity === 'products' ? loadAttributes() : Promise.resolve([])]);
	const labelOf = new Map<string, string>(fieldColumns(entity).map(column => [`f:${column.key}`, column.label]));
	const listFields = new Set(['Категорії', 'Додаткові фото', 'Фільтри', 'Супутні товари']);
	const attributeById = new Map(attributes.map(item => [item.id, item]));
	const products = isProducts(entity);

	const headerOf = (target: string): string | undefined => {
		if (target.startsWith('f:')) return labelOf.get(target);
		if (target.startsWith('a:') && entity === 'products') {
			const attribute = attributeById.get(Number(target.slice(2)));
			return attribute ? `${ATTRIBUTE_PREFIX}${attribute.name} [${attribute.id}]` : undefined;
		}
		if (target.startsWith('n:') && target.length > 2 && entity === 'products') return `${ATTRIBUTE_PREFIX}${target.slice(2).trim().slice(0, 64)}`;
		return undefined;
	};

	const headerIndex = new Map(table.headers.map((name, index) => [name || `Колонка ${index + 1}`, index]));
	const groups = new Map<string, number[]>(); // цільовий заголовок → колонки файлу
	let photos: number[] = [];
	for (const [column, target] of Object.entries(mapping)) {
		const index = headerIndex.get(column);
		if (index === undefined || !target) continue;
		if (target === PHOTOS_TARGET && entity === 'products') {
			photos.push(index);
			continue;
		}
		const header = headerOf(target);
		if (!header) continue;
		groups.set(header, [...(groups.get(header) ?? []), index]);
	}
	// Значення за замовчуванням: для полів без колонки — окрема колонка зі значенням
	const defaults = new Map<string, string>();
	for (const [target, value] of Object.entries(settings.defaults ?? {})) {
		const header = headerOf(target);
		if (header && value !== '') {
			defaults.set(header, value);
			if (!groups.has(header)) groups.set(header, []);
		}
	}
	photos = [...new Set(photos)];
	if (!groups.size && !photos.length) throw new AdminError('Не співставлено жодної колонки — вкажіть, у які поля записувати дані');

	const headers = [...groups.keys()];
	const hasMainImage = groups.has('Головне фото');
	if (photos.length) {
		if (!hasMainImage) headers.push('Головне фото');
		if (!groups.has('Додаткові фото')) headers.push('Додаткові фото');
	}

	const rows = table.rows.map(row => {
		const cells = [...groups].map(([header, indexes]) => {
			const isAttribute = header.startsWith(ATTRIBUTE_PREFIX);
			// Кілька значень характеристики (повторені <param>) — через кому, як у формі товару
			const values = indexes
				.map(index => (row.cells[index] ?? '').trim())
				.filter(Boolean)
				.map(value => (isAttribute ? splitMulti(value).join(', ') : value));
			let value = isAttribute ? [...new Set(values)].join(', ') : listFields.has(header) ? values.join(MULTI_SEPARATOR) : (values[0] ?? '');
			if (value === '' && defaults.has(header)) value = defaults.get(header)!;
			return value;
		});
		if (photos.length && products) {
			const list = [...new Set(photos.flatMap(index => splitMulti(row.cells[index] ?? '')))];
			const additionalIndex = headers.indexOf('Додаткові фото');
			if (!hasMainImage) cells.push(list[0] ?? '');
			const extra = hasMainImage ? list : list.slice(1);
			if (additionalIndex < cells.length) {
				cells[additionalIndex] = [...new Set([...splitMulti(cells[additionalIndex] ?? ''), ...extra])].join(MULTI_SEPARATOR);
			} else cells.push(extra.join(MULTI_SEPARATOR));
		}
		return { line: row.line, cells, skip: row.skip, remove: row.remove };
	});
	return { headers, rows };
};
