/**
 * Джерело імпорту: файл з комп’ютера або посилання (прайс постачальника).
 * Файл тримається в пам’яті під токеном, поки налаштовується співставлення, перевіряється й записується.
 * Співставлення перетворює колонки файлу на поля бази; неспівставлені колонки не імпортуються.
 */
import { randomUUID } from 'node:crypto';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeText } from '../html';
import { LANGUAGE_ID, toNumber } from '../admin/common';
import { detectFormat, MULTI_SEPARATOR, readTable, splitMulti, type FileFormat, type Table, type XmlTable } from './format';
import { ATTRIBUTE_PREFIX, PRODUCT_COLUMNS } from './products';
import { CATEGORY_COLUMNS } from './categories';
import { fetchPublic } from '../net';
import type { ColumnMapping, ImportEntity, SourceColumn, SourceInfo, TargetOption } from '@/types/importExport';

export const MAX_SOURCE_BYTES = 120 * 1024 * 1024;

// ---------- тимчасове сховище файлів ----------

interface StoredSource {
	data: Buffer;
	fileName: string;
	format: FileFormat;
	createdAt: number;
}

const TTL = 2 * 60 * 60 * 1000;
const MAX_STORED = 4;
const store = globalThis as unknown as { klipImportSources?: Map<string, StoredSource> };
const sources = (store.klipImportSources ??= new Map());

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

export const storeUpload = (data: Buffer, fileName: string) => {
	if (!data.length) throw new AdminError('Файл порожній');
	return remember({ data, fileName, format: detectFormat(fileName, data), createdAt: Date.now() });
};

// ---------- завантаження за посиланням ----------

export const storeUrl = async (raw: string) => {
	const { data, url } = await fetchPublic(raw, { maxBytes: MAX_SOURCE_BYTES, timeoutMs: 120_000, what: 'Файл' });
	let fileName = url.pathname.split('/').pop() || url.hostname;
	try {
		fileName = decodeURIComponent(fileName);
	} catch {
		// лишаємо як є
	}
	return storeUpload(data, fileName || 'file');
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
		FROM oc_attribute a
		LEFT JOIN oc_attribute_description ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
		LEFT JOIN oc_attribute_group_description agd ON agd.attribute_group_id = a.attribute_group_id AND agd.language_id = ${LANGUAGE_ID}`;
	return rows
		.map(row => ({ id: toNumber(row.id), name: decodeText(row.name ?? '') || `Характеристика ${row.id}`, group: decodeText(row.groupName ?? '') }))
		.sort((a, b) => a.name.localeCompare(b.name, 'uk'));
};

// «Фото (перше — головне)»: одна колонка з кількома фото заповнює головне й додаткові
const PHOTOS_TARGET = 'f:photos';

const targetsFor = (entity: ImportEntity, attributes: AttributeRef[]): TargetOption[] => {
	if (entity === 'categories') {
		return CATEGORY_COLUMNS.filter(column => !column.exportOnly).map(column => ({ value: `f:${column.key}`, label: column.label, group: 'Поля категорії' }));
	}
	const duplicates = new Set(attributes.filter((item, index, list) => list.findIndex(other => other.name.toLowerCase() === item.name.toLowerCase()) !== index).map(item => item.name.toLowerCase()));
	return [
		...PRODUCT_COLUMNS.filter(column => !column.exportOnly).map(column => ({ value: `f:${column.key}`, label: column.label, group: 'Поля товару' })),
		{ value: PHOTOS_TARGET, label: 'Фото (перше — головне, решта — додаткові)', group: 'Поля товару' },
		...attributes.map(item => ({
			value: `a:${item.id}`,
			label: `${item.name}${duplicates.has(item.name.toLowerCase()) ? ` (${item.group || 'без групи'}, id ${item.id})` : ''}`,
			group: 'Характеристики',
		})),
	];
};

// Поширені назви колонок у прайсах і YML
const SYNONYMS: Record<string, string> = {
	sku: 'sku', 'артикул': 'sku', vendorcode: 'sku', article: 'sku', 'код': 'sku', 'артикул товару': 'sku',
	name: 'name', 'назва': 'name', 'найменування': 'name', 'название': 'name', 'наименование': 'name', title: 'name',
	price: 'price', 'ціна': 'price', 'цена': 'price', 'ціна, грн': 'price', 'роздрібна ціна': 'price',
	quantity: 'quantity', 'кількість': 'quantity', 'количество': 'quantity', qty: 'quantity', stock: 'quantity', 'залишок': 'quantity', 'остаток': 'quantity', quantity_in_stock: 'quantity', stock_quantity: 'quantity',
	vendor: 'manufacturer', brand: 'manufacturer', 'бренд': 'manufacturer', 'виробник': 'manufacturer', 'производитель': 'manufacturer', manufacturer: 'manufacturer',
	description: 'description', 'опис': 'description', 'описание': 'description',
	model: 'model', 'модель': 'model',
	picture: 'photos', pictures: 'photos', 'фото': 'photos', 'зображення': 'photos', images: 'photos', image: 'image',
	'категорії': 'categories', categories: 'categories', 'categories/category': 'categories', 'images/image': 'images',
};

const normalizeHeader = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** Автоматичне співставлення за назвами колонок; невпевнені колонки лишаються неспівставленими */
const suggestMapping = (entity: ImportEntity, columns: SourceColumn[], attributes: AttributeRef[]): ColumnMapping => {
	const fields = entity === 'products' ? PRODUCT_COLUMNS : CATEGORY_COLUMNS;
	const byLabel = new Map<string, string>();
	for (const column of fields.filter(item => !item.exportOnly)) {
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
		if (!target && entity === 'products') {
			// «Характеристика: Колір [25]», «attributes/attribute[Колір]», «param[Колір]»
			const attribute =
				/^(?:характеристика|attr|attribute)\s*:\s*(.+?)(?:\s*\[(\d+)\])?$/i.exec(column.trim()) ??
				/(?:^|\/)(?:attribute|param|характеристика)\[(.+?)(?:\s*\[(\d+)\])?\]$/i.exec(column.trim());
			if (attribute) {
				const name = attribute[1].trim();
				const explicitId = attribute[2] ? Number(attribute[2]) : null;
				const ids = attributesByName.get(name.toLowerCase()) ?? [];
				if (explicitId && attributes.some(item => item.id === explicitId)) target = `a:${explicitId}`;
				else if (ids.length === 1) target = `a:${ids[0]}`;
				else if (!ids.length && /^(?:характеристика|attr|attribute)\s*:/i.test(column.trim())) target = `n:${name}`;
			} else {
				const leaf = header.split('/').pop()!.replace(/^@/, '');
				const synonym = SYNONYMS[header] ?? (header.includes('@') ? undefined : SYNONYMS[leaf]);
				if (synonym) target = synonym === 'photos' ? PHOTOS_TARGET : `f:${synonym}`;
			}
		}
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

const readSourceTable = async (token: string, xmlItemPath?: string): Promise<{ source: StoredSource; table: XmlTable }> => {
	const source = getSource(token);
	const table = await readTable(source.data, source.format, xmlItemPath);
	if (!table.rows.length) throw new AdminError('У файлі немає рядків з даними');
	if (table.rows.length > 100_000) throw new AdminError('Забагато рядків (максимум 100 000)');
	return { source, table };
};

export const analyzeSource = async (token: string, entity: ImportEntity, xmlItemPath?: string): Promise<SourceInfo> => {
	const [{ source, table }, attributes] = await Promise.all([readSourceTable(token, xmlItemPath), entity === 'products' ? loadAttributes() : Promise.resolve([])]);
	const columns: SourceColumn[] = table.headers.map((name, index) => {
		const samples: string[] = [];
		let filled = 0;
		for (const row of table.rows) {
			const value = (row.cells[index] ?? '').trim();
			if (!value) continue;
			filled++;
			if (samples.length < 3 && !samples.includes(value)) samples.push(value.length > 120 ? `${value.slice(0, 120)}…` : value);
		}
		return { name: name || `Колонка ${index + 1}`, samples, filled };
	});
	return {
		token,
		fileName: source.fileName,
		format: source.format,
		size: source.data.length,
		rows: table.rows.length,
		columns,
		xml: table.xml,
		suggested: suggestMapping(entity, columns, attributes),
		targets: targetsFor(entity, attributes),
	};
};

// ---------- перетворення за співставленням ----------

/**
 * Таблиця з колонками файлу → таблиця з колонками бази («Ціна», «Характеристика: Колір [25]»).
 * Кілька колонок в одне поле: для списків (категорії, фото, характеристики) значення об’єднуються, для решти — перше непорожнє.
 */
export const mapSource = async (token: string, entity: ImportEntity, mapping: ColumnMapping, xmlItemPath?: string): Promise<Table> => {
	const [{ table }, attributes] = await Promise.all([readSourceTable(token, xmlItemPath), entity === 'products' ? loadAttributes() : Promise.resolve([])]);
	const fields = entity === 'products' ? PRODUCT_COLUMNS : CATEGORY_COLUMNS;
	const labelOf = new Map<string, string>(fields.map(column => [`f:${column.key}`, column.label]));
	const listFields = new Set(['Категорії', 'Додаткові фото']);
	const attributeById = new Map(attributes.map(item => [item.id, item]));

	const headerIndex = new Map(table.headers.map((name, index) => [name || `Колонка ${index + 1}`, index]));
	const groups = new Map<string, number[]>(); // цільовий заголовок → колонки файлу
	let photos: number[] = [];
	for (const [column, target] of Object.entries(mapping)) {
		const index = headerIndex.get(column);
		if (index === undefined || !target) continue;
		let header: string | undefined;
		if (target === PHOTOS_TARGET && entity === 'products') {
			photos.push(index);
			continue;
		}
		if (target.startsWith('f:')) header = labelOf.get(target);
		else if (target.startsWith('a:')) {
			const attribute = attributeById.get(Number(target.slice(2)));
			if (attribute) header = `${ATTRIBUTE_PREFIX}${attribute.name} [${attribute.id}]`;
		} else if (target.startsWith('n:') && target.length > 2) header = `${ATTRIBUTE_PREFIX}${target.slice(2).trim().slice(0, 64)}`;
		if (!header) continue;
		groups.set(header, [...(groups.get(header) ?? []), index]);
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
			if (isAttribute) return [...new Set(values)].join(', ');
			return listFields.has(header) ? values.join(MULTI_SEPARATOR) : values[0] ?? '';
		});
		if (photos.length) {
			const list = [...new Set(photos.flatMap(index => splitMulti(row.cells[index] ?? '')))];
			const additionalIndex = headers.indexOf('Додаткові фото');
			if (!hasMainImage) cells.push(list[0] ?? '');
			const extra = hasMainImage ? list : list.slice(1);
			if (additionalIndex < cells.length) {
				cells[additionalIndex] = [...new Set([...splitMulti(cells[additionalIndex] ?? ''), ...extra])].join(MULTI_SEPARATOR);
			} else cells.push(extra.join(MULTI_SEPARATOR));
		}
		return { line: row.line, cells };
	});
	return { headers, rows };
};
