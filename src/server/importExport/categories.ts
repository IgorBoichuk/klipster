/**
 * Імпорт і експорт категорій: ті самі поля, що у формі категорії в адмінці.
 * Категорія задається шляхом «Розділ > Підкатегорія > Категорія»; зміна шляху (при пошуку за ID) перейменовує або переносить її.
 */
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeEntities, decodeText } from '../html';
import { invalidateCatalog } from '../catalog';
import { getCategoryForm, saveCategory } from '../admin/categories';
import { imagePath, int, LANGUAGE_ID, slugify, str, STORE_ID, toNumber, uniqueKeyword } from '../admin/common';
import { loadCategoryPaths, normalizePath, PATH_SEPARATOR } from './categoryPaths';
import { parseBool, type Table, type XmlLayout } from './format';
import { storeReport } from './report';
import type { ProgressReporter } from './products';
import type { ImportIssue, ImportOptions, ImportPreview, ReportRow } from '@/types/importExport';
import { T } from '@/server/tables';

export type CategoryField =
	| 'id'
	| 'path'
	| 'status'
	| 'sortOrder'
	| 'image'
	| 'description'
	| 'metaTitle'
	| 'metaDescription'
	| 'metaH1'
	| 'keyword'
	| 'indexable'
	| 'productCount'
	| 'url';

export const CATEGORY_COLUMNS: Array<{ key: CategoryField; label: string; exportOnly?: boolean; numeric?: boolean }> = [
	{ key: 'id', label: 'ID', numeric: true },
	{ key: 'path', label: 'Шлях' },
	{ key: 'status', label: 'Увімкнено', numeric: true },
	{ key: 'sortOrder', label: 'Порядок', numeric: true },
	{ key: 'image', label: 'Зображення' },
	{ key: 'description', label: 'Опис' },
	{ key: 'metaTitle', label: 'Meta title' },
	{ key: 'metaDescription', label: 'Meta description' },
	{ key: 'metaH1', label: 'H1' },
	{ key: 'keyword', label: 'SEO-адреса' },
	{ key: 'indexable', label: 'Індексувати', numeric: true },
	{ key: 'productCount', label: 'Товарів', exportOnly: true, numeric: true },
	{ key: 'url', label: 'Посилання на сайті', exportOnly: true },
];
const LABEL = Object.fromEntries(CATEGORY_COLUMNS.map(column => [column.key, column.label])) as Record<CategoryField, string>;

export const CATEGORY_XML: XmlLayout = {
	root: 'categories',
	item: 'category',
	fields: CATEGORY_COLUMNS.map(column => ({ header: column.label, tag: column.key })),
};
export const CATEGORY_NUMERIC_HEADERS = new Set(CATEGORY_COLUMNS.filter(column => column.numeric).map(column => column.label));

interface CategoryState {
	id: number;
	status: boolean;
	sortOrder: number;
	image: string;
	description: string;
	metaTitle: string;
	metaDescription: string;
	metaH1: string;
	keyword: string;
	indexable: boolean;
	productCount: number;
}

const loadCategoryStates = async (): Promise<Map<number, CategoryState>> => {
	const [rows, keywords] = await Promise.all([
		prisma.$queryRaw<
			Array<{
				id: number;
				status: number;
				sortOrder: number;
				image: string | null;
				description: string | null;
				metaTitle: string | null;
				metaDescription: string | null;
				metaH1: string | null;
				noindex: number;
				products: bigint;
			}>
		>`
			SELECT c.category_id AS id, c.status, c.sort_order AS sortOrder, c.image, cd.description, cd.meta_title AS metaTitle,
				cd.meta_description AS metaDescription, cd.meta_h1 AS metaH1, c.noindex,
				(SELECT COUNT(*) FROM ${T.product_to_category} pc WHERE pc.category_id = c.category_id) AS products
			FROM ${T.category} c
			LEFT JOIN ${T.category_description} cd ON cd.category_id = c.category_id AND cd.language_id = ${LANGUAGE_ID}`,
		prisma.$queryRaw<Array<{ query: string; keyword: string }>>`
			SELECT query, keyword FROM ${T.seo_url}
			WHERE store_id = ${STORE_ID} AND language_id = ${LANGUAGE_ID} AND query LIKE 'category_id=%'`,
	]);
	const keywordOf = new Map(keywords.map(row => [Number(row.query.slice('category_id='.length)), row.keyword]));
	return new Map(
		rows.map(row => [
			toNumber(row.id),
			{
				id: toNumber(row.id),
				status: Boolean(toNumber(row.status)),
				sortOrder: toNumber(row.sortOrder),
				image: row.image ?? '',
				description: decodeEntities(row.description ?? ''),
				metaTitle: decodeText(row.metaTitle ?? ''),
				metaDescription: decodeText(row.metaDescription ?? ''),
				metaH1: decodeText(row.metaH1 ?? ''),
				keyword: keywordOf.get(toNumber(row.id)) ?? '',
				indexable: toNumber(row.noindex) !== 0,
				productCount: toNumber(row.products),
			},
		])
	);
};

// ---------- експорт ----------

export const exportCategories = async (fields: string[] = []): Promise<{ headers: string[]; rows: string[][] }> => {
	const columns = fields.length
		? fields
				.map(key => CATEGORY_COLUMNS.find(column => column.key === key))
				.filter((column): column is (typeof CATEGORY_COLUMNS)[number] => Boolean(column))
		: CATEGORY_COLUMNS;
	const [states, paths] = await Promise.all([loadCategoryStates(), loadCategoryPaths()]);
	// Порядок — як у дереві: батьки перед дітьми, тож файл можна одразу імпортувати назад
	const ids = [...paths.pathOf.keys()];
	const rows = ids.map(id => {
		const state = states.get(id)!;
		const values: Record<CategoryField, string> = {
			id: String(id),
			path: paths.pathOf.get(id) ?? '',
			status: state.status ? '1' : '0',
			sortOrder: String(state.sortOrder),
			image: state.image,
			description: state.description,
			metaTitle: state.metaTitle,
			metaDescription: state.metaDescription,
			metaH1: state.metaH1,
			keyword: state.keyword,
			indexable: state.indexable ? '1' : '0',
			productCount: String(state.productCount),
			url: `/categories/${encodeURIComponent(paths.slugOf(id))}`,
		};
		return columns.map(column => values[column.key]);
	});
	return { headers: columns.map(column => column.label), rows };
};

// ---------- імпорт ----------

type Editable = Pick<
	CategoryState,
	'status' | 'sortOrder' | 'image' | 'description' | 'metaTitle' | 'metaDescription' | 'metaH1' | 'keyword' | 'indexable'
>;

interface PlannedCategory {
	line: number;
	action: 'create' | 'update';
	id: number | null;
	path: string;
	values: Partial<Editable>;
	moveTo: string | null; // новий шлях (перейменування / перенесення)
}

export interface CategoryImportPlan {
	preview: ImportPreview;
	rows: PlannedCategory[];
}

const parseEditable = (values: Partial<Record<CategoryField, string>>): Partial<Editable> => {
	const result: Partial<Editable> = {};
	if (values.status) result.status = parseBool(values.status, LABEL.status);
	if (values.indexable) result.indexable = parseBool(values.indexable, LABEL.indexable);
	if (values.sortOrder) result.sortOrder = int(values.sortOrder.replace(/\s/g, ''), LABEL.sortOrder, { min: -100000, max: 100000 });
	if (values.image !== undefined) result.image = imagePath(values.image, LABEL.image);
	if (values.description !== undefined) result.description = str(values.description, 60000, LABEL.description);
	if (values.metaTitle !== undefined) result.metaTitle = str(values.metaTitle, 255, LABEL.metaTitle);
	if (values.metaDescription !== undefined) result.metaDescription = str(values.metaDescription, 255, LABEL.metaDescription);
	if (values.metaH1 !== undefined) result.metaH1 = str(values.metaH1, 255, LABEL.metaH1);
	if (values.keyword) result.keyword = str(values.keyword, 200, LABEL.keyword).toLowerCase();
	return result;
};

// HTML-сутності (&quot; і ") на сайті виглядають однаково, а Excel їх розкодовує — порівнюємо без них
const normalize = (text: string) => decodeEntities(decodeEntities(text)).replace(/\r\n?/g, '\n').trim();

export const planCategoryImport = async (table: Table, options: ImportOptions): Promise<CategoryImportPlan> => {
	const issues: ImportIssue[] = [];
	const byName = new Map<string, CategoryField>();
	for (const column of CATEGORY_COLUMNS) {
		byName.set(column.label.toLowerCase(), column.key);
		byName.set(column.key.toLowerCase(), column.key);
	}
	const fields = new Map<number, CategoryField>();
	table.headers.forEach((raw, index) => {
		const header = raw.trim();
		if (!header) return;
		const field = byName.get(header.toLowerCase());
		if (!field) issues.push({ line: 1, message: `Колонку «${header}» не розпізнано — пропущено` });
		else if (!CATEGORY_COLUMNS.find(column => column.key === field)?.exportOnly && ![...fields.values()].includes(field)) fields.set(index, field);
	});
	const fieldSet = new Set(fields.values());
	if (options.matchBy === 'id' ? !fieldSet.has('id') && !fieldSet.has('path') : !fieldSet.has('path')) {
		throw new AdminError(options.matchBy === 'id' ? 'У файлі має бути колонка «ID» або «Шлях»' : 'У файлі має бути колонка «Шлях»');
	}

	const [states, paths] = await Promise.all([loadCategoryStates(), loadCategoryPaths()]);
	const counts = { create: 0, update: 0, unchanged: 0, skipped: 0, errors: 0 };
	const rows: PlannedCategory[] = [];
	const changedFields = new Map<string, number>();
	const samples: ImportPreview['samples'] = [];
	const willCreate = new Set<string>();
	const seen = new Map<string, number>();
	const report: ReportRow[] = [];

	for (const row of table.rows) {
		const values: Partial<Record<CategoryField, string>> = {};
		for (const [index, field] of fields) {
			const value = (row.cells[index] ?? '').trim();
			if (value === '' && options.skipEmpty && field !== 'id') continue;
			values[field] = value;
		}
		const add = (action: ReportRow['action'], message: string, id: number | null = null, name = values.path ?? '') => {
			if (report.length < 100_000) report.push({ line: row.line, action, id, name, message, values: values as Record<string, string> });
		};
		const fail = (message: string) => {
			counts.errors++;
			issues.push({ line: row.line, message });
			add('error', message);
		};
		if (row.skip) {
			counts.skipped++;
			add('skip', row.skip);
			continue;
		}
		try {
			const path = values.path ? normalizePath(values.path) : '';
			const editable = parseEditable(values);
			let id: number | null = null;
			if (options.matchBy === 'id' && values.id) {
				if (!/^\d+$/.test(values.id)) throw new AdminError(`ID «${values.id}» — не число`);
				id = states.has(Number(values.id)) ? Number(values.id) : null;
			} else if (path) {
				const resolved = paths.resolve(path);
				if (resolved.ambiguous) throw new AdminError(`Шлях «${path}» неоднозначний: у базі кілька таких категорій — використайте ID`);
				id = resolved.id;
			}
			const key = id ? `#${id}` : path.toLowerCase();
			if (seen.has(key)) {
				fail(`Та сама категорія вже є у рядку ${seen.get(key)} — рядок пропущено`);
				continue;
			}
			seen.set(key, row.line);

			if (!id) {
				if (!options.createNew) {
					counts.skipped++;
					add('skip', 'Немає в базі — створення вимкнено');
					continue;
				}
				if (!path) throw new AdminError('Нова категорія: заповніть «Шлях»');
				const parent = path.split(PATH_SEPARATOR).slice(0, -1).join(PATH_SEPARATOR);
				if (parent && !paths.resolve(parent).id && !willCreate.has(parent.toLowerCase()) && !options.createMissing) {
					throw new AdminError(`Немає батьківської категорії «${parent}» (створення вимкнено)`);
				}
				willCreate.add(path.toLowerCase());
				counts.create++;
				rows.push({ line: row.line, action: 'create', id: null, path, values: editable, moveTo: null });
				add('create', 'Буде створено', null, path);
				if (samples.length < 30) samples.push({ line: row.line, action: 'create', id: null, name: path, fields: [] });
				continue;
			}

			if (options.updateExisting === false) {
				counts.skipped++;
				add('skip', 'Вже є в базі — оновлення вимкнено', id, paths.pathOf.get(id) ?? '');
				continue;
			}
			const state = states.get(id)!;
			const labels: string[] = [];
			const changed: Partial<Editable> = {};
			for (const [key, value] of Object.entries(editable) as Array<[keyof Editable, Editable[keyof Editable]]>) {
				const current = state[key];
				if (typeof value === 'string' ? normalize(value) !== normalize(String(current)) : value !== current) {
					(changed as Record<string, unknown>)[key] = value;
					labels.push(LABEL[key as CategoryField]);
				}
			}
			const currentPath = paths.pathOf.get(id) ?? '';
			const moveTo = options.matchBy === 'id' && path && path.toLowerCase() !== currentPath.toLowerCase() ? path : null;
			if (moveTo) {
				if (`${moveTo.toLowerCase()}${PATH_SEPARATOR}`.startsWith(`${currentPath.toLowerCase()}${PATH_SEPARATOR}`)) {
					throw new AdminError('Категорію не можна перенести в її ж підкатегорію');
				}
				labels.push(LABEL.path);
			}
			if (!labels.length) {
				counts.unchanged++;
				add('unchanged', 'Без змін', id, currentPath);
				continue;
			}
			counts.update++;
			labels.forEach(label => changedFields.set(label, (changedFields.get(label) ?? 0) + 1));
			rows.push({ line: row.line, action: 'update', id, path: currentPath, values: changed, moveTo });
			add('update', `Зміниться: ${labels.join(', ')}`, id, currentPath);
			if (samples.length < 30) samples.push({ line: row.line, action: 'update', id, name: currentPath, fields: labels });
		} catch (error) {
			if (error instanceof AdminError) fail(error.message);
			else throw error;
		}
	}

	return {
		rows,
		preview: {
			entity: 'categories',
			total: table.rows.length,
			...counts,
			columns: [...fields.values()].map(field => LABEL[field]),
			changedFields: [...changedFields].map(([field, count]) => ({ field, count })).sort((a, b) => b.count - a.count),
			willCreate: { categories: [...willCreate], manufacturers: [], attributes: [] },
			samples,
			issues: issues.slice(0, 300),
			issueCount: issues.length,
			reportId: storeReport(report),
		},
	};
};

export const applyCategoryImport = async (plan: CategoryImportPlan, progress: ProgressReporter) => {
	const paths = await loadCategoryPaths();
	for (const row of plan.rows) {
		if (await progress.halt()) break;
		try {
			if (row.action === 'create') {
				const parts = row.path.split(PATH_SEPARATOR);
				const parentPath = parts.slice(0, -1).join(PATH_SEPARATOR);
				const parentId = parentPath ? await paths.ensure(parentPath) : 0;
				const name = parts.at(-1)!;
				const { id } = await saveCategory(null, {
					parentId,
					name,
					status: row.values.status ?? true,
					sortOrder: row.values.sortOrder ?? 0,
					image: row.values.image ?? '',
					description: row.values.description ?? '',
					metaTitle: row.values.metaTitle ?? '',
					metaDescription: row.values.metaDescription ?? '',
					metaH1: row.values.metaH1 ?? '',
					indexable: row.values.indexable ?? true,
					keyword: row.values.keyword || (await uniqueKeyword(slugify(name) || 'category')),
				});
				// Нова категорія може бути батьком для наступних рядків
				paths.register(id, row.path);
				progress.step(row.line, 'created', undefined, id);
				continue;
			}

			const form = await getCategoryForm(row.id!);
			const next = { ...form, ...row.values };
			if (row.moveTo) {
				const parts = row.moveTo.split(PATH_SEPARATOR);
				const parentPath = parts.slice(0, -1).join(PATH_SEPARATOR);
				next.parentId = parentPath ? await paths.ensure(parentPath) : 0;
				next.name = parts.at(-1)!;
			}
			await saveCategory(row.id!, next as unknown as Record<string, unknown>);
			progress.step(row.line, 'updated', undefined, row.id!);
		} catch (error) {
			if (!(error instanceof AdminError)) console.error(`Category import line ${row.line} failed:`, error);
			progress.step(row.line, 'failed', error instanceof AdminError ? error.message : 'Помилка запису в базу');
		}
	}
	invalidateCatalog();
};
