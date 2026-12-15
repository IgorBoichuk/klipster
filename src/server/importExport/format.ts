/**
 * Читання й запис таблиць у XLSX, CSV і XML.
 * Усередині дані — рядки «назва колонки → текст»; кілька значень в одній клітинці розділяються « | ».
 */
import { PassThrough } from 'node:stream';
import ExcelJS from 'exceljs';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import { AdminError } from '../adminAuth';

export type FileFormat = 'xlsx' | 'csv' | 'xml';
export const FILE_FORMATS: FileFormat[] = ['xlsx', 'csv', 'xml'];

export const MULTI_SEPARATOR = ' | ';
export const splitMulti = (value: string) =>
	value
		.split(/\s*\|\s*|\r?\n/)
		.map(item => item.trim())
		.filter(Boolean);

export interface Table {
	headers: string[];
	rows: Array<{ line: number; cells: string[] }>; // line — номер рядка у файлі (для звіту)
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
	if (extension === 'xml') return 'xml';
	if (extension === 'csv' || extension === 'txt') return 'csv';
	const head = data.subarray(0, 200).toString('utf8').trimStart().replace(/^﻿/, '');
	return head.startsWith('<') ? 'xml' : 'csv';
};

// ---------- CSV ----------

/** UTF-8 (з BOM або без); файли з Excel у Windows-1251 теж розпізнаються */
const decodeText = (data: Buffer) => {
	const utf8 = new TextDecoder('utf-8').decode(data);
	const broken = (utf8.match(/�/g) ?? []).length;
	const text = broken > 0 && broken > utf8.length / 1000 ? new TextDecoder('windows-1251').decode(data) : utf8;
	return text.replace(/^﻿/, '');
};

const detectDelimiter = (text: string) => {
	const firstLine = text.slice(0, text.search(/\r?\n/) >>> 0 || text.length);
	const counts = [';', ',', '\t'].map(delimiter => ({ delimiter, count: firstLine.split(delimiter).length }));
	return counts.sort((a, b) => b.count - a.count)[0].delimiter;
};

/** RFC 4180: лапки, подвоєні лапки, переноси рядків у клітинках */
const parseCsv = (text: string): Table => {
	const delimiter = detectDelimiter(text);
	const records: Array<{ line: number; cells: string[] }> = [];
	let cells: string[] = [];
	let cell = '';
	let quoted = false;
	let line = 1;
	let recordLine = 1;

	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (quoted) {
			if (char === '"') {
				if (text[i + 1] === '"') {
					cell += '"';
					i++;
				} else quoted = false;
			} else {
				if (char === '\n') line++;
				cell += char;
			}
			continue;
		}
		if (char === '"' && cell === '') quoted = true;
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

	const [header, ...rows] = records.filter(record => record.cells.some(value => value.trim() !== ''));
	if (!header) throw new AdminError('Файл порожній');
	return { headers: header.cells.map(value => value.trim()), rows };
};

const csvCell = (value: string) => (/[";\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** CSV для Excel: UTF-8 з BOM і крапка з комою як роздільник */
const writeCsv = (headers: string[], rows: string[][]) =>
	Buffer.from(`﻿${[headers, ...rows].map(row => row.map(csvCell).join(';')).join('\r\n')}\r\n`, 'utf8');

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
 * Читання першого аркуша. Потоковий читач ExcelJS ламає кирилицю на межах блоків,
 * тому файл читається цілком — порожні клітинки у XLSX не зберігаються, тож пам'яті вистачає.
 */
const parseXlsx = async (data: Buffer): Promise<Table> => {
	const workbook = new ExcelJS.Workbook();
	try {
		await workbook.xlsx.load(data as unknown as ExcelJS.Buffer);
	} catch {
		throw new AdminError('Не вдалося прочитати XLSX-файл');
	}
	const sheet = workbook.worksheets[0];
	if (!sheet) throw new AdminError('У файлі немає аркушів');

	const headerRow = sheet.getRow(1);
	const headers = Array.from({ length: headerRow.cellCount }, (_, index) => cellText(headerRow.getCell(index + 1)).trim());
	if (!headers.some(Boolean)) throw new AdminError('Файл порожній');
	const rows: Table['rows'] = [];
	sheet.eachRow((row, rowNumber) => {
		if (rowNumber === 1) return;
		const cells = Array.from({ length: headers.length }, (_, index) => cellText(row.getCell(index + 1)));
		if (cells.some(value => value.trim() !== '')) rows.push({ line: rowNumber, cells });
	});
	return { headers, rows };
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

	const builder = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', format: true, suppressEmptyNode: true });
	return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n${builder.build({ [layout.root]: { [layout.item]: items } })}`, 'utf8');
};

// ---------- спільне ----------

export interface XmlTable extends Table {
	xml?: { itemPath: string; candidates: Array<{ path: string; count: number }> };
}

export const readTable = async (data: Buffer, format: FileFormat, xmlItemPath?: string): Promise<XmlTable> => {
	if (format === 'xlsx') return parseXlsx(data);
	const text = decodeText(data);
	return format === 'xml' ? parseXml(text, xmlItemPath) : parseCsv(text);
};

export const writeTable = async (
	format: FileFormat,
	options: { sheetName: string; layout: XmlLayout; numeric: Set<string> },
	headers: string[],
	rows: string[][]
): Promise<Buffer> => {
	if (format === 'xlsx') return writeXlsx(options.sheetName, headers, rows, options.numeric);
	if (format === 'xml') return writeXml(options.layout, headers, rows);
	return writeCsv(headers, rows);
};

export const CONTENT_TYPES: Record<FileFormat, string> = {
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	csv: 'text/csv; charset=utf-8',
	xml: 'application/xml; charset=utf-8',
};

/** «1», «так», «yes», «true», «+» → true; «0», «ні», «no», «false», «-» → false */
export const parseBool = (value: string, field: string): boolean => {
	const text = value.trim().toLowerCase();
	if (['1', 'так', 'yes', 'true', '+', 'y', 'да', 'on'].includes(text)) return true;
	if (['0', 'ні', 'no', 'false', '-', 'n', 'нет', 'off'].includes(text)) return false;
	throw new AdminError(`«${field}»: очікується 1 або 0`);
};
