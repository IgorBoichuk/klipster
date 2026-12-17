/**
 * Читання й запис таблиць у XLSX, CSV, XML і JSON (також із архівів ZIP / GZ).
 * Усередині дані — рядки «назва колонки → текст»; кілька значень в одній клітинці розділяються « | ».
 */
import { PassThrough } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import { AdminError } from '../adminAuth';
import type { ReadSettings } from '@/types/importExport';

export type FileFormat = 'xlsx' | 'csv' | 'xml' | 'json';
export const FILE_FORMATS: FileFormat[] = ['xlsx', 'csv', 'xml', 'json'];

export const MULTI_SEPARATOR = ' | ';
export const splitMulti = (value: string) =>
	value
		.split(/\s*\|\s*|\r?\n/)
		.map(item => item.trim())
		.filter(Boolean);

export interface TableRow {
	line: number; // номер рядка у файлі (для звіту)
	cells: string[];
	skip?: string; // рядок пропускається функцією (причина)
	remove?: 'disable' | 'zero' | 'delete'; // товар вимикається / обнуляється / видаляється функцією
}

export interface Table {
	headers: string[];
	rows: TableRow[];
}

/** Структура XML: як колонки таблиці перетворюються на елементи */
export interface XmlLayout {
	root: string; // products
	item: string; // product
	fields: Array<{ header: string; tag: string; list?: string }>; // list — елемент значення списку: <images><image>
	attributes?: { tag: string; item: string; prefix: string }; // <attributes><attribute name="…">…</attribute>
}

// ---------- визначення формату ----------

export const detectFormat = (name: string, data: Buffer): FileFormat => {
	const extension = name.toLowerCase().split('.').pop() ?? '';
	if (extension === 'xlsx' || (data[0] === 0x50 && data[1] === 0x4b)) return 'xlsx'; // ZIP: «PK»
	if (extension === 'xml' || extension === 'yml') return 'xml';
	if (extension === 'json') return 'json';
	if (extension === 'csv' || extension === 'txt' || extension === 'tsv') return 'csv';
	const head = data.subarray(0, 200).toString('utf8').trimStart().replace(/^﻿/, '');
	return head.startsWith('<') ? 'xml' : head.startsWith('{') || head.startsWith('[') ? 'json' : 'csv';
};

const DATA_EXTENSIONS = /\.(xlsx|csv|txt|tsv|xml|yml|json)$/i;

/**
 * Архіви: .gz розпаковується, із .zip береться найбільший файл з даними.
 * XLSX — теж ZIP, тому його розпізнаємо за вмістом (xl/workbook.xml) і не розпаковуємо.
 */
export const unpack = async (data: Buffer, fileName: string): Promise<{ data: Buffer; fileName: string }> => {
	if (data[0] === 0x1f && data[1] === 0x8b) {
		let unpacked: Buffer;
		try {
			unpacked = gunzipSync(data, { maxOutputLength: 200 * 1024 * 1024 });
		} catch {
			throw new AdminError('Не вдалося розпакувати GZ-архів (або він більший за 200 МБ)');
		}
		return unpack(unpacked, fileName.replace(/\.t?gz$/i, '') || 'file');
	}
	if (data[0] !== 0x50 || data[1] !== 0x4b) return { data, fileName };
	let zip: JSZip;
	try {
		zip = await JSZip.loadAsync(data);
	} catch {
		return { data, fileName }; // пошкоджений ZIP — нехай читач XLSX скаже, що не так
	}
	if (zip.file('xl/workbook.xml')) return { data, fileName: /\.xlsx$/i.test(fileName) ? fileName : `${fileName}.xlsx` };
	const entries = Object.values(zip.files).filter(entry => !entry.dir && DATA_EXTENSIONS.test(entry.name) && !entry.name.startsWith('__MACOSX'));
	if (!entries.length) throw new AdminError('В архіві немає файлів XLSX, CSV, XML чи JSON');
	const sizes = await Promise.all(entries.map(async entry => ({ entry, data: await entry.async('nodebuffer') })));
	const largest = sizes.sort((a, b) => b.data.length - a.data.length)[0];
	if (largest.data.length > 200 * 1024 * 1024) throw new AdminError('Файл в архіві завеликий (максимум 200 МБ)');
	return { data: largest.data, fileName: largest.entry.name.split('/').pop() || largest.entry.name };
};

// ---------- CSV ----------

/**
 * Кодування: «auto» — UTF-8 (з BOM або без), UTF-16 за BOM, а файли з Excel у Windows-1251 розпізнаються за «битими» символами
 */
const decodeText = (data: Buffer, encoding: ReadSettings['encoding'] = 'auto'): { text: string; encoding: string } => {
	if (encoding !== 'auto') {
		try {
			return { text: new TextDecoder(encoding).decode(data).replace(/^﻿/, ''), encoding };
		} catch {
			throw new AdminError(`Кодування ${encoding} не підтримується`);
		}
	}
	if (data[0] === 0xff && data[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(data).replace(/^﻿/, ''), encoding: 'utf-16le' };
	if (data[0] === 0xfe && data[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(data).replace(/^﻿/, ''), encoding: 'utf-16be' };
	const utf8 = new TextDecoder('utf-8').decode(data);
	const broken = (utf8.match(/�/g) ?? []).length;
	if (broken > 0 && broken > utf8.length / 1000) return { text: new TextDecoder('windows-1251').decode(data), encoding: 'windows-1251' };
	return { text: utf8.replace(/^﻿/, ''), encoding: 'utf-8' };
};

const detectDelimiter = (text: string) => {
	const firstLine = text.slice(0, text.search(/\r?\n/) >>> 0 || text.length);
	const counts = [';', ',', '\t', '|'].map(delimiter => ({ delimiter, count: firstLine.split(delimiter).length }));
	return counts.sort((a, b) => b.count - a.count)[0].delimiter;
};

/** Без рядка заголовків колонки називаються «Колонка 1», «Колонка 2»… */
const numberedHeaders = (rows: Table['rows']) =>
	Array.from({ length: rows.reduce((max, row) => Math.max(max, row.cells.length), 0) }, (_, index) => `Колонка ${index + 1}`);

/** RFC 4180: лапки, подвоєні лапки, переноси рядків у клітинках */
const parseCsv = (text: string, settings: Partial<ReadSettings>): Table & { delimiter: string } => {
	const delimiter = !settings.delimiter || settings.delimiter === 'auto' ? detectDelimiter(text) : settings.delimiter;
	const quote = settings.quote || '"';
	const records: Array<{ line: number; cells: string[] }> = [];
	let cells: string[] = [];
	let cell = '';
	let quoted = false;
	let line = 1;
	let recordLine = 1;

	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (quoted) {
			if (char === quote) {
				if (text[i + 1] === quote) {
					cell += quote;
					i++;
				} else quoted = false;
			} else {
				if (char === '\n') line++;
				cell += char;
			}
			continue;
		}
		if (char === quote && cell === '') quoted = true;
		else if (char === delimiter) {
			cells.push(cell);
			cell = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[i + 1] === '\n') i++;
			cells.push(cell);
			records.push({ line: recordLine, cells });
			cells = [];
			cell = '';
			line++;
			recordLine = line;
		} else cell += char;
	}
	if (cell !== '' || cells.length) {
		cells.push(cell);
		records.push({ line: recordLine, cells });
	}

	const filled = records.filter(record => record.cells.some(value => value.trim() !== ''));
	if (!filled.length) throw new AdminError('Файл порожній');
	if (settings.headerRow === false) return { headers: numberedHeaders(filled), rows: filled, delimiter };
	const [header, ...rows] = filled;
	return { headers: header.cells.map(value => value.trim()), rows, delimiter };
};

const csvCell = (value: string, delimiter: string) => (value.includes(delimiter) || /["\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** CSV для Excel: UTF-8 з BOM і крапка з комою як роздільник (типово) */
const writeCsv = (headers: string[], rows: string[][], delimiter = ';', header = true) =>
	Buffer.from(
		`﻿${(header ? [headers, ...rows] : rows).map(row => row.map(value => csvCell(value, delimiter)).join(delimiter)).join('\r\n')}\r\n`,
		'utf8'
	);

// ---------- XLSX ----------

const cellText = (cell: ExcelJS.Cell): string => {
	const value = cell.value as ExcelJS.CellValue;
	if (value === null || value === undefined) return '';
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (value instanceof Date) return value.toISOString().slice(0, 10);
	if (typeof value === 'object') {
		if ('richText' in value) return value.richText.map(part => part.text).join('');
		if ('text' in value && typeof value.text === 'string') return value.text; // посилання
		if ('result' in value) return value.result === undefined || value.result === null ? '' : String(value.result); // формула
		if ('error' in value) return '';
	}
	return cell.text ?? '';
};

/**
 * Читання аркуша (типово першого). Потоковий читач ExcelJS ламає кирилицю на межах блоків,
 * тому файл читається цілком — порожні клітинки у XLSX не зберігаються, тож пам'яті вистачає.
 */
const parseXlsx = async (data: Buffer, settings: Partial<ReadSettings>): Promise<Table & { sheets: string[] }> => {
	const workbook = new ExcelJS.Workbook();
	try {
		await workbook.xlsx.load(data as unknown as ExcelJS.Buffer);
	} catch {
		throw new AdminError('Не вдалося прочитати XLSX-файл');
	}
	const sheets = workbook.worksheets.map(item => item.name);
	const sheet = (settings.sheet && workbook.worksheets.find(item => item.name === settings.sheet)) || workbook.worksheets[0];
	if (!sheet) throw new AdminError('У файлі немає аркушів');

	const withHeader = settings.headerRow !== false;
	const headerRow = sheet.getRow(1);
	const width = withHeader ? headerRow.cellCount : sheet.columnCount;
	const headers = withHeader
		? Array.from({ length: width }, (_, index) => cellText(headerRow.getCell(index + 1)).trim())
		: Array.from({ length: width }, (_, index) => `Колонка ${index + 1}`);
	if (!headers.some(Boolean)) throw new AdminError('Аркуш порожній');
	const rows: Table['rows'] = [];
	sheet.eachRow((row, rowNumber) => {
		if (withHeader && rowNumber === 1) return;
		const cells = Array.from({ length: headers.length }, (_, index) => cellText(row.getCell(index + 1)));
		if (cells.some(value => value.trim() !== '')) rows.push({ line: rowNumber, cells });
	});
	return { headers, rows, sheets };
};

/** Потоковий запис: рядки одразу стискаються в ZIP; порожні клітинки не створюються */
const writeXlsx = async (sheetName: string, headers: string[], rows: string[][], numeric: Set<string>) => {
	const output = new PassThrough();
	const chunks: Buffer[] = [];
	output.on('data', (chunk: Buffer) => chunks.push(chunk));
	const finished = new Promise<void>((resolve, reject) => {
		output.on('end', resolve);
		output.on('error', reject);
	});

	const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true, useSharedStrings: false });
	const sheet = workbook.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
	sheet.columns = headers.map(header => ({ width: Math.min(60, Math.max(10, header.length + 2)) }));
	sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
	const headerRow = sheet.addRow(headers);
	headerRow.font = { bold: true };
	headerRow.commit();

	const numericIndexes = headers.map(header => numeric.has(header));
	for (const row of rows) {
		const values: Array<string | number | null> = row.map((value, index) =>
			value === '' ? null : numericIndexes[index] && Number.isFinite(Number(value)) ? Number(value) : value
		);
		sheet.addRow(values).commit();
	}
	sheet.commit();
	await workbook.commit();
	await finished;
	return Buffer.concat(chunks);
};

// ---------- XML ----------

type XmlNode = string | { [key: string]: XmlNode[] | string };

/**
 * Довільний XML (прайс постачальника, YML, наш експорт). Повторюваний елемент товару знаходиться сам
 * (або задається шляхом), а кожен товар розкладається на колонки:
 * «price», «vendorCode», «picture» (кілька — через « | »), «@id» (атрибут), «param[Колір]» (елементи з name), «images/image».
 */
const parseXml = (text: string, itemPath?: string): XmlTable => {
	const parser = new XMLParser({
		ignoreAttributes: false,
		attributeNamePrefix: '@_',
		textNodeName: '#text',
		parseTagValue: false,
		parseAttributeValue: false,
		trimValues: true,
		processEntities: true,
		htmlEntities: false,
		isArray: (_name, _jpath, _isLeaf, isAttribute) => !isAttribute,
	});
	let document: Record<string, XmlNode[]>;
	try {
		document = parser.parse(text);
	} catch {
		throw new AdminError('Не вдалося прочитати XML-файл');
	}

	const isElementKey = (key: string) => !key.startsWith('@_') && key !== '#text' && key !== '?xml';
	const childKeys = (node: XmlNode) => (typeof node === 'object' ? Object.keys(node).filter(isElementKey) : []);

	// Кандидати в «елемент товару»: елементи з вкладеними елементами, що повторюються найчастіше
	const counts = new Map<string, number>();
	const walk = (node: XmlNode, path: string) => {
		for (const key of childKeys(node)) {
			const children = (node as Record<string, XmlNode[]>)[key];
			const childPath = path ? `${path}/${key}` : key;
			for (const child of children) {
				if (childKeys(child).length) counts.set(childPath, (counts.get(childPath) ?? 0) + 1);
				walk(child, childPath);
			}
		}
	};
	walk(document as unknown as XmlNode, '');
	const candidates = [...counts]
		.map(([path, count]) => ({ path, count }))
		.sort((a, b) => b.count - a.count || a.path.split('/').length - b.path.split('/').length);
	const chosen = itemPath && counts.has(itemPath) ? itemPath : candidates[0]?.path;
	if (!chosen) throw new AdminError('У XML не знайдено повторюваних елементів з товарами');

	const items: XmlNode[] = [];
	const collect = (node: XmlNode, parts: string[]) => {
		const [head, ...rest] = parts;
		for (const child of ((node as Record<string, XmlNode[]>)[head] ?? []) as XmlNode[]) {
			if (rest.length) collect(child, rest);
			else items.push(child);
		}
	};
	collect(document as unknown as XmlNode, chosen.split('/'));

	const headers: string[] = [];
	const columnIndex = new Map<string, number>();
	const textOf = (node: XmlNode | undefined): string =>
		node === undefined ? '' : typeof node === 'string' ? node : String((node as Record<string, unknown>)['#text'] ?? '');

	const flatten = (node: XmlNode, prefix: string, out: Map<string, string[]>) => {
		const push = (column: string, value: string) => {
			if (!columnIndex.has(column)) {
				columnIndex.set(column, headers.length);
				headers.push(column);
			}
			const trimmed = value.trim();
			if (!trimmed) return;
			const list = out.get(column) ?? [];
			if (!list.includes(trimmed)) list.push(trimmed);
			out.set(column, list);
		};
		if (typeof node === 'string') {
			push(prefix.replace(/\/$/, '') || 'текст', node);
			return;
		}
		for (const [key, value] of Object.entries(node)) {
			if (key.startsWith('@_')) push(`${prefix}@${key.slice(2)}`, String(value));
			else if (key === '#text') push(prefix.replace(/\/$/, '') || 'текст', String(value));
		}
		for (const key of childKeys(node)) {
			for (const child of (node as Record<string, XmlNode[]>)[key]) {
				if (childKeys(child).length) {
					flatten(child, `${prefix}${key}/`, out);
					continue;
				}
				// Лист: <price>10</price>, <param name="Колір">Чорний</param>, <picture>…</picture>
				const name = typeof child === 'object' ? (child as Record<string, unknown>)['@_name'] : undefined;
				const column = name !== undefined ? `${prefix}${key}[${String(name).trim()}]` : `${prefix}${key}`;
				push(column, textOf(child));
				if (typeof child === 'object') {
					for (const [attribute, value] of Object.entries(child)) {
						if (attribute.startsWith('@_') && attribute !== '@_name') push(`${column}@${attribute.slice(2)}`, String(value));
					}
				}
			}
		}
	};

	const flattened = items.map(item => {
		const out = new Map<string, string[]>();
		flatten(item, '', out);
		return out;
	});
	const rows = flattened.map((out, index) => ({
		line: index + 1,
		cells: headers.map(header => (out.get(header) ?? []).join(MULTI_SEPARATOR)),
	}));
	return { headers, rows, xml: { itemPath: chosen, candidates: candidates.slice(0, 10) } };
};

const writeXml = (layout: XmlLayout, headers: string[], rows: string[][]) => {
	const fieldIndex = layout.fields.map(field => ({ field, index: headers.indexOf(field.header) })).filter(item => item.index >= 0);
	const attributeColumns = layout.attributes
		? headers
				.map((header, index) => ({ header, index }))
				.filter(item => item.header.startsWith(layout.attributes!.prefix))
				.map(item => {
					const match = /^(.*?)(?:\s*\[(\d+)\])?$/.exec(item.header.slice(layout.attributes!.prefix.length))!;
					return { index: item.index, name: match[1], id: match[2] };
				})
		: [];

	const items = rows.map(row => {
		const element: Record<string, unknown> = {};
		for (const { field, index } of fieldIndex) {
			const value = row[index] ?? '';
			if (field.list) {
				const values = splitMulti(value);
				if (values.length) element[field.tag] = { [field.list]: values };
			} else element[field.tag] = value;
		}
		if (layout.attributes) {
			const values = attributeColumns
				.filter(column => (row[column.index] ?? '') !== '')
				// Однакові назви характеристик розрізняються id у назві: name="Тип [17]"
				.map(column => ({ '@_name': column.id ? `${column.name} [${column.id}]` : column.name, '#text': row[column.index] }));
			if (values.length) element[layout.attributes.tag] = { [layout.attributes.item]: values };
		}
		return element;
	});

	const builder = new XMLBuilder({
		ignoreAttributes: false,
		attributeNamePrefix: '@_',
		textNodeName: '#text',
		format: true,
		suppressEmptyNode: true,
	});
	return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n${builder.build({ [layout.root]: { [layout.item]: items } })}`, 'utf8');
};

// ---------- JSON ----------

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
const isObject = (value: Json): value is { [key: string]: Json } => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * JSON: масив об’єктів (товарів) знаходиться сам — найбільший — або задається шляхом («data/items»).
 * Вкладені об’єкти стають колонками «price/value», масиви значень — списком через « | ».
 */
const parseJson = (text: string, itemPath?: string): XmlTable => {
	let document: Json;
	try {
		document = JSON.parse(text);
	} catch {
		throw new AdminError('Не вдалося прочитати JSON-файл');
	}
	const candidates = new Map<string, number>();
	const walk = (node: Json, path: string) => {
		if (Array.isArray(node)) {
			const objects = node.filter(isObject);
			if (objects.length) candidates.set(path || '(корінь)', objects.length);
			objects.slice(0, 50).forEach(item => walk(item, path));
		} else if (isObject(node)) {
			for (const [key, value] of Object.entries(node)) walk(value, path ? `${path}/${key}` : key);
		}
	};
	walk(document, '');
	const list = [...candidates].map(([path, count]) => ({ path, count })).sort((a, b) => b.count - a.count);
	const normalized = (itemPath ?? '').replace(/[.]/g, '/').replace(/^\/+|\/+$/g, '');
	const chosen = normalized && candidates.has(normalized) ? normalized : list[0]?.path;
	if (!chosen) throw new AdminError('У JSON не знайдено масиву з товарами');

	let items: Json[] = [];
	const collect = (node: Json, parts: string[]) => {
		if (!parts.length) {
			if (Array.isArray(node)) items.push(...node.filter(isObject));
			return;
		}
		if (Array.isArray(node)) node.forEach(item => collect(item, parts));
		else if (isObject(node) && node[parts[0]] !== undefined) collect(node[parts[0]], parts.slice(1));
	};
	collect(document, chosen === '(корінь)' ? [] : chosen.split('/'));
	items = items.filter(isObject);

	const headers: string[] = [];
	const seen = new Set<string>();
	const flatten = (node: Json, prefix: string, out: Map<string, string[]>) => {
		const push = (column: string, value: string) => {
			if (!seen.has(column)) {
				seen.add(column);
				headers.push(column);
			}
			const trimmed = value.trim();
			if (!trimmed) return;
			const values = out.get(column) ?? [];
			if (!values.includes(trimmed)) values.push(trimmed);
			out.set(column, values);
		};
		if (Array.isArray(node)) node.forEach(item => flatten(item, prefix, out));
		else if (isObject(node)) {
			// {"name": "Колір", "value": "Чорний"} — як <param name="Колір">
			if (typeof node.name === 'string' && node.value !== undefined && !isObject(node.value) && Object.keys(node).length <= 3) {
				push(`${prefix || 'param'}[${node.name.trim()}]`, String(node.value ?? ''));
				return;
			}
			for (const [key, value] of Object.entries(node)) flatten(value, prefix ? `${prefix}/${key}` : key, out);
		} else push(prefix || 'значення', node === null ? '' : String(node));
	};
	const flattened = items.map(item => {
		const out = new Map<string, string[]>();
		flatten(item, '', out);
		return out;
	});
	return {
		headers,
		rows: flattened.map((out, index) => ({ line: index + 1, cells: headers.map(header => (out.get(header) ?? []).join(MULTI_SEPARATOR)) })),
		xml: { itemPath: chosen, candidates: list.slice(0, 10) },
	};
};

const writeJson = (headers: string[], rows: string[][], listHeaders: Set<string>) =>
	Buffer.from(
		JSON.stringify(
			rows.map(row =>
				Object.fromEntries(headers.map((header, index) => [header, listHeaders.has(header) ? splitMulti(row[index] ?? '') : (row[index] ?? '')]))
			),
			null,
			1
		),
		'utf8'
	);

// ---------- спільне ----------

export interface XmlTable extends Table {
	xml?: { itemPath: string; candidates: Array<{ path: string; count: number }> };
	sheets?: string[];
	encoding?: string;
	delimiter?: string;
}

export const readTable = async (data: Buffer, format: FileFormat, settings: Partial<ReadSettings> = {}): Promise<XmlTable> => {
	if (format === 'xlsx') return parseXlsx(data, settings);
	const { text, encoding } = decodeText(data, settings.encoding);
	if (format === 'xml') return { ...parseXml(text, settings.itemPath || undefined), encoding };
	if (format === 'json') return { ...parseJson(text, settings.itemPath || undefined), encoding };
	return { ...parseCsv(text, settings), encoding };
};

export interface WriteOptions {
	sheetName: string;
	layout: XmlLayout;
	numeric: Set<string>;
	delimiter?: string;
	header?: boolean;
}

export const writeTable = async (format: FileFormat, options: WriteOptions, headers: string[], rows: string[][]): Promise<Buffer> => {
	if (format === 'xlsx') return writeXlsx(options.sheetName, headers, rows, options.numeric);
	if (format === 'xml') return writeXml(options.layout, headers, rows);
	if (format === 'json') {
		const lists = new Set(options.layout.fields.filter(field => field.list).map(field => field.header));
		return writeJson(headers, rows, lists);
	}
	return writeCsv(headers, rows, options.delimiter, options.header !== false);
};

export const CONTENT_TYPES: Record<FileFormat | 'yml', string> = {
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	csv: 'text/csv; charset=utf-8',
	xml: 'application/xml; charset=utf-8',
	json: 'application/json; charset=utf-8',
	yml: 'application/xml; charset=utf-8',
};

/** «1», «так», «yes», «true», «+» → true; «0», «ні», «no», «false», «-» → false */
export const parseBool = (value: string, field: string): boolean => {
	const text = value.trim().toLowerCase();
	if (['1', 'так', 'yes', 'true', '+', 'y', 'да', 'on'].includes(text)) return true;
	if (['0', 'ні', 'no', 'false', '-', 'n', 'нет', 'off'].includes(text)) return false;
	throw new AdminError(`«${field}»: очікується 1 або 0`);
};
