/**
 * Функції перетворення даних під час імпорту («Додаткові функції»): застосовуються до колонок файлу
 * до співставлення, по черзі, як визначено. Результат — у ту саму колонку або в нове додаткове поле.
 * Модуль спільний для сервера (виконання) й адмінки (опис параметрів і підказки).
 */

export type FnParamType = 'text' | 'number' | 'select' | 'textarea' | 'column' | 'columns';

export interface FnParam {
	key: string;
	label: string;
	type: FnParamType;
	options?: Array<{ value: string; label: string }>;
	placeholder?: string;
	help?: string;
	default?: string;
}

export interface FnDef {
	key: string;
	label: string;
	group: string;
	help: string;
	params: FnParam[];
	kind?: 'value' | 'skip' | 'delete';
	remote?: boolean; // звертається в інтернет — виконується лише на сервері
}

const OPERATORS = [
	{ value: 'eq', label: 'дорівнює' },
	{ value: 'neq', label: 'не дорівнює' },
	{ value: 'in', label: 'дорівнює одному з (через |)' },
	{ value: 'nin', label: 'не дорівнює жодному з (через |)' },
	{ value: 'contains', label: 'містить' },
	{ value: 'ncontains', label: 'не містить' },
	{ value: 'gt', label: 'більше ніж' },
	{ value: 'lt', label: 'менше ніж' },
	{ value: 'empty', label: 'порожнє' },
	{ value: 'nempty', label: 'не порожнє' },
];

const condition: FnParam[] = [
	{ key: 'operator', label: 'Якщо значення', type: 'select', options: OPERATORS, default: 'eq' },
	{ key: 'value', label: 'Значення', type: 'text', placeholder: 'текст або число' },
];

const PRECISION = [
	{ value: '', label: 'без округлення' },
	{ value: '0', label: 'ціле (1)' },
	{ value: '1', label: '1 знак (1.2)' },
	{ value: '2', label: '2 знаки (1.23)' },
	{ value: '3', label: '3 знаки (1.234)' },
];

export const FN_GROUPS = ['Текст', 'Regex', 'Числа', 'HTML і посилання', 'Умови', 'Спеціальні', 'Віддалений контент'];

export const IMPORT_FUNCTIONS: FnDef[] = [
	// ---------- текст ----------
	{
		key: 'set',
		group: 'Текст',
		label: 'Встановити значення',
		help: 'Записати однакове значення в усі рядки, напр. «1» у «Увімкнено» або назву постачальника. Можна вставляти інші колонки: {Назва колонки}.',
		params: [{ key: 'text', label: 'Значення', type: 'text', placeholder: 'Текст або {Колонка}' }],
	},
	{
		key: 'append',
		group: 'Текст',
		label: 'Додати в кінець',
		help: 'Дописати текст після значення: «Кліпса» → «Кліпса (оригінал)». Порожні значення не змінюються.',
		params: [{ key: 'text', label: 'Текст', type: 'text', placeholder: ' (оригінал)' }],
	},
	{
		key: 'prepend',
		group: 'Текст',
		label: 'Додати на початок',
		help: 'Дописати текст перед значенням: «12345» → «ABC-12345». Порожні значення не змінюються.',
		params: [{ key: 'text', label: 'Текст', type: 'text', placeholder: 'ABC-' }],
	},
	{
		key: 'combine',
		group: 'Текст',
		label: 'Об’єднати колонки',
		help: 'Склеїти кілька колонок в одне значення через роздільник; порожні пропускаються. Напр. «Бренд» + «Модель» → «Bosch 0280».',
		params: [
			{ key: 'columns', label: 'Додати колонки', type: 'columns' },
			{ key: 'separator', label: 'Роздільник', type: 'text', default: ' ', placeholder: 'пробіл, « / », « | »' },
		],
	},
	{ key: 'upper', group: 'Текст', label: 'ВСІ ВЕЛИКІ', help: 'Приклад: «кліпса бампера» → «КЛІПСА БАМПЕРА».', params: [] },
	{ key: 'lower', group: 'Текст', label: 'всі малі', help: 'Приклад: «КЛІПСА Бампера» → «кліпса бампера».', params: [] },
	{ key: 'ucfirst', group: 'Текст', label: 'Перша велика', help: 'Приклад: «кліпса бампера» → «Кліпса бампера».', params: [] },
	{ key: 'ucwords', group: 'Текст', label: 'Кожне слово з великої', help: 'Приклад: «кліпса бампера» → «Кліпса Бампера».', params: [] },
	{
		key: 'trim',
		group: 'Текст',
		label: 'Прибрати зайві пробіли',
		help: 'Прибирає пробіли на початку й у кінці та подвійні пробіли всередині.',
		params: [],
	},
	{
		key: 'substr',
		group: 'Текст',
		label: 'Обрізати',
		help: 'Залишити перші (або останні) N символів. Корисно для обмежень довжини: Meta title — до 255.',
		params: [
			{ key: 'length', label: 'Кількість символів', type: 'number', default: '255' },
			{
				key: 'from',
				label: 'Звідки',
				type: 'select',
				options: [
					{ value: 'start', label: 'з початку' },
					{ value: 'end', label: 'з кінця' },
				],
				default: 'start',
			},
		],
	},
	{
		key: 'length',
		group: 'Текст',
		label: 'Порахувати символи / значення',
		help: 'Замість значення — кількість символів, або кількість значень, якщо їх кілька (через роздільник).',
		params: [
			{
				key: 'mode',
				label: 'Рахувати',
				type: 'select',
				options: [
					{ value: 'chars', label: 'символи' },
					{ value: 'items', label: 'значення списку' },
				],
				default: 'chars',
			},
		],
	},
	{
		key: 'replace',
		group: 'Текст',
		label: 'Замінити текст',
		help: 'Замінити всі входження: «шт.» → «» або «,» → «.». Великі й малі літери розрізняються.',
		params: [
			{ key: 'search', label: 'Що замінити', type: 'text' },
			{ key: 'replace', label: 'На що', type: 'text' },
		],
	},
	{
		key: 'remove',
		group: 'Текст',
		label: 'Видалити текст',
		help: 'Прибрати всі входження тексту, напр. « (копія)».',
		params: [{ key: 'search', label: 'Що видалити', type: 'text' }],
	},
	{
		key: 'part',
		group: 'Текст',
		label: 'Взяти частину списку',
		help: 'Розбити значення роздільником і взяти одну частину: «Авто > Кліпси > Бампер» з роздільником « > » і номером -1 → «Бампер» (від’ємні — з кінця).',
		params: [
			{ key: 'separator', label: 'Роздільник', type: 'text', default: ',' },
			{ key: 'index', label: 'Номер частини', type: 'number', default: '1', help: '1 — перша, -1 — остання' },
		],
	},
	{
		key: 'separator',
		group: 'Текст',
		label: 'Змінити роздільник значень',
		help: 'Якщо кілька значень у клітинці розділені не « | » (напр. комою чи переносом рядка) — вкажіть роздільник, і значення стануть окремими. [\\n] — перенос рядка, [\\t] — табуляція.',
		params: [{ key: 'separator', label: 'Роздільник у файлі', type: 'text', default: ',', placeholder: ', або ; або [\\n]' }],
	},
	{
		key: 'urlify',
		group: 'Текст',
		label: 'Формат для SEO-адреси',
		help: 'Латиниця, малі літери, дефіси: «Кліпса бампера 10 мм» → «klipsa-bampera-10-mm».',
		params: [],
	},
	{
		key: 'template',
		group: 'Текст',
		label: 'Шаблон з колонок',
		help: 'Скласти значення з тексту й колонок: «{Назва} {Бренд}, арт. {Артикул}». Також: [current_row] — номер рядка, [unique_id] — унікальний код, {current} — поточне значення.',
		params: [{ key: 'text', label: 'Шаблон', type: 'textarea', placeholder: '{Назва} — купити в Україні' }],
	},

	// ---------- regex ----------
	{
		key: 'regexReplace',
		group: 'Regex',
		label: 'Regex: замінити',
		help: 'Заміна за регулярним виразом. Напр. шаблон «\\s+мм$», заміна «mm». $1, $2 — групи з дужок.',
		params: [
			{ key: 'pattern', label: 'Шаблон', type: 'text', placeholder: '(\\d+)\\s*мм' },
			{ key: 'replace', label: 'Заміна', type: 'text', placeholder: '$1 mm' },
			{ key: 'flags', label: 'Прапорці', type: 'text', default: 'gi', help: 'g — усі збіги, i — без урахування регістру' },
		],
	},
	{
		key: 'regexExtract',
		group: 'Regex',
		label: 'Regex: витягти',
		help: 'Залишити частину, що в дужках. Напр. з «brand:Sony|type:TV» шаблон «brand:([^|]+)» дає «Sony». Немає збігу — порожньо.',
		params: [
			{ key: 'pattern', label: 'Шаблон з дужками', type: 'text', placeholder: 'арт\\.\\s*(\\S+)' },
			{ key: 'flags', label: 'Прапорці', type: 'text', default: 'i' },
		],
	},
	{
		key: 'regexRemove',
		group: 'Regex',
		label: 'Regex: видалити',
		help: 'Прибрати все, що підходить під шаблон. Напр. «[^0-9]» залишить лише цифри.',
		params: [
			{ key: 'pattern', label: 'Шаблон', type: 'text', placeholder: '[^0-9a-zA-Z]' },
			{ key: 'flags', label: 'Прапорці', type: 'text', default: 'g' },
		],
	},

	// ---------- числа ----------
	{
		key: 'toNumber',
		group: 'Числа',
		label: 'Перетворити на число',
		help: 'Прибирає пробіли, валюту й текст, кому міняє на крапку: «1 250,50 грн» → «1250.5».',
		params: [],
	},
	{
		key: 'add',
		group: 'Числа',
		label: 'Додати',
		help: 'Додати число: ціна 100 + 15 = 115.',
		params: [{ key: 'value', label: 'Скільки', type: 'number' }],
	},
	{
		key: 'subtract',
		group: 'Числа',
		label: 'Відняти',
		help: 'Відняти число: залишок 10 − 2 = 8 (резерв).',
		params: [{ key: 'value', label: 'Скільки', type: 'number' }],
	},
	{
		key: 'multiply',
		group: 'Числа',
		label: 'Помножити',
		help: 'Помножити: закупівельна ціна × 1.35 = роздрібна. Курс валюти — теж множенням.',
		params: [{ key: 'value', label: 'На скільки', type: 'number', placeholder: '1.35' }],
	},
	{
		key: 'divide',
		group: 'Числа',
		label: 'Поділити',
		help: 'Поділити: ціна за 100 шт ÷ 100 = ціна за штуку.',
		params: [{ key: 'value', label: 'На скільки', type: 'number' }],
	},
	{
		key: 'percent',
		group: 'Числа',
		label: 'Націнка / знижка, %',
		help: 'Додати відсоток: 20 → +20 %, -10 → −10 %. Ціна 100 з 20 % = 120.',
		params: [{ key: 'value', label: 'Відсоток', type: 'number', placeholder: '20 або -10' }],
	},
	{
		key: 'round',
		group: 'Числа',
		label: 'Округлити',
		help: 'Округлити до цілого або знаків після коми. «Вгору до» — до кратного: 10 → 1234 стає 1240.',
		params: [
			{ key: 'precision', label: 'Точність', type: 'select', options: PRECISION.slice(1), default: '0' },
			{
				key: 'mode',
				label: 'Як',
				type: 'select',
				options: [
					{ value: 'round', label: 'звичайно' },
					{ value: 'up', label: 'вгору' },
					{ value: 'down', label: 'вниз' },
				],
				default: 'round',
			},
			{ key: 'step', label: 'Кратно (необов’язково)', type: 'number', placeholder: '5, 10, 0.5' },
		],
	},
	{
		key: 'wholesale',
		group: 'Числа',
		label: 'Націнка за діапазонами цін',
		help: 'Різна націнка залежно від ціни. Кожен рядок «до_ціни:зміна»: «100:*2» — до 100 помножити на 2, «500:30%» — до 500 додати 30 %, «1000:+50» — до 1000 додати 50, «99999:-5%» — решта мінус 5 %. Ціни, більші за останній поріг, не змінюються.',
		params: [
			{ key: 'table', label: 'Таблиця', type: 'textarea', placeholder: '100:*2\n500:40%\n1000:25%\n99999:15%' },
			{ key: 'precision', label: 'Округлити', type: 'select', options: PRECISION, default: '0' },
		],
	},
	{
		key: 'random',
		group: 'Числа',
		label: 'Випадкове число',
		help: 'Записати випадкове число з діапазону (напр. для сортування). З дробовими межами — дробове.',
		params: [
			{ key: 'min', label: 'Від', type: 'number', default: '1' },
			{ key: 'max', label: 'До', type: 'number', default: '100' },
		],
	},
	{
		key: 'currency',
		group: 'Числа',
		label: 'Конвертувати валюту',
		help: 'Перерахувати ціну за курсом у гривні: USD-ціна × 41.5. Курс вказується вручну.',
		params: [
			{ key: 'rate', label: 'Курс до гривні', type: 'number', placeholder: '41.5' },
			{ key: 'precision', label: 'Округлити', type: 'select', options: PRECISION, default: '2' },
		],
	},

	// ---------- HTML і посилання ----------
	{ key: 'nl2br', group: 'HTML і посилання', label: 'Переноси рядків → <br>', help: 'Щоб абзаци опису з Excel не злипались на сайті.', params: [] },
	{
		key: 'stripTags',
		group: 'HTML і посилання',
		label: 'Видалити HTML-теги',
		help: 'Залишити чистий текст: «<b>Кліпса</b>» → «Кліпса».',
		params: [],
	},
	{ key: 'htmlEncode', group: 'HTML і посилання', label: 'Закодувати HTML', help: 'Спецсимволи → сутності: «<» → «&lt;».', params: [] },
	{
		key: 'htmlDecode',
		group: 'HTML і посилання',
		label: 'Розкодувати HTML',
		help: 'Сутності → символи: «&quot;» → «"». Корисно, якщо текст прийшов закодованим двічі.',
		params: [],
	},
	{ key: 'urlEncode', group: 'HTML і посилання', label: 'Закодувати для посилання', help: 'Пробіли й кирилиця → %20, %D0%9A…', params: [] },
	{ key: 'urlDecode', group: 'HTML і посилання', label: 'Розкодувати посилання', help: '%D0%9A… → кирилиця.', params: [] },

	// ---------- умови ----------
	{
		key: 'replaceIf',
		group: 'Умови',
		label: 'Замінити, якщо…',
		help: 'Якщо значення відповідає умові — замінити його на інше. Напр. «Кількість» менше ніж 0 → «0»; «Статус» дорівнює «Немає» → «0».',
		params: [
			...condition,
			{ key: 'replace', label: 'Замінити на', type: 'text' },
			{ key: 'else', label: 'Інакше (необов’язково)', type: 'text', placeholder: 'порожньо — не змінювати' },
		],
	},
	{
		key: 'ifTable',
		group: 'Умови',
		label: 'Таблиця умовних значень',
		help: 'Кожен рядок «оператор(значення):результат», перший збіг перемагає. =(так):1 — дорівнює; !=(…) — не дорівнює; ~(wheel):Колеса — містить; !~(…) — не містить; >(100):Дорого; <(10):Дешево. {current} — поточне значення.',
		params: [
			{ key: 'table', label: 'Умови', type: 'textarea', placeholder: '=(в наявності):1\n=(немає):0\n~(очікується):0' },
			{ key: 'default', label: 'Якщо жодна не підійшла', type: 'text', placeholder: 'порожньо — не змінювати' },
		],
	},
	{
		key: 'skip',
		group: 'Умови',
		label: 'Пропустити рядок, якщо…',
		kind: 'skip',
		help: 'Рядок не імпортується, якщо умова виконується. Напр. «Кількість» дорівнює 0, або «Категорія» містить «Архів».',
		params: condition,
	},
	{
		key: 'keepIf',
		group: 'Умови',
		label: 'Імпортувати лише якщо…',
		kind: 'skip',
		help: 'Протилежне до «Пропустити»: імпортуються лише рядки, де умова виконується. Напр. «Бренд» дорівнює одному з «Bosch|Valeo».',
		params: condition,
	},
	{
		key: 'deleteIf',
		group: 'Умови',
		label: 'Вимкнути / видалити товар, якщо…',
		kind: 'delete',
		help: 'Якщо умова виконується — знайдений товар вимикається, обнуляється або видаляється (лише товари). Напр. «Статус» дорівнює «Знято з виробництва».',
		params: [
			...condition,
			{
				key: 'action',
				label: 'Дія',
				type: 'select',
				options: [
					{ value: 'disable', label: 'вимкнути' },
					{ value: 'zero', label: 'кількість 0' },
					{ value: 'delete', label: 'видалити з бази' },
				],
				default: 'disable',
			},
		],
	},

	// ---------- спеціальні ----------
	{
		key: 'date',
		group: 'Спеціальні',
		label: 'Перетворити дату',
		help: 'Дата з файлу → формат бази. Excel-дата як число (45123) теж розпізнається. Формат результату: Y — рік, m — місяць, d — день, H:i:s — час.',
		params: [
			{
				key: 'from',
				label: 'Формат у файлі',
				type: 'select',
				options: [
					{ value: 'eu', label: 'ДД.ММ.РРРР (EU)' },
					{ value: 'us', label: 'ММ/ДД/РРРР (US)' },
					{ value: 'sql', label: 'РРРР-ММ-ДД (SQL)' },
					{ value: 'xls', label: 'Excel — дата числом' },
				],
				default: 'eu',
			},
			{ key: 'to', label: 'Формат результату', type: 'text', default: 'Y-m-d', placeholder: 'Y-m-d' },
		],
	},
	{
		key: 'status',
		group: 'Спеціальні',
		label: 'Так/ні → 1/0',
		help: 'Розпізнає «так», «yes», «в наявності», «є», «+», «true» як 1, решту — як 0. Для «Увімкнено», «Списувати зі складу».',
		params: [],
	},

	// ---------- віддалений контент ----------
	{
		key: 'remote',
		group: 'Віддалений контент',
		label: 'Завантажити вміст за посиланням',
		remote: true,
		help: 'У колонці — посилання; замість нього підставляється текст сторінки (напр. опис з сайту постачальника). CSS-селектор не підтримується — можна витягти частину через «Regex: витягти». Повільно: до 5000 рядків, по 6 одночасно.',
		params: [
			{
				key: 'strip',
				label: 'Обробка',
				type: 'select',
				options: [
					{ value: 'html', label: 'як є (HTML)' },
					{ value: 'text', label: 'лише текст' },
				],
				default: 'html',
			},
		],
	},
];

export const FUNCTION_BY_KEY = new Map(IMPORT_FUNCTIONS.map(fn => [fn.key, fn]));

// ---------- виконання ----------

const TRANSLIT: Record<string, string> = {
	а: 'a',
	б: 'b',
	в: 'v',
	г: 'h',
	ґ: 'g',
	д: 'd',
	е: 'e',
	є: 'ye',
	ж: 'zh',
	з: 'z',
	и: 'y',
	і: 'i',
	ї: 'yi',
	й: 'y',
	к: 'k',
	л: 'l',
	м: 'm',
	н: 'n',
	о: 'o',
	п: 'p',
	р: 'r',
	с: 's',
	т: 't',
	у: 'u',
	ф: 'f',
	х: 'kh',
	ц: 'ts',
	ч: 'ch',
	ш: 'sh',
	щ: 'shch',
	ь: '',
	ю: 'yu',
	я: 'ya',
	ы: 'y',
	э: 'e',
	ё: 'yo',
	ъ: '',
};

export const urlify = (text: string) =>
	text
		.toLowerCase()
		.replace(/['’ʼ`]/g, '')
		.split('')
		.map(char => TRANSLIT[char] ?? char)
		.join('')
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 200);

/** «1 250,50 грн» → 1250.5; не число — NaN */
export const parseNumber = (value: string): number => {
	const cleaned = value.replace(/[\s ]/g, '').replace(/[^\d.,-]/g, '');
	if (!cleaned) return NaN;
	// «1.250,50» — крапка тисяч, кома дробу; «1,250.50» — навпаки
	const lastComma = cleaned.lastIndexOf(',');
	const lastDot = cleaned.lastIndexOf('.');
	let normalized = cleaned;
	if (lastComma > -1 && lastDot > -1) normalized = lastComma > lastDot ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
	else if (lastComma > -1) normalized = cleaned.replace(',', '.');
	return Number(normalized);
};

const formatNumber = (value: number, precision: string) => {
	if (!Number.isFinite(value)) return '';
	if (precision === '') return String(Math.round(value * 1e6) / 1e6);
	return String(Number(value.toFixed(Number(precision))));
};

const decodeHtml = (text: string) =>
	text
		.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
		.replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
		.replace(/&quot;/g, '"')
		.replace(/&apos;|&#39;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&');

const encodeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const stripTags = (html: string) =>
	html
		.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
		.replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/[ \t]+/g, ' ')
		.replace(/\n\s*\n+/g, '\n')
		.trim();

/** Перевірка умови з параметрів operator/value */
export const matches = (current: string, operator: string, expected: string): boolean => {
	const a = current.trim();
	const b = expected.trim();
	const lower = (text: string) => text.toLowerCase();
	switch (operator) {
		case 'eq':
			return lower(a) === lower(b);
		case 'neq':
			return lower(a) !== lower(b);
		case 'in':
			return b.split('|').some(item => lower(item.trim()) === lower(a));
		case 'nin':
			return !b.split('|').some(item => lower(item.trim()) === lower(a));
		case 'contains':
			return lower(a).includes(lower(b));
		case 'ncontains':
			return !lower(a).includes(lower(b));
		case 'gt':
			return parseNumber(a) > parseNumber(b);
		case 'lt':
			return parseNumber(a) < parseNumber(b);
		case 'empty':
			return a === '';
		case 'nempty':
			return a !== '';
		default:
			return false;
	}
};

const IF_TABLE_LINE = /^\s*(=|!=|~|!~|>|<)\((.*)\)\s*:(.*)$/;
const IF_OPERATOR: Record<string, string> = { '=': 'eq', '!=': 'neq', '~': 'contains', '!~': 'ncontains', '>': 'gt', '<': 'lt' };

const applyModifier = (price: number, modifier: string): number => {
	const text = modifier.trim().replace(',', '.');
	if (text.startsWith('*')) return price * Number(text.slice(1));
	if (text.endsWith('%')) return price * (1 + Number(text.slice(0, -1)) / 100);
	if (text.startsWith('+') || text.startsWith('-')) return price + Number(text);
	return price * Number(text); // «10:2» — помножити на 2
};

const pad = (value: number) => String(value).padStart(2, '0');

const parseDate = (value: string, from: string): Date | null => {
	const text = value.trim();
	if (!text) return null;
	if (from === 'xls' || /^\d{5}(\.\d+)?$/.test(text)) {
		const serial = Number(text);
		if (!Number.isFinite(serial)) return null;
		return new Date(Math.round((serial - 25569) * 86400 * 1000));
	}
	const parts = text
		.split(/[^\d]+/)
		.filter(Boolean)
		.map(Number);
	if (parts.length < 3) return null;
	let year: number;
	let month: number;
	let day: number;
	if (from === 'sql' || parts[0] > 999) [year, month, day] = parts;
	else if (from === 'us') [month, day, year] = parts;
	else [day, month, year] = parts;
	if (year < 100) year += 2000;
	const [hours = 0, minutes = 0, seconds = 0] = parts.slice(3);
	const date = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));
	return Number.isNaN(date.getTime()) ? null : date;
};

const formatDate = (date: Date, pattern: string) =>
	(pattern || 'Y-m-d').replace(/[YmdHis]/g, token => {
		switch (token) {
			case 'Y':
				return String(date.getUTCFullYear());
			case 'm':
				return pad(date.getUTCMonth() + 1);
			case 'd':
				return pad(date.getUTCDate());
			case 'H':
				return pad(date.getUTCHours());
			case 'i':
				return pad(date.getUTCMinutes());
			default:
				return pad(date.getUTCSeconds());
		}
	});

const TRUE_WORDS = [
	'1',
	'так',
	'yes',
	'true',
	'+',
	'y',
	'да',
	'on',
	'є',
	'в наявності',
	'наявність',
	'есть',
	'в наличии',
	'enabled',
	'active',
	'вкл',
	'увімкнено',
];

export const MULTI_SEPARATOR = ' | ';

const regex = (pattern: string, flags: string) => {
	try {
		return new RegExp(pattern, flags.replace(/[^gimsuy]/g, ''));
	} catch {
		throw new Error(`Невірний regex: ${pattern}`);
	}
};

export interface FnContext {
	row: Record<string, string>; // поточні значення всіх колонок рядка
	line: number;
	uniqueId: () => string;
}

/** Підстановка {Колонка}, {current}, [current_row], [unique_id] */
export const fillTemplate = (template: string, current: string, ctx: FnContext) =>
	template
		.replace(/\[current_row\]/g, String(ctx.line))
		.replace(/\[unique_id\]/g, () => ctx.uniqueId())
		.replace(/\{([^{}]+)\}/g, (match, name: string) => (name === 'current' ? current : (ctx.row[name] ?? match)));

export interface FnResult {
	value: string;
	skip?: string; // причина пропуску рядка
	deleteAction?: 'disable' | 'zero' | 'delete';
}

/** Синхронні функції (усе, крім remote) */
export const runFunction = (fn: string, params: Record<string, string>, value: string, ctx: FnContext): FnResult => {
	const p = (key: string) => params[key] ?? FUNCTION_BY_KEY.get(fn)?.params.find(param => param.key === key)?.default ?? '';
	const numeric = (callback: (number: number) => number, precision = '') => {
		if (value.trim() === '') return { value };
		const number = parseNumber(value);
		return { value: Number.isFinite(number) ? formatNumber(callback(number), precision) : value };
	};
	switch (fn) {
		case 'set':
			return { value: fillTemplate(p('text'), value, ctx) };
		case 'append':
			return { value: value ? value + p('text') : value };
		case 'prepend':
			return { value: value ? p('text') + value : value };
		case 'combine': {
			const columns = p('columns').split('\n').filter(Boolean);
			const separator = p('separator')
				.replace(/\[\\n\]/g, '\n')
				.replace(/\[\\t\]/g, '\t');
			return {
				value: [value, ...columns.map(column => ctx.row[column] ?? '')]
					.map(item => item.trim())
					.filter(Boolean)
					.join(separator),
			};
		}
		case 'upper':
			return { value: value.toLocaleUpperCase('uk') };
		case 'lower':
			return { value: value.toLocaleLowerCase('uk') };
		case 'ucfirst':
			return { value: value ? value.charAt(0).toLocaleUpperCase('uk') + value.slice(1).toLocaleLowerCase('uk') : value };
		case 'ucwords':
			return {
				value: value
					.toLocaleLowerCase('uk')
					.replace(/(^|[\s\-(«"])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase('uk')),
			};
		case 'trim':
			return { value: value.replace(/[ \t ]+/g, ' ').trim() };
		case 'substr': {
			const length = Math.max(0, Number(p('length')) || 0);
			const chars = [...value];
			return { value: (p('from') === 'end' ? chars.slice(-length) : chars.slice(0, length)).join('') };
		}
		case 'length':
			return { value: String(p('mode') === 'items' ? value.split(/\s*\|\s*/).filter(Boolean).length : [...value].length) };
		case 'replace':
			return { value: p('search') ? value.split(p('search')).join(p('replace')) : value };
		case 'remove':
			return { value: p('search') ? value.split(p('search')).join('') : value };
		case 'part': {
			const separator =
				p('separator')
					.replace(/\[\\n\]/g, '\n')
					.replace(/\[\\t\]/g, '\t') || ',';
			const parts = value
				.split(separator)
				.map(item => item.trim())
				.filter(Boolean);
			const index = Number(p('index')) || 1;
			return { value: (index > 0 ? parts[index - 1] : parts[parts.length + index]) ?? '' };
		}
		case 'separator': {
			const separator = p('separator')
				.replace(/\[\\n\]/g, '\n')
				.replace(/\[\\t\]/g, '\t');
			return {
				value: separator
					? value
							.split(separator)
							.map(item => item.trim())
							.filter(Boolean)
							.join(MULTI_SEPARATOR)
					: value,
			};
		}
		case 'urlify':
			return { value: urlify(value) };
		case 'template':
			return { value: fillTemplate(p('text'), value, ctx) };
		case 'regexReplace':
			return { value: p('pattern') ? value.replace(regex(p('pattern'), p('flags')), p('replace')) : value };
		case 'regexExtract': {
			if (!p('pattern')) return { value };
			const match = regex(p('pattern'), p('flags').replace('g', '')).exec(value);
			return { value: match ? (match[1] ?? match[0]) : '' };
		}
		case 'regexRemove':
			return { value: p('pattern') ? value.replace(regex(p('pattern'), p('flags').includes('g') ? p('flags') : `${p('flags')}g`), '') : value };
		case 'toNumber': {
			const number = parseNumber(value);
			return { value: Number.isFinite(number) ? formatNumber(number, '') : value.trim() === '' ? '' : value };
		}
		case 'add':
			return numeric(number => number + (parseNumber(p('value')) || 0));
		case 'subtract':
			return numeric(number => number - (parseNumber(p('value')) || 0));
		case 'multiply':
			return numeric(number => number * (Number.isFinite(parseNumber(p('value'))) ? parseNumber(p('value')) : 1));
		case 'divide': {
			const by = parseNumber(p('value'));
			return by ? numeric(number => number / by) : { value };
		}
		case 'percent':
			return numeric(number => number * (1 + (parseNumber(p('value')) || 0) / 100));
		case 'round': {
			const precision = Number(p('precision')) || 0;
			const step = parseNumber(p('step'));
			const mode = p('mode');
			const roundBy = (number: number, unit: number) =>
				(mode === 'up' ? Math.ceil(number / unit) : mode === 'down' ? Math.floor(number / unit) : Math.round(number / unit)) * unit;
			return numeric(number => (step > 0 ? roundBy(number, step) : roundBy(number, 1 / 10 ** precision)), step > 0 ? '' : String(precision));
		}
		case 'wholesale': {
			const lines = p('table')
				.split(/\r?\n/)
				.map(line => line.trim())
				.filter(Boolean)
				.map(line => {
					const index = line.indexOf(':');
					return { max: parseNumber(line.slice(0, index)), modifier: line.slice(index + 1) };
				})
				.filter(line => Number.isFinite(line.max) && line.modifier)
				.sort((a, b) => a.max - b.max);
			return numeric(number => {
				const rule = lines.find(line => number < line.max);
				return rule ? applyModifier(number, rule.modifier) : number;
			}, p('precision'));
		}
		case 'random': {
			const min = parseNumber(p('min')) || 0;
			const max = parseNumber(p('max')) || 0;
			const decimals = /[.,]/.test(p('min') + p('max'));
			const random = min + Math.random() * (max - min);
			return { value: decimals ? random.toFixed(2) : String(Math.round(random)) };
		}
		case 'currency': {
			const rate = parseNumber(p('rate'));
			return rate ? numeric(number => number * rate, p('precision')) : { value };
		}
		case 'nl2br':
			return { value: value.replace(/\r?\n/g, '<br>') };
		case 'stripTags':
			return { value: stripTags(value) };
		case 'htmlEncode':
			return { value: encodeHtml(value) };
		case 'htmlDecode':
			return { value: decodeHtml(value) };
		case 'urlEncode':
			return { value: encodeURIComponent(value) };
		case 'urlDecode':
			try {
				return { value: decodeURIComponent(value) };
			} catch {
				return { value };
			}
		case 'replaceIf':
			if (matches(value, p('operator'), p('value'))) return { value: fillTemplate(p('replace'), value, ctx) };
			return { value: p('else') ? fillTemplate(p('else'), value, ctx) : value };
		case 'ifTable': {
			for (const line of p('table').split(/\r?\n/)) {
				const match = IF_TABLE_LINE.exec(line);
				if (!match) continue;
				const [, operator, test, result] = match;
				if (matches(value, IF_OPERATOR[operator], test.replace(/\{current\}/g, value))) return { value: fillTemplate(result.trim(), value, ctx) };
			}
			return { value: p('default') ? fillTemplate(p('default'), value, ctx) : value };
		}
		case 'skip':
			return matches(value, p('operator'), p('value')) ? { value, skip: `пропущено функцією: «${value || 'порожньо'}»` } : { value };
		case 'keepIf':
			return matches(value, p('operator'), p('value')) ? { value } : { value, skip: `не відповідає умові: «${value || 'порожньо'}»` };
		case 'deleteIf':
			return matches(value, p('operator'), p('value')) ? { value, deleteAction: (p('action') as FnResult['deleteAction']) || 'disable' } : { value };
		case 'date': {
			const date = parseDate(value, p('from'));
			return { value: date ? formatDate(date, p('to')) : value };
		}
		case 'status':
			return { value: value.trim() === '' ? '' : TRUE_WORDS.includes(value.trim().toLowerCase()) ? '1' : '0' };
		default:
			return { value };
	}
};
