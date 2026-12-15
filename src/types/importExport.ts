// Імпорт / експорт (адмінка)

export type ImportEntity = 'products' | 'categories';
export type ProductMatchKey = 'id' | 'sku' | 'brandSku' | 'model';
export type CategoryMatchKey = 'id' | 'path';

export interface ImportOptions {
	matchBy: ProductMatchKey | CategoryMatchKey;
	createNew: boolean; // створювати записи, яких немає в базі; інакше — пропускати
	skipEmpty: boolean; // порожні клітинки не змінюють значення
	createMissing: boolean; // створювати відсутні категорії, бренди й характеристики
}

export interface ImportIssue {
	line: number; // рядок файлу (1 — заголовки)
	message: string;
}

export interface ImportPreview {
	entity: ImportEntity;
	total: number;
	create: number;
	update: number;
	unchanged: number;
	skipped: number;
	errors: number;
	imagesToDownload?: number; // фото за посиланнями, яких ще немає на сайті
	columns: string[]; // розпізнані колонки
	changedFields: Array<{ field: string; count: number }>;
	willCreate: { categories: string[]; manufacturers: string[]; attributes: string[] };
	samples: Array<{ line: number; action: 'create' | 'update'; id: number | null; name: string; fields: string[] }>;
	issues: ImportIssue[];
	issueCount: number;
}

export interface ImportJob {
	id: string;
	entity: ImportEntity;
	fileName: string;
	status: 'running' | 'done' | 'failed' | 'cancelled';
	stage: string | null; // що зараз робиться, напр. «Завантаження фото: 10 з 200»
	cancelRequested: boolean;
	total: number; // рядків до запису
	processed: number;
	created: number;
	updated: number;
	failed: number;
	issues: ImportIssue[];
	startedAt: string;
	finishedAt: string | null;
	error: string | null;
	user: string;
}

// ---------- співставлення колонок і профілі ----------

/**
 * Куди записувати колонку файлу:
 * «f:price» — поле, «a:37» — наявна характеристика, «n:Колір» — нова характеристика, «» — не імпортувати
 */
export type MappingTarget = string;
export type ColumnMapping = Record<string, MappingTarget>; // назва колонки у файлі → ціль

export interface SourceColumn {
	name: string; // заголовок CSV/XLSX або шлях у XML («param[Колір]»)
	samples: string[];
	filled: number; // у скількох рядках є значення
}

export interface TargetOption {
	value: MappingTarget;
	label: string;
	group: string; // «Поля товару», «Характеристики»…
}

export interface SourceInfo {
	token: string; // файл зберігається на сервері до кінця налаштування імпорту
	fileName: string;
	format: 'xlsx' | 'csv' | 'xml';
	size: number;
	rows: number;
	columns: SourceColumn[];
	xml?: { itemPath: string; candidates: Array<{ path: string; count: number }> };
	suggested: ColumnMapping; // автоматичне співставлення за назвами колонок
	targets: TargetOption[];
}

export interface ImportProfileSettings {
	entity: ImportEntity;
	source: { type: 'file' | 'url'; url?: string };
	xmlItemPath?: string;
	mapping: ColumnMapping;
	options: ImportOptions;
}

export interface ExportProfileSettings {
	entity: ImportEntity;
	format: 'xlsx' | 'csv' | 'xml';
	categoryId: number;
	status: '' | 'on' | 'off';
	fields: string[]; // ключі полів у потрібному порядку; порожньо — усі
	attributes: 'all' | 'none';
}

export interface ImportProfile {
	id: number;
	kind: 'import';
	name: string;
	settings: ImportProfileSettings;
	updatedAt: string;
}

export interface ExportProfile {
	id: number;
	kind: 'export';
	name: string;
	settings: ExportProfileSettings;
	updatedAt: string;
}

export type IeProfile = ImportProfile | ExportProfile;

export interface ExportFieldOption {
	key: string;
	label: string;
}
