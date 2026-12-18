// Імпорт / експорт (адмінка)

/**
 * Що імпортуємо:
 * products — товари; productUpdate — швидке оновлення наявних товарів (ціна, залишок, статус…);
 * categories, manufacturers (бренди), attributes (характеристики), filters (фільтри);
 * reviews (відгуки), customers (клієнти), orders (замовлення), orderStatus (статуси замовлень), pages (сторінки сайту)
 */
export type ImportEntity =
	| 'products'
	| 'productUpdate'
	| 'categories'
	| 'manufacturers'
	| 'attributes'
	| 'filters'
	| 'reviews'
	| 'customers'
	| 'orders'
	| 'orderStatus'
	| 'pages';

export type ExportEntity = 'products' | 'categories' | 'manufacturers' | 'attributes' | 'filters' | 'reviews' | 'customers' | 'orders' | 'pages';

export type ProductMatchKey = 'id' | 'sku' | 'brandSku' | 'model' | 'ean' | 'upc' | 'mpn' | 'name';
export type CategoryMatchKey = 'id' | 'path';

/** Що робити з товарами, яких немає у файлі */
export interface MissingItemsOptions {
	mode: 'none' | 'missing' | 'missingBrand' | 'missingCategory'; // усі відсутні / лише брендів з файлу / лише категорій з файлу
	action: 'disable' | 'zero' | 'delete';
	scope: 'any' | 'label' | 'noLabel'; // які саме товари бази зачіпати: усі / з міткою / без мітки
	scopeLabel: string; // мітка для scope=label
	keepSkipped: boolean; // не чіпати товари з рядків, пропущених функціями
}

/** Фото за посиланнями */
export interface ImageOptions {
	download: boolean; // завантажувати на сайт; інакше — зберігати посилання як є
	exists: 'keep' | 'rename' | 'overwrite'; // файл з такою назвою вже є
	notFound: 'continue' | 'skip'; // фото не завантажилось: продовжити без нього або пропустити товар
	folder: string; // своя папка замість папки категорії
	keepPath: boolean; // зберігати структуру папок з посилання
	removePath: string; // прибрати частину шляху з посилання
	nameParam: string; // назва файлу береться з параметра посилання (?img=…)
	maxWidth: number; // зменшити до ширини, 0 — як є
	maxHeight: number;
}

/** Прив’язка категорій файлу до категорій сайту */
export interface CategoryBindings {
	mode: 'mixed' | 'exclusive' | 'exclusiveSkip' | 'skipUnbound';
	map: Record<string, number>; // категорія у файлі → id категорії сайту
}

export interface ImportOptions {
	matchBy: ProductMatchKey | CategoryMatchKey | string;
	matchMode: 'equals' | 'contains'; // збіг ключа: точний або «містить»
	createNew: boolean; // створювати записи, яких немає в базі; інакше — пропускати
	updateExisting: boolean; // оновлювати наявні; інакше — лише створювати нові
	skipEmpty: boolean; // режим «зберегти»: порожні клітинки не змінюють значення
	createMissing: boolean; // створювати відсутні категорії, бренди, характеристики, фільтри
	quantityMode: 'replace' | 'add' | 'subtract'; // кількість: замінити, додати до наявної, відняти
	includeParents: 'none' | 'parent' | 'all'; // додавати товар і в батьківські категорії
	filterToCategory: boolean; // фільтри товарів додавати до їхніх категорій
	label: string; // мітка імпорту (product.import_batch); порожньо — не змінювати
	missing: MissingItemsOptions;
	images: ImageOptions;
	bindings: CategoryBindings;
	statusOnUpdate: '' | 'on' | 'off'; // оновлені товари увімкнути / вимкнути
}

/** Як читати файл */
export interface ReadSettings {
	format: 'auto' | 'xlsx' | 'csv' | 'xml' | 'json';
	encoding: 'auto' | 'utf-8' | 'windows-1251' | 'koi8-u' | 'utf-16le' | 'iso-8859-1';
	delimiter: 'auto' | ';' | ',' | '\t' | '|';
	quote: '"' | "'";
	headerRow: boolean; // перший рядок — назви колонок
	sheet: string; // аркуш Excel; порожньо — перший
	itemPath: string; // XML / JSON: шлях до повторюваного елемента
	multiSeparator: string; // роздільник кількох значень у клітинці
	startRow: number; // з якого рядка даних почати (1 — з першого; від’ємне — останні N)
	maxRows: number; // скільки рядків обробити, 0 — усі
}

export interface ImportIssue {
	line: number; // рядок файлу (1 — заголовки)
	message: string;
}

export type RowAction = 'create' | 'update' | 'unchanged' | 'skip' | 'error' | 'disable' | 'zero' | 'delete';

export interface ImportPreview {
	entity: ImportEntity;
	total: number;
	create: number;
	update: number;
	unchanged: number;
	skipped: number;
	errors: number;
	/** Товари, які буде вимкнено / обнулено / видалено (відсутні у файлі або за функцією) */
	removals?: Array<{ action: MissingItemsOptions['action']; count: number; samples: Array<{ id: number; name: string }> }>;
	imagesToDownload?: number; // фото за посиланнями, яких ще немає на сайті
	columns: string[]; // розпізнані колонки
	changedFields: Array<{ field: string; count: number }>;
	willCreate: { categories: string[]; manufacturers: string[]; attributes: string[]; filters?: string[] };
	samples: Array<{ line: number; action: 'create' | 'update'; id: number | null; name: string; fields: string[] }>;
	issues: ImportIssue[];
	issueCount: number;
	reportId: string; // повний звіт по рядках — сторінками через /import/report
}

/** Рядок повного звіту перевірки (симуляції) */
export interface ReportRow {
	line: number;
	action: RowAction;
	id: number | null;
	name: string;
	message: string;
	values: Record<string, string>; // значення після функцій і співставлення
}

export interface ImportJob {
	id: string;
	entity: ImportEntity;
	fileName: string;
	status: 'running' | 'paused' | 'done' | 'failed' | 'cancelled';
	stage: string | null; // що зараз робиться, напр. «Завантаження фото: 10 з 200»
	cancelRequested: boolean;
	pauseRequested: boolean;
	total: number; // рядків до запису
	processed: number;
	created: number;
	updated: number;
	failed: number;
	missing: number; // вимкнено / обнулено / видалено відсутніх
	issues: ImportIssue[];
	startedAt: string;
	finishedAt: string | null;
	error: string | null;
	user: string;
	label: string;
}

// ---------- функції перетворення ----------

/** Одна функція над колонкою: результат — у ту саму колонку або в нову (додаткове поле) */
export interface TransformStep {
	id: string;
	fn: string; // ключ з IMPORT_FUNCTIONS
	column: string; // колонка-джерело
	params: Record<string, string>;
	target: string; // '' — та сама колонка; інакше назва нового поля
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
	extra?: boolean; // додаткове поле, створене функцією
}

export interface TargetOption {
	value: MappingTarget;
	label: string;
	group: string; // «Поля товару», «Характеристики»…
	help?: string; // підказка: формат значення
	required?: boolean;
}

export interface SourceInfo {
	token: string; // файл зберігається на сервері до кінця налаштування імпорту
	fileName: string;
	format: 'xlsx' | 'csv' | 'xml' | 'json';
	size: number;
	rows: number; // рядків після обмеження
	totalRows: number; // рядків у файлі
	columns: SourceColumn[];
	sheets?: string[];
	xml?: { itemPath: string; candidates: Array<{ path: string; count: number }> };
	encoding?: string; // визначене кодування (CSV)
	delimiter?: string; // визначений роздільник (CSV)
	suggested: ColumnMapping; // автоматичне співставлення за назвами колонок
	targets: TargetOption[];
}

export type SourceType = 'file' | 'url' | 'ftp' | 'api' | 'path';

export interface SourceSettings {
	type: SourceType;
	url?: string; // посилання (Google Drive, Dropbox — теж) або ftp://user:pass@host/path/file.csv
	api?: { url: string; auth: string; authUrl: string; field: string };
	path?: string; // файл у папці storage/import на сервері
}

export interface ImportProfileSettings {
	entity: ImportEntity;
	source: SourceSettings;
	read: ReadSettings;
	xmlItemPath?: string; // застаріле — тепер read.itemPath
	functions: TransformStep[];
	extraFields: string[];
	mapping: ColumnMapping;
	defaults: Record<string, string>; // значення за замовчуванням для цілей (f:price → «0»)
	options: ImportOptions;
}

export interface ExportFilters {
	categoryIds: number[]; // разом з підкатегоріями
	manufacturerIds: number[];
	status: '' | 'on' | 'off';
	name: string; // назва містить
	models: string; // артикули / моделі через |
	label: string; // мітка імпорту
	priceMin: string;
	priceMax: string;
	quantityMin: string;
	quantityMax: string;
	dateFrom: string; // дата додавання / замовлення, YYYY-MM-DD
	dateTo: string;
	modifiedFrom: string;
	orderStatusIds: number[];
	start: number; // пропустити перші N
	limit: number; // 0 — усі
}

export interface ExportOptions {
	priceMultiplier: number; // 1 — без змін; 1.2 — +20 %
	priceRound: '' | '0' | '1' | '2'; // округлення після множення
	imageMode: 'inline' | 'columns'; // фото в одній колонці або «Фото 1», «Фото 2»…
	imagePath: 'relative' | 'absolute';
	delimiter: ';' | ',' | '\t';
	dateFormat: 'iso' | 'eu' | 'datetime';
	header: boolean; // рядок заголовків (CSV/XLSX)
}

export type ExportFormat = 'xlsx' | 'csv' | 'xml' | 'json' | 'yml';

export interface ExportProfileSettings {
	entity: ExportEntity;
	format: ExportFormat;
	categoryId?: number; // застаріле — тепер filters.categoryIds
	status?: '' | 'on' | 'off'; // застаріле — тепер filters.status
	fields: string[]; // ключі полів у потрібному порядку; порожньо — усі
	attributes: 'all' | 'none';
	filters: ExportFilters;
	options: ExportOptions;
	/** Публікація готового файлу на сайті: /feeds/<fileName> (прайс для партнерів, маркетплейсів) */
	publish: { enabled: boolean; fileName: string };
	/** Структура XML-прайсу (формат yml) — шаблон для конкретного маркетплейсу; порожньо — стандартний YML */
	xmlTemplate: string;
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

// ---------- автозавдання (cron) ----------

export interface TaskSchedule {
	type: 'interval' | 'daily' | 'weekly' | 'manual'; // manual — лише за посиланням cron
	everyMinutes: number; // для interval
	time: string; // HH:MM для daily / weekly (київський час)
	weekdays: number[]; // 1 — понеділок … 7 — неділя
}

export interface IeTask {
	id: number;
	name: string;
	profileId: number;
	profileName: string;
	kind: 'import' | 'export';
	enabled: boolean;
	schedule: TaskSchedule;
	lastRunAt: string | null;
	nextRunAt: string | null;
	lastStatus: 'ok' | 'error' | 'running' | null;
	lastMessage: string;
	runUrl: string; // посилання для зовнішнього cron
}

export interface IeLogEntry {
	id: number;
	taskId: number | null;
	taskName: string;
	kind: 'import' | 'export';
	status: 'ok' | 'error';
	message: string;
	startedAt: string;
	finishedAt: string;
}

export interface FeedFile {
	name: string;
	url: string;
	size: number;
	updatedAt: string;
}
