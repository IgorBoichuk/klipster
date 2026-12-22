'use client';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { adminFetch, invalidateReference } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, HelpPanel, Hint, inputClass } from '@/shared/admin/ui';
import { ProfileBar } from '@/shared/admin/ProfileBar';
import { SearchSelect, type SearchOption } from '@/shared/admin/SearchSelect';
import {
	API_AUTH_HELP,
	ENTITY_HELP,
	FUNCTIONS_HELP,
	IMAGE_HELP,
	MAPPING_HELP,
	MISSING_HELP,
	OPTION_HELP,
	PROFILE_HELP,
	READ_HELP,
	SIMULATION_HELP,
	SOURCE_HELP,
} from '@/shared/admin/ieHelp';
import { cn } from '@/config';
import { FunctionsEditor } from './FunctionsEditor';
import { CategoryBindings } from './CategoryBindings';
import { ReportViewer } from './ReportViewer';
import type {
	ColumnMapping,
	ImportEntity,
	ImportJob,
	ImportOptions,
	ImportPreview,
	ImportProfile,
	ImportProfileSettings,
	ReadSettings,
	SourceInfo,
	SourceSettings,
	SourceType,
	TargetOption,
	TransformStep,
} from '@/types/importExport';

// ---------- довідники ----------

export const ENTITY_LABEL: Record<ImportEntity, string> = {
	products: 'Товари',
	productUpdate: 'Швидке оновлення товарів',
	categories: 'Категорії',
	manufacturers: 'Бренди',
	attributes: 'Характеристики',
	filters: 'Фільтри',
	reviews: 'Відгуки',
	customers: 'Клієнти',
	orders: 'Замовлення',
	orderStatus: 'Статуси замовлень і ЕН',
	pages: 'Сторінки сайту',
};

const PRODUCT_KEYS = [
	{ value: 'sku', label: 'Артикул', needs: ['f:sku'] },
	{ value: 'brandSku', label: 'Бренд + артикул', needs: ['f:manufacturer', 'f:sku'] },
	{ value: 'model', label: 'Модель', needs: ['f:model'] },
	{ value: 'id', label: 'ID товару', needs: ['f:id'] },
	{ value: 'ean', label: 'EAN (штрихкод)', needs: ['f:ean'] },
	{ value: 'upc', label: 'UPC', needs: ['f:upc'] },
	{ value: 'mpn', label: 'MPN', needs: ['f:mpn'] },
	{ value: 'name', label: 'Назва', needs: ['f:name'] },
];

const MATCH_KEYS: Record<ImportEntity, Array<{ value: string; label: string; needs: string[] }>> = {
	products: PRODUCT_KEYS,
	productUpdate: PRODUCT_KEYS.filter(key => key.value !== 'name' && key.value !== 'brandSku' && key.value !== 'upc' && key.value !== 'mpn'),
	categories: [
		{ value: 'id', label: 'ID категорії (зміна шляху перейменовує / переносить)', needs: ['f:id'] },
		{ value: 'path', label: 'Шлях «Розділ > Категорія»', needs: ['f:path'] },
	],
	manufacturers: [
		{ value: 'id', label: 'ID', needs: ['f:id'] },
		{ value: 'name', label: 'Назва', needs: ['f:name'] },
	],
	attributes: [
		{ value: 'id', label: 'ID', needs: ['f:id'] },
		{ value: 'name', label: 'Назва', needs: ['f:name'] },
		{ value: 'groupName', label: 'Група + назва', needs: ['f:group', 'f:name'] },
	],
	filters: [
		{ value: 'groupName', label: 'Група + назва', needs: ['f:group', 'f:name'] },
		{ value: 'id', label: 'ID', needs: ['f:id'] },
	],
	reviews: [{ value: 'id', label: 'ID відгуку', needs: [] }],
	customers: [
		{ value: 'email', label: 'Email', needs: ['f:email'] },
		{ value: 'telephone', label: 'Телефон', needs: ['f:telephone'] },
		{ value: 'id', label: 'ID', needs: ['f:id'] },
	],
	orders: [{ value: 'id', label: 'Номер замовлення', needs: [] }],
	orderStatus: [{ value: 'id', label: 'Номер замовлення', needs: ['f:id'] }],
	pages: [
		{ value: 'slug', label: 'Адреса', needs: ['f:slug'] },
		{ value: 'id', label: 'ID', needs: ['f:id'] },
	],
};

const SOURCE_TYPES: Array<{ value: SourceType; label: string }> = [
	{ value: 'file', label: 'Файл з комп’ютера' },
	{ value: 'url', label: 'Посилання' },
	{ value: 'ftp', label: 'FTP' },
	{ value: 'api', label: 'API' },
	{ value: 'path', label: 'Файл на сервері' },
];

const DEFAULT_READ: ReadSettings = {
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

const DEFAULT_OPTIONS = (entity: ImportEntity): ImportOptions => ({
	matchBy: MATCH_KEYS[entity][0].value,
	matchMode: 'equals',
	createNew: false,
	updateExisting: true,
	skipEmpty: true,
	createMissing: true,
	quantityMode: 'replace',
	includeParents: 'none',
	filterToCategory: false,
	label: '',
	statusOnUpdate: '',
	missing: { mode: 'none', action: 'disable', scope: 'any', scopeLabel: '', keepSkipped: true },
	images: {
		download: true,
		exists: 'rename',
		notFound: 'continue',
		folder: '',
		keepPath: false,
		removePath: '',
		nameParam: '',
		maxWidth: 0,
		maxHeight: 0,
	},
	bindings: { mode: 'mixed', map: {} },
});

const formatSize = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.ceil(bytes / 1024)} КБ`);
const isProducts = (entity: ImportEntity) => entity === 'products' || entity === 'productUpdate';

export const Stat = ({ label, value, tone }: { label: string; value: number; tone?: 'green' | 'amber' | 'red' }) => (
	<div
		className={cn(
			'rounded-lg border px-3 py-2',
			tone === 'green' && 'border-green-200 bg-green-50',
			tone === 'amber' && 'border-amber-200 bg-amber-50',
			tone === 'red' && 'border-red-200 bg-red-50',
			!tone && 'border-slate-200 bg-slate-50'
		)}
	>
		<div className='text-xs 3xl:text-base text-slate-500'>{label}</div>
		<div className='text-lg 3xl:text-2xl font-semibold'>{value.toLocaleString('uk-UA')}</div>
	</div>
);

const IssueList = ({ issues, total }: { issues: Array<{ line: number; message: string }>; total: number }) =>
	issues.length ? (
		<details className='rounded-lg border border-red-200 bg-red-50 p-3 text-sm 3xl:text-lg' open={issues.length <= 10}>
			<summary className='cursor-pointer font-medium text-red-800'>Зауваження: {total}</summary>
			<ul className='mt-2 grid max-h-72 gap-1 overflow-y-auto'>
				{issues.map((issue, index) => (
					<li key={index}>
						<span className='text-slate-500'>{issue.line === 1 ? 'Колонки' : issue.line === 0 ? 'Увага' : `Рядок ${issue.line}`}:</span>{' '}
						{issue.message}
					</li>
				))}
			</ul>
			{total > issues.length && <p className='pt-2 text-slate-500'>…і ще {total - issues.length}</p>}
		</details>
	) : null;

/** Підрозділ налаштувань, що розгортається */
const Section = ({ title, children, defaultOpen = false, badge }: { title: string; children: ReactNode; defaultOpen?: boolean; badge?: string }) => (
	<details open={defaultOpen} className='group rounded-lg border border-slate-200'>
		<summary className='flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm 3xl:text-lg font-medium text-slate-800 select-none [&::-webkit-details-marker]:hidden'>
			<span className='text-xs text-slate-400 transition-transform group-open:rotate-90'>▶</span>
			{title}
			{badge && <span className='rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900'>{badge}</span>}
		</summary>
		<div className='border-t border-slate-100 p-3'>{children}</div>
	</details>
);

// ---------- співставлення ----------

interface MappingRow {
	name: string;
	samples: string[];
	filled: number | null; // null — колонки немає в поточному файлі (є лише в профілі)
	extra?: boolean;
}

const TargetSelect = ({
	column,
	value,
	targets,
	onChange,
}: {
	column: string;
	value: string;
	targets: TargetOption[];
	onChange: (value: string) => void;
}) => {
	// Поля в порядку груп («Поля товару», «Характеристики»…) — так їх і показує список
	const options = useMemo<SearchOption[]>(() => {
		const order: string[] = [];
		for (const target of targets) if (!order.includes(target.group)) order.push(target.group);
		return order.flatMap(group =>
			targets
				.filter(target => target.group === group)
				.map(target => ({ value: target.value, label: target.label, group, suffix: target.required ? ' *' : '' }))
		);
	}, [targets]);
	const canCreate = targets.some(target => target.group === 'Характеристики');
	const newName = column
		.replace(/^.*\[(.+?)\]$/, '$1')
		.replace(/^.*\//, '')
		.replace(/^характеристика\s*:\s*/i, '')
		.trim()
		.slice(0, 64);
	// Нова характеристика: з назвою колонки або з тим, що введено в пошук
	const extra = useCallback(
		(query: string): SearchOption[] => {
			if (!canCreate) return [];
			const names = [...new Set([query.slice(0, 64), newName].filter(Boolean))];
			return names.map(name => ({ value: `n:${name}`, label: `+ Створити «${name}»`, group: 'Нова характеристика' }));
		},
		[canCreate, newName]
	);

	return (
		<SearchSelect
			value={value}
			options={options}
			onChange={onChange}
			emptyLabel='— не імпортувати —'
			extra={extra}
			unknownLabel={current => (current.startsWith('n:') ? `+ Створити «${current.slice(2)}»` : `Невідоме поле (${current})`)}
			className={value ? 'border-amber-400 bg-amber-50' : ''}
			ariaLabel={`Поле для колонки ${column}`}
		/>
	);
};

/** Значення за замовчуванням: поле → значення */
const DefaultsEditor = ({
	defaults,
	targets,
	onChange,
}: {
	defaults: Record<string, string>;
	targets: TargetOption[];
	onChange: (value: Record<string, string>) => void;
}) => {
	const entries = Object.entries(defaults);
	const free = targets.filter(target => target.group !== 'Характеристики' && !(target.value in defaults) && target.value !== 'f:photos');
	const label = (value: string) => targets.find(target => target.value === value)?.label ?? value;
	return (
		<div className='grid gap-2'>
			{entries.map(([target, value]) => (
				<div key={target} className='flex flex-wrap items-center gap-2'>
					<span className='w-56 text-sm 3xl:text-lg'>{label(target)}</span>
					<input value={value} onChange={event => onChange({ ...defaults, [target]: event.target.value })} className={cn(inputClass, 'max-w-sm')} />
					{targets.find(item => item.value === target)?.help && <Hint>{targets.find(item => item.value === target)!.help}</Hint>}
					<Button
						variant='ghost'
						className='px-2 py-1 text-red-700'
						onClick={() => onChange(Object.fromEntries(entries.filter(([key]) => key !== target)))}
						aria-label='Прибрати'
					>
						✕
					</Button>
				</div>
			))}
			<div className='max-w-sm'>
				<SearchSelect
					value=''
					options={free.map(target => ({ value: target.value, label: target.label, group: target.group }))}
					onChange={target => target && onChange({ ...defaults, [target]: '' })}
					placeholder='+ Значення за замовчуванням для поля…'
					ariaLabel='Додати значення за замовчуванням'
				/>
			</div>
		</div>
	);
};

// ---------- панель імпорту ----------

export const ImportPanel = () => {
	const [profiles, setProfiles] = useState<ImportProfile[]>([]);
	const [profileId, setProfileId] = useState(0);
	const [profileName, setProfileName] = useState('');
	const [entity, setEntity] = useState<ImportEntity>('products');
	const [sourceSettings, setSourceSettings] = useState<SourceSettings>({ type: 'file' });
	const [file, setFile] = useState<File | null>(null);
	const [serverFiles, setServerFiles] = useState<{ folder: string; files: Array<{ name: string; size: number; updatedAt: string }> } | null>(null);
	const [source, setSource] = useState<SourceInfo | null>(null);
	const [read, setRead] = useState<ReadSettings>(DEFAULT_READ);
	const [readDirty, setReadDirty] = useState(false);
	const [functions, setFunctions] = useState<TransformStep[]>([]);
	const [functionsDirty, setFunctionsDirty] = useState(false);
	const [targets, setTargets] = useState<TargetOption[]>([]);
	const [mapping, setMapping] = useState<ColumnMapping>({});
	const [defaults, setDefaults] = useState<Record<string, string>>({});
	const [options, setOptions] = useState<ImportOptions>(DEFAULT_OPTIONS('products'));
	const [onlyMapped, setOnlyMapped] = useState(false);
	const [preview, setPreview] = useState<ImportPreview | null>(null);
	const [job, setJob] = useState<ImportJob | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [busy, setBusy] = useState<string | null>(null);

	const loadProfiles = useCallback(async () => {
		const list = await adminFetch<Array<ImportProfile | { kind: 'export' }>>('GET', '/ie-profiles');
		setProfiles(list.filter((profile): profile is ImportProfile => profile.kind === 'import'));
	}, []);

	const loadJob = useCallback(async () => {
		const result = await adminFetch<{ job: ImportJob | null }>('GET', '/import');
		setJob(result.job);
		return result.job;
	}, []);

	useEffect(() => {
		loadProfiles().catch(err => setError((err as Error).message));
		loadJob().catch(() => undefined);
	}, [loadProfiles, loadJob]);

	// Поля бази для вибору (без файлу — щоб показати збережений профіль)
	useEffect(() => {
		adminFetch<TargetOption[]>('GET', `/import/targets?entity=${entity}`)
			.then(setTargets)
			.catch(err => setError((err as Error).message));
	}, [entity]);

	useEffect(() => {
		if (sourceSettings.type !== 'path' || serverFiles) return;
		adminFetch<typeof serverFiles>('GET', '/import/server-files')
			.then(setServerFiles)
			.catch(err => setError((err as Error).message));
	}, [sourceSettings.type, serverFiles]);

	const isActive = job?.status === 'running' || job?.status === 'paused';
	useEffect(() => {
		if (!isActive) return;
		const timer = setInterval(() => {
			loadJob()
				.then(next => {
					if (next && next.status !== 'running' && next.status !== 'paused') invalidateReference();
				})
				.catch(() => undefined);
		}, 1500);
		return () => clearInterval(timer);
	}, [isActive, loadJob]);

	// Будь-яка зміна налаштувань робить попередню перевірку неактуальною
	useEffect(() => setPreview(null), [mapping, options, entity, read, functions, defaults, source?.token]);

	const settings = (): ImportProfileSettings => ({
		entity,
		source: sourceSettings,
		read,
		functions,
		extraFields: functions.map(step => step.target).filter(Boolean),
		mapping,
		defaults: Object.fromEntries(Object.entries(defaults).filter(([, value]) => value !== '')),
		options,
	});

	const applyProfile = (profile: ImportProfile | null) => {
		setProfileId(profile?.id ?? 0);
		setProfileName(profile?.name ?? '');
		setSource(null);
		setFile(null);
		setPreview(null);
		setError(null);
		const saved = profile?.settings;
		const nextEntity = saved?.entity ?? 'products';
		setEntity(nextEntity);
		setSourceSettings(saved?.source ?? { type: 'file' });
		setRead(saved?.read ?? DEFAULT_READ);
		setFunctions(saved?.functions ?? []);
		setMapping(saved?.mapping ?? {});
		setDefaults(saved?.defaults ?? {});
		setOptions({ ...DEFAULT_OPTIONS(nextEntity), ...(saved?.options ?? {}) });
		setReadDirty(false);
		setFunctionsDirty(false);
	};

	/** Новий файл: колонки з профілю зберігають своє співставлення, решта — автоматично (лише без профілю) */
	const acceptSource = (info: SourceInfo) => {
		setSource(info);
		setTargets(info.targets);
		setReadDirty(false);
		setFunctionsDirty(false);
		if (info.xml && info.xml.itemPath !== read.itemPath) setRead(previous => ({ ...previous, itemPath: info.xml!.itemPath }));
		setMapping(previous => {
			const next: ColumnMapping = {};
			const fromProfile = profileId > 0;
			for (const column of info.columns) {
				next[column.name] = column.name in previous ? previous[column.name] : fromProfile ? '' : (info.suggested[column.name] ?? '');
			}
			// Колонки профілю, яких немає у файлі, лишаються (щоб не загубити налаштування)
			for (const [column, target] of Object.entries(previous)) if (!(column in next) && target) next[column] = target;
			return next;
		});
	};

	const withBusy = async (name: string, work: () => Promise<void>) => {
		setBusy(name);
		setError(null);
		setMessage(null);
		try {
			await work();
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setBusy(null);
		}
	};

	const readSource = () =>
		withBusy('read', async () => {
			if (sourceSettings.type !== 'file') {
				acceptSource(await adminFetch<SourceInfo>('POST', '/import/fetch', { settings: settings() }));
				return;
			}
			if (!file) throw new Error('Оберіть файл');
			const response = await fetch(`/api/admin/import/upload?${new URLSearchParams({ entity, name: file.name })}`, {
				method: 'POST',
				headers: { 'content-type': 'application/octet-stream' },
				body: file,
				cache: 'no-store',
			});
			const data = await response.json().catch(() => null);
			if (response.status === 401) window.location.href = '/admin/login?next=/admin/import';
			if (!response.ok) throw new Error(data?.error ?? `Помилка ${response.status}`);
			// Нестандартні налаштування читання чи функції — одразу перечитуємо з ними
			const custom = JSON.stringify(read) !== JSON.stringify({ ...DEFAULT_READ, itemPath: read.itemPath }) || functions.length > 0 || read.itemPath;
			acceptSource(
				custom
					? await adminFetch<SourceInfo>('POST', '/import/analyze', { token: (data as SourceInfo).token, settings: settings() })
					: (data as SourceInfo)
			);
		});

	const reanalyze = (patch?: Partial<ReadSettings>) =>
		withBusy('read', async () => {
			if (!source) return;
			const next = { ...settings(), read: { ...read, ...patch } };
			if (patch) setRead(next.read);
			acceptSource(await adminFetch<SourceInfo>('POST', '/import/analyze', { token: source.token, settings: next }));
		});

	const changeRead = (patch: Partial<ReadSettings>) => {
		setRead(previous => ({ ...previous, ...patch }));
		setReadDirty(true);
	};

	const autoMap = () => {
		if (!source) return;
		setMapping(previous => {
			const next = { ...previous };
			const used = new Set(Object.values(next).filter(target => target.startsWith('f:') && target !== 'f:photos'));
			for (const [column, target] of Object.entries(source.suggested)) {
				if (next[column] || !target || used.has(target)) continue;
				next[column] = target;
				if (target.startsWith('f:') && target !== 'f:photos') used.add(target);
			}
			return next;
		});
	};

	const request = () => ({ token: source?.token, settings: settings(), profileName });

	const check = () =>
		withBusy('preview', async () => {
			setPreview((await adminFetch<{ preview: ImportPreview }>('POST', '/import/preview', request())).preview);
		});

	const run = () => {
		if (!preview) return;
		const removals = (preview.removals ?? []).reduce((sum, group) => sum + group.count, 0);
		const text = [
			`Записати зміни в базу? Буде створено ${preview.create} і оновлено ${preview.update}.`,
			removals ? `УВАГА: ${removals} товарів буде вимкнено / обнулено / видалено.` : '',
			'Скасувати це не можна — для резервної копії зробіть експорт.',
		]
			.filter(Boolean)
			.join('\n');
		if (!window.confirm(text)) return;
		withBusy('run', async () => {
			const result = await adminFetch<{ job: ImportJob }>('POST', '/import/run', request());
			setJob(result.job);
			setPreview(null);
		});
	};

	const cancel = async () => {
		if (!window.confirm('Зупинити імпорт? Вже записане лишиться зміненим.')) return;
		try {
			setJob((await adminFetch<{ job: ImportJob }>('POST', '/import/cancel')).job);
		} catch (err) {
			setError((err as Error).message);
		}
	};

	const pause = async (value: boolean) => {
		try {
			setJob((await adminFetch<{ job: ImportJob }>('POST', '/import/pause', { pause: value })).job);
		} catch (err) {
			setError((err as Error).message);
		}
	};

	const loadCategoryValues = async () => {
		const columns = Object.entries(mapping)
			.filter(([, target]) => target === 'f:categories' || target === 'f:mainCategory')
			.map(([column]) => column);
		const result = await adminFetch<{ values: Array<{ value: string; count: number }> }>('POST', '/import/values', {
			token: source?.token,
			settings: settings(),
			columns,
		});
		return result.values;
	};

	// Рядки таблиці співставлення: колонки файлу + збережені в профілі
	const rows: MappingRow[] = useMemo(() => {
		const list: MappingRow[] = source
			? source.columns.map(column => ({ name: column.name, samples: column.samples, filled: column.filled, extra: column.extra }))
			: [];
		const inFile = new Set(list.map(row => row.name));
		for (const [column, target] of Object.entries(mapping)) if (!inFile.has(column) && target) list.push({ name: column, samples: [], filled: null });
		return onlyMapped ? list.filter(row => mapping[row.name]) : list;
	}, [source, mapping, onlyMapped]);

	const updateOptions = (patch: Partial<ImportOptions>) => setOptions(previous => ({ ...previous, ...patch }));
	const updateMissing = (patch: Partial<ImportOptions['missing']>) =>
		setOptions(previous => ({ ...previous, missing: { ...previous.missing, ...patch } }));
	const updateImages = (patch: Partial<ImportOptions['images']>) =>
		setOptions(previous => ({ ...previous, images: { ...previous.images, ...patch } }));
	const updateSource = (patch: Partial<SourceSettings>) => setSourceSettings(previous => ({ ...previous, ...patch }));
	const updateApi = (patch: Partial<NonNullable<SourceSettings['api']>>) =>
		setSourceSettings(previous => ({ ...previous, api: { url: '', auth: '', authUrl: '', field: '', ...previous.api, ...patch } }));

	const mappedTargets = new Set(
		Object.entries(mapping)
			.filter(([column, target]) => target && (!source || source.columns.some(item => item.name === column)))
			.map(([, target]) => target)
			.concat(
				Object.entries(defaults)
					.filter(([, value]) => value !== '')
					.map(([target]) => target)
			)
	);
	const mappedCount = Object.values(mapping).filter(Boolean).length;
	const matchKey = MATCH_KEYS[entity].find(item => item.value === options.matchBy) ?? MATCH_KEYS[entity][0];
	const keyMissing = matchKey.needs.filter(target => !mappedTargets.has(target));
	const targetOf = (value: string) => targets.find(target => target.value === value);
	const targetLabel = (value: string) => targetOf(value)?.label ?? (value.startsWith('n:') ? `Нова: ${value.slice(2)}` : value);
	const duplicates = Object.entries(
		Object.values(mapping)
			.filter(target => target.startsWith('f:') && !['f:photos', 'f:categories', 'f:images', 'f:filters', 'f:related'].includes(target))
			.reduce<Record<string, number>>((acc, target) => ({ ...acc, [target]: (acc[target] ?? 0) + 1 }), {})
	)
		.filter(([, count]) => count > 1)
		.map(([target]) => targetLabel(target));
	const products = isProducts(entity);
	const hasCategories = mappedTargets.has('f:categories') || mappedTargets.has('f:mainCategory');
	const hasImages = mappedTargets.has('f:image') || mappedTargets.has('f:images') || mappedTargets.has('f:photos');
	const canRead =
		sourceSettings.type === 'file'
			? Boolean(file)
			: sourceSettings.type === 'api'
				? Boolean(sourceSettings.api?.url)
				: sourceSettings.type === 'path'
					? Boolean(sourceSettings.path)
					: Boolean(sourceSettings.url?.trim());

	return (
		<div className='grid gap-4'>
			<Card title='Профіль імпорту'>
				<HelpPanel title='Що зберігає профіль'>{PROFILE_HELP}</HelpPanel>
				<ProfileBar<ImportProfile>
					kind='import'
					profiles={profiles}
					selectedId={profileId}
					onSelect={applyProfile}
					onDetach={() => setProfileId(0)}
					getSettings={settings}
					onSaved={profile => {
						setProfileId(profile.id);
						setProfileName(profile.name);
						loadProfiles().catch(() => undefined);
					}}
					onDeleted={() => {
						applyProfile(null);
						loadProfiles().catch(() => undefined);
					}}
					onError={setError}
					onMessage={setMessage}
				/>
			</Card>

			<Card title='1. Джерело'>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field
						label='Що імпортуємо'
						htmlFor='import-entity'
						help={
							<ul>
								{(Object.keys(ENTITY_LABEL) as ImportEntity[]).map(key => (
									<li key={key}>
										<b>{ENTITY_LABEL[key]}</b> — {ENTITY_HELP[key]}
									</li>
								))}
							</ul>
						}
					>
						<select
							id='import-entity'
							value={entity}
							onChange={event => {
								const next = event.target.value as ImportEntity;
								setEntity(next);
								setOptions(DEFAULT_OPTIONS(next));
								setMapping({});
								setDefaults({});
								setSource(null);
							}}
							className={inputClass}
						>
							{(Object.keys(ENTITY_LABEL) as ImportEntity[]).map(key => (
								<option key={key} value={key}>
									{ENTITY_LABEL[key]}
								</option>
							))}
						</select>
						<p className='text-xs 3xl:text-base text-slate-500'>{ENTITY_HELP[entity]}</p>
					</Field>
					<Field label='Звідки' help={SOURCE_HELP[sourceSettings.type]}>
						<div className='flex flex-wrap gap-x-4 gap-y-1 py-2'>
							{SOURCE_TYPES.map(type => (
								<label key={type.value} className='inline-flex items-center gap-2 text-sm 3xl:text-lg'>
									<input
										type='radio'
										checked={sourceSettings.type === type.value}
										onChange={() => setSourceSettings(previous => ({ ...previous, type: type.value }))}
										className='accent-amber-500'
									/>
									{type.label}
								</label>
							))}
						</div>
					</Field>

					{sourceSettings.type === 'file' && (
						<Field key='file' label='Файл' help={SOURCE_HELP.file} htmlFor='import-file' className='md:col-span-2'>
							<input
								id='import-file'
								type='file'
								accept='.xlsx,.csv,.tsv,.xml,.yml,.txt,.json,.zip,.gz'
								onChange={event => setFile(event.target.files?.[0] ?? null)}
								className='block w-full text-sm 3xl:text-lg file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-4 file:py-2 file:text-sm hover:file:bg-slate-50'
							/>
						</Field>
					)}
					{(sourceSettings.type === 'url' || sourceSettings.type === 'ftp') && (
						<Field
							key='url'
							label={sourceSettings.type === 'ftp' ? 'FTP-адреса файлу' : 'Посилання на файл'}
							help={SOURCE_HELP[sourceSettings.type]}
							htmlFor='import-url'
							className='md:col-span-2'
						>
							<input
								id='import-url'
								value={sourceSettings.url ?? ''}
								onChange={event => updateSource({ url: event.target.value })}
								placeholder={sourceSettings.type === 'ftp' ? 'ftp://логін:пароль@ftp.supplier.com/price.csv' : 'https://supplier.com/price.xml'}
								className={inputClass}
								autoComplete='off'
							/>
						</Field>
					)}
					{sourceSettings.type === 'api' && (
						<>
							<Field label='Адреса API' help='Адреса, що повертає дані: JSON, XML або CSV.' className='md:col-span-2'>
								<input
									value={sourceSettings.api?.url ?? ''}
									onChange={event => updateApi({ url: event.target.value })}
									placeholder='https://api.supplier.com/v1/products'
									className={inputClass}
								/>
							</Field>
							<Field label='Авторизація' help={API_AUTH_HELP}>
								<textarea
									value={sourceSettings.api?.auth ?? ''}
									rows={2}
									onChange={event => updateApi({ auth: event.target.value })}
									placeholder='Bearer ТОКЕН або логін:пароль'
									className={cn(inputClass, 'font-mono')}
									autoComplete='off'
								/>
							</Field>
							<div className='grid gap-3'>
								<Field
									label='Адреса авторизації (необов’язково)'
									help='Якщо API спершу видає токен: сюди надсилається запит з авторизацією, токен з відповіді використовується для даних.'
								>
									<input
										value={sourceSettings.api?.authUrl ?? ''}
										onChange={event => updateApi({ authUrl: event.target.value })}
										placeholder='https://api.supplier.com/auth'
										className={inputClass}
									/>
								</Field>
								<Field
									label='Поле з даними (необов’язково)'
									help='Де у відповіді JSON масив товарів: data, data/items, result.products. Порожньо — знайдеться автоматично.'
								>
									<input
										value={sourceSettings.api?.field ?? ''}
										onChange={event => updateApi({ field: event.target.value })}
										placeholder='data/items'
										className={inputClass}
									/>
								</Field>
							</div>
						</>
					)}
					{sourceSettings.type === 'path' && (
						<Field
							label='Файл у папці імпорту'
							help={SOURCE_HELP.path}
							hint={serverFiles ? `Папка: ${serverFiles.folder}` : undefined}
							className='md:col-span-2'
						>
							<div className='flex gap-2'>
								<select value={sourceSettings.path ?? ''} onChange={event => updateSource({ path: event.target.value })} className={inputClass}>
									<option value=''>{serverFiles?.files.length ? '— оберіть файл —' : 'папка порожня'}</option>
									{sourceSettings.path && !serverFiles?.files.some(item => item.name === sourceSettings.path) && (
										<option value={sourceSettings.path}>{sourceSettings.path}</option>
									)}
									{serverFiles?.files.map(item => (
										<option key={item.name} value={item.name}>
											{item.name} · {formatSize(item.size)} · {new Date(item.updatedAt).toLocaleString('uk-UA')}
										</option>
									))}
								</select>
								<Button onClick={() => setServerFiles(null)}>Оновити</Button>
							</div>
						</Field>
					)}
				</div>

				<div className='flex flex-wrap items-center gap-3 pt-4'>
					<Button variant='primary' onClick={readSource} disabled={busy !== null || isActive || !canRead}>
						{busy === 'read' ? 'Читання…' : sourceSettings.type === 'file' ? 'Прочитати файл' : 'Завантажити й прочитати'}
					</Button>
					{source && (
						<span className='text-sm 3xl:text-lg text-slate-600'>
							{source.fileName} · {source.format.toUpperCase()} · {formatSize(source.size)} · рядків: {source.rows.toLocaleString('uk-UA')}
							{source.totalRows !== source.rows && ` з ${source.totalRows.toLocaleString('uk-UA')}`} · колонок: {source.columns.length}
							{source.encoding && ` · ${source.encoding}`}
							{source.delimiter && ` · роздільник «${source.delimiter === '\t' ? 'Tab' : source.delimiter}»`}
						</span>
					)}
				</div>

				<div className='pt-4'>
					<Section title='Налаштування читання файлу' badge={readDirty ? 'змінено' : undefined}>
						<div className='grid gap-3 md:grid-cols-3'>
							<Field label='Формат' help={READ_HELP.format}>
								<select
									value={read.format}
									onChange={event => changeRead({ format: event.target.value as ReadSettings['format'] })}
									className={inputClass}
								>
									<option value='auto'>Автоматично</option>
									<option value='xlsx'>XLSX</option>
									<option value='csv'>CSV / TXT</option>
									<option value='xml'>XML / YML</option>
									<option value='json'>JSON</option>
								</select>
							</Field>
							<Field label='Кодування' help={READ_HELP.encoding}>
								<select
									value={read.encoding}
									onChange={event => changeRead({ encoding: event.target.value as ReadSettings['encoding'] })}
									className={inputClass}
								>
									<option value='auto'>Автоматично</option>
									<option value='utf-8'>UTF-8</option>
									<option value='windows-1251'>Windows-1251</option>
									<option value='koi8-u'>KOI8-U</option>
									<option value='utf-16le'>UTF-16</option>
									<option value='iso-8859-1'>ISO-8859-1</option>
								</select>
							</Field>
							<Field label='Роздільник CSV' help={READ_HELP.delimiter}>
								<select
									value={read.delimiter}
									onChange={event => changeRead({ delimiter: event.target.value as ReadSettings['delimiter'] })}
									className={inputClass}
								>
									<option value='auto'>Автоматично</option>
									<option value=';'>; крапка з комою</option>
									<option value=','>, кома</option>
									<option value={'\t'}>табуляція</option>
									<option value='|'>| вертикальна риска</option>
								</select>
							</Field>
							<Field label='Лапки CSV' help={READ_HELP.quote}>
								<select
									value={read.quote}
									onChange={event => changeRead({ quote: event.target.value as ReadSettings['quote'] })}
									className={inputClass}
								>
									<option value='"'>&quot; подвійні</option>
									<option value="'">&apos; одинарні</option>
								</select>
							</Field>
							{source?.sheets && source.sheets.length > 1 && (
								<Field label='Аркуш Excel' help={READ_HELP.sheet}>
									<select value={read.sheet || source.sheets[0]} onChange={event => reanalyze({ sheet: event.target.value })} className={inputClass}>
										{source.sheets.map(sheet => (
											<option key={sheet} value={sheet}>
												{sheet}
											</option>
										))}
									</select>
								</Field>
							)}
							{source?.xml ? (
								<Field label={source.format === 'json' ? 'Масив товарів у JSON' : 'Елемент XML з одним товаром'} help={READ_HELP.itemPath}>
									<select value={source.xml.itemPath} onChange={event => reanalyze({ itemPath: event.target.value })} className={inputClass}>
										{source.xml.candidates.map(item => (
											<option key={item.path} value={item.path}>
												{item.path} ({item.count.toLocaleString('uk-UA')})
											</option>
										))}
									</select>
								</Field>
							) : (
								<Field label='Елемент товару XML / JSON' help={READ_HELP.itemPath}>
									<input
										value={read.itemPath}
										onChange={event => changeRead({ itemPath: event.target.value })}
										placeholder='автоматично'
										className={inputClass}
									/>
								</Field>
							)}
							<Field label='Роздільник кількох значень' help={READ_HELP.multiSeparator}>
								<input
									value={read.multiSeparator}
									onChange={event => changeRead({ multiSeparator: event.target.value })}
									placeholder='| (стандартний)'
									className={inputClass}
								/>
							</Field>
							<Field label='З рядка' help={READ_HELP.startRow}>
								<input
									type='number'
									value={read.startRow}
									onChange={event => changeRead({ startRow: Math.trunc(Number(event.target.value)) || 1 })}
									className={inputClass}
								/>
							</Field>
							<Field label='Не більше рядків' help={READ_HELP.maxRows}>
								<input
									type='number'
									min={0}
									value={read.maxRows}
									onChange={event => changeRead({ maxRows: Math.max(0, Math.trunc(Number(event.target.value)) || 0) })}
									className={inputClass}
								/>
							</Field>
							<div className='flex items-end pb-2'>
								<Checkbox
									checked={read.headerRow}
									onChange={value => changeRead({ headerRow: value })}
									label={
										<span className='inline-flex items-center gap-1.5'>
											Перший рядок — заголовки <Hint>{READ_HELP.headerRow}</Hint>
										</span>
									}
								/>
							</div>
						</div>
						{source && readDirty && (
							<div className='pt-3'>
								<Button variant='primary' onClick={() => reanalyze()} disabled={busy !== null}>
									{busy === 'read' ? 'Читання…' : 'Перечитати з новими налаштуваннями'}
								</Button>
							</div>
						)}
					</Section>
				</div>
			</Card>

			<Card title={`2. Функції перетворення (${functions.length})`}>
				<HelpPanel title='Що таке функції і як ними користуватися'>{FUNCTIONS_HELP}</HelpPanel>
				<FunctionsEditor
					steps={functions}
					columns={source?.columns.filter(column => !column.extra) ?? []}
					onChange={steps => {
						setFunctions(steps);
						setFunctionsDirty(true);
					}}
				/>
				{source && functionsDirty && (
					<div className='pt-3'>
						<Button variant='primary' onClick={() => reanalyze()} disabled={busy !== null}>
							{busy === 'read' ? 'Застосування…' : 'Застосувати функції до файлу'}
						</Button>
						<span className='pl-3 text-xs 3xl:text-base text-slate-500'>Оновить приклади значень і додаткові поля в співставленні</span>
					</div>
				)}
			</Card>

			<Card
				title={`3. Співставлення полів (${mappedCount})`}
				actions={
					<div className='flex flex-wrap items-center gap-3'>
						<Checkbox checked={onlyMapped} onChange={setOnlyMapped} label='Лише співставлені' />
						{source && <Button onClick={autoMap}>Доповнити автоматично</Button>}
						<Button variant='ghost' onClick={() => setMapping(previous => Object.fromEntries(Object.keys(previous).map(key => [key, ''])))}>
							Очистити
						</Button>
					</div>
				}
			>
				<HelpPanel title='Як співставляти колонки'>{MAPPING_HELP}</HelpPanel>
				{!rows.length ? (
					<p className='text-sm 3xl:text-lg text-slate-500'>Прочитайте файл — тут з’являться його колонки. Для кожної оберіть поле на сайті.</p>
				) : (
					<div className='overflow-x-auto'>
						<table className='w-full text-sm 3xl:text-lg'>
							<thead className='text-left text-slate-500'>
								<tr>
									<th className='py-2 pr-3 font-medium'>Колонка у файлі</th>
									<th className='py-2 pr-3 font-medium'>Приклади значень</th>
									<th className='w-[40%] py-2 font-medium'>Поле на сайті</th>
								</tr>
							</thead>
							<tbody>
								{rows.map(row => {
									const help = targetOf(mapping[row.name] ?? '')?.help;
									return (
										<tr key={row.name} className={cn('border-t border-slate-100 align-top', row.filled === null && 'opacity-60')}>
											<td className='py-2 pr-3 font-medium break-all'>
												{row.name}
												{row.extra && <span className='ml-1 rounded bg-sky-100 px-1.5 text-xs font-normal text-sky-800'>додаткове поле</span>}
												<div className='text-xs 3xl:text-base font-normal text-slate-500'>
													{row.filled === null ? (source ? 'немає в цьому файлі' : 'з профілю') : `заповнено: ${row.filled.toLocaleString('uk-UA')}`}
												</div>
											</td>
											<td className='py-2 pr-3 text-slate-600'>
												{row.samples.map((sample, index) => (
													<div key={index} className='line-clamp-1 break-all'>
														{sample}
													</div>
												))}
											</td>
											<td className='py-2'>
												<div className='flex items-center gap-2'>
													<TargetSelect
														column={row.name}
														value={mapping[row.name] ?? ''}
														targets={targets}
														onChange={value => setMapping(previous => ({ ...previous, [row.name]: value }))}
													/>
													{help && <Hint>{help}</Hint>}
												</div>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				)}
				{duplicates.length > 0 && (
					<div className='pt-3'>
						<Alert kind='info'>У поле «{duplicates.join('», «')}» співставлено кілька колонок — береться перше непорожнє значення.</Alert>
					</div>
				)}
				<div className='pt-4'>
					<Section title='Значення за замовчуванням' badge={Object.keys(defaults).length ? String(Object.keys(defaults).length) : undefined}>
						<p className='pb-2 text-xs 3xl:text-base text-slate-500'>Підставляються в порожні клітинки та для полів, яких у файлі немає.</p>
						<DefaultsEditor defaults={defaults} targets={targets} onChange={setDefaults} />
					</Section>
				</div>
			</Card>

			<Card title='4. Налаштування імпорту'>
				<div className='grid gap-3'>
					<Section title='Пошук і створення' defaultOpen>
						<div className='grid gap-3 md:grid-cols-2'>
							<Field
								label='Шукати наявні за'
								help={OPTION_HELP.matchBy}
								hint={keyMissing.length ? `Співставте поле: ${keyMissing.map(targetLabel).join(', ')}` : undefined}
								htmlFor='import-match'
							>
								<select
									id='import-match'
									value={options.matchBy}
									onChange={event => updateOptions({ matchBy: event.target.value })}
									className={inputClass}
								>
									{MATCH_KEYS[entity].map(item => (
										<option key={item.value} value={item.value}>
											{item.label}
										</option>
									))}
								</select>
							</Field>
							{products && (
								<Field label='Збіг ключа' help={OPTION_HELP.matchMode}>
									<select
										value={options.matchMode}
										onChange={event => updateOptions({ matchMode: event.target.value as ImportOptions['matchMode'] })}
										className={inputClass}
									>
										<option value='equals'>Дорівнює</option>
										<option value='contains'>Містить</option>
									</select>
								</Field>
							)}
							<div className='grid gap-2 content-start md:col-span-2'>
								{entity !== 'productUpdate' && entity !== 'orderStatus' && (
									<span className='inline-flex items-center gap-1.5'>
										<Checkbox checked={options.createNew} onChange={value => updateOptions({ createNew: value })} label='Створювати нові записи' />
										<Hint>{OPTION_HELP.createNew}</Hint>
									</span>
								)}
								{entity !== 'orders' && (
									<span className='inline-flex items-center gap-1.5'>
										<Checkbox
											checked={options.updateExisting}
											onChange={value => updateOptions({ updateExisting: value })}
											label='Оновлювати наявні'
										/>
										<Hint>{OPTION_HELP.updateExisting}</Hint>
									</span>
								)}
								<span className='inline-flex items-center gap-1.5'>
									<Checkbox
										checked={options.skipEmpty}
										onChange={value => updateOptions({ skipEmpty: value })}
										label='Порожні клітинки не змінюють значення'
									/>
									<Hint>{OPTION_HELP.skipEmpty}</Hint>
								</span>
								{['products', 'categories', 'attributes', 'filters'].includes(entity) && (
									<span className='inline-flex items-center gap-1.5'>
										<Checkbox
											checked={options.createMissing}
											onChange={value => updateOptions({ createMissing: value })}
											label='Створювати відсутні категорії, бренди, характеристики, фільтри, групи'
										/>
										<Hint>{OPTION_HELP.createMissing}</Hint>
									</span>
								)}
							</div>
						</div>
					</Section>

					{products && (
						<Section title='Товари: залишки, статус, категорії, мітка'>
							<div className='grid gap-3 md:grid-cols-2'>
								<Field label='Кількість з файлу' help={OPTION_HELP.quantityMode}>
									<select
										value={options.quantityMode}
										onChange={event => updateOptions({ quantityMode: event.target.value as ImportOptions['quantityMode'] })}
										className={inputClass}
									>
										<option value='replace'>Замінити</option>
										<option value='add'>Додати до наявної</option>
										<option value='subtract'>Відняти від наявної</option>
									</select>
								</Field>
								<Field label='Статус оновлених товарів' help={OPTION_HELP.statusOnUpdate}>
									<select
										value={options.statusOnUpdate}
										onChange={event => updateOptions({ statusOnUpdate: event.target.value as ImportOptions['statusOnUpdate'] })}
										className={inputClass}
									>
										<option value=''>Не змінювати</option>
										<option value='on'>Увімкнути</option>
										<option value='off'>Вимкнути</option>
									</select>
								</Field>
								{entity === 'products' && (
									<Field label='Батьківські категорії' help={OPTION_HELP.includeParents}>
										<select
											value={options.includeParents}
											onChange={event => updateOptions({ includeParents: event.target.value as ImportOptions['includeParents'] })}
											className={inputClass}
										>
											<option value='none'>Не додавати</option>
											<option value='parent'>Додати батьківську</option>
											<option value='all'>Додати всі до кореня</option>
										</select>
									</Field>
								)}
								<Field label='Мітка імпорту' help={OPTION_HELP.label}>
									<input
										value={options.label}
										onChange={event => updateOptions({ label: event.target.value })}
										placeholder='напр. Прайс [date]'
										className={inputClass}
									/>
								</Field>
								{entity === 'products' && (
									<span className='inline-flex items-center gap-1.5'>
										<Checkbox
											checked={options.filterToCategory}
											onChange={value => updateOptions({ filterToCategory: value })}
											label='Додавати фільтри товарів до їхніх категорій'
										/>
										<Hint>{OPTION_HELP.filterToCategory}</Hint>
									</span>
								)}
							</div>
						</Section>
					)}

					{products && (
						<Section title='Товари, яких немає у файлі' badge={options.missing.mode !== 'none' ? 'увімкнено' : undefined}>
							<HelpPanel title='Як це працює'>{MISSING_HELP}</HelpPanel>
							<div className='grid gap-3 md:grid-cols-2'>
								<Field label='Які товари' help={MISSING_HELP}>
									<select
										value={options.missing.mode}
										onChange={event => updateMissing({ mode: event.target.value as ImportOptions['missing']['mode'] })}
										className={inputClass}
									>
										<option value='none'>Не чіпати</option>
										<option value='missing'>Усі відсутні у файлі</option>
										<option value='missingBrand'>Відсутні — лише брендів з файлу</option>
										<option value='missingCategory'>Відсутні — лише категорій з файлу</option>
									</select>
								</Field>
								<Field label='Що зробити'>
									<select
										value={options.missing.action}
										onChange={event => updateMissing({ action: event.target.value as ImportOptions['missing']['action'] })}
										className={inputClass}
										disabled={options.missing.mode === 'none'}
									>
										<option value='disable'>Вимкнути</option>
										<option value='zero'>Кількість = 0</option>
										<option value='delete'>Видалити з бази</option>
									</select>
								</Field>
								<Field label='Серед товарів'>
									<select
										value={options.missing.scope}
										onChange={event => updateMissing({ scope: event.target.value as ImportOptions['missing']['scope'] })}
										className={inputClass}
										disabled={options.missing.mode === 'none'}
									>
										<option value='any'>Усіх</option>
										<option value='label'>Лише з міткою…</option>
										<option value='noLabel'>Лише без мітки</option>
									</select>
								</Field>
								{options.missing.scope === 'label' && (
									<Field label='Мітка' help='Точний текст мітки імпорту (поле import_batch), напр. мітка цього постачальника з попередніх імпортів.'>
										<input
											value={options.missing.scopeLabel}
											onChange={event => updateMissing({ scopeLabel: event.target.value })}
											className={inputClass}
										/>
									</Field>
								)}
								<span className='inline-flex items-center gap-1.5 md:col-span-2'>
									<Checkbox
										checked={options.missing.keepSkipped}
										onChange={value => updateMissing({ keepSkipped: value })}
										label='Товари з рядків, пропущених функціями, не вважати відсутніми'
									/>
								</span>
								{options.missing.action === 'delete' && options.missing.mode !== 'none' && (
									<div className='md:col-span-2'>
										<Alert>
											Видалення незворотне: разом з товарами видаляються їхні фото-зв’язки, характеристики, SEO-адреси. Частіше достатньо «Вимкнути».
										</Alert>
									</div>
								)}
							</div>
						</Section>
					)}

					{products && (
						<Section title='Фото за посиланнями' badge={hasImages ? undefined : 'фото не співставлено'}>
							<div className='grid gap-3 md:grid-cols-3'>
								<span className='inline-flex items-center gap-1.5 md:col-span-3'>
									<Checkbox
										checked={options.images.download}
										onChange={value => updateImages({ download: value })}
										label='Завантажувати фото на сайт'
									/>
									<Hint>{IMAGE_HELP.download}</Hint>
								</span>
								<Field label='Файл з такою назвою вже є' help={IMAGE_HELP.exists}>
									<select
										value={options.images.exists}
										onChange={event => updateImages({ exists: event.target.value as ImportOptions['images']['exists'] })}
										className={inputClass}
									>
										<option value='rename'>Зберегти з новою назвою</option>
										<option value='keep'>Використати наявний</option>
										<option value='overwrite'>Перезаписати</option>
									</select>
								</Field>
								<Field label='Фото не завантажилось' help={IMAGE_HELP.notFound}>
									<select
										value={options.images.notFound}
										onChange={event => updateImages({ notFound: event.target.value as ImportOptions['images']['notFound'] })}
										className={inputClass}
									>
										<option value='continue'>Продовжити без фото</option>
										<option value='skip'>Пропустити товар</option>
									</select>
								</Field>
								<Field label='Папка' help={IMAGE_HELP.folder}>
									<input
										value={options.images.folder}
										onChange={event => updateImages({ folder: event.target.value })}
										placeholder='за категорією'
										className={inputClass}
									/>
								</Field>
								<Field label='Прибрати з шляху' help={IMAGE_HELP.removePath}>
									<input
										value={options.images.removePath}
										onChange={event => updateImages({ removePath: event.target.value })}
										placeholder='/resize/800x800'
										className={inputClass}
									/>
								</Field>
								<Field label='Назва з параметра' help={IMAGE_HELP.nameParam}>
									<input
										value={options.images.nameParam}
										onChange={event => updateImages({ nameParam: event.target.value })}
										placeholder='file'
										className={inputClass}
									/>
								</Field>
								<Field label='Зменшити до, px (ширина × висота)' help={IMAGE_HELP.resize}>
									<div className='flex items-center gap-2'>
										<input
											type='number'
											min={0}
											value={options.images.maxWidth}
											onChange={event => updateImages({ maxWidth: Math.max(0, Math.trunc(Number(event.target.value)) || 0) })}
											className={inputClass}
											aria-label='Максимальна ширина'
										/>
										×
										<input
											type='number'
											min={0}
											value={options.images.maxHeight}
											onChange={event => updateImages({ maxHeight: Math.max(0, Math.trunc(Number(event.target.value)) || 0) })}
											className={inputClass}
											aria-label='Максимальна висота'
										/>
									</div>
								</Field>
								<span className='inline-flex items-center gap-1.5 md:col-span-3'>
									<Checkbox
										checked={options.images.keepPath}
										onChange={value => updateImages({ keepPath: value })}
										label='Зберігати папки з посилання'
									/>
									<Hint>{IMAGE_HELP.keepPath}</Hint>
								</span>
							</div>
						</Section>
					)}

					{entity === 'products' && (
						<Section
							title='Прив’язка категорій постачальника'
							badge={Object.keys(options.bindings.map).length ? String(Object.keys(options.bindings.map).length) : undefined}
						>
							<CategoryBindings
								value={options.bindings}
								onChange={bindings => updateOptions({ bindings })}
								loadValues={loadCategoryValues}
								canLoad={Boolean(source) && hasCategories}
							/>
						</Section>
					)}
				</div>

				<div className='flex flex-wrap items-center gap-2 pt-4'>
					<Button
						variant='primary'
						onClick={check}
						disabled={
							!source ||
							(!mappedCount && !Object.keys(defaults).length) ||
							busy !== null ||
							isActive ||
							(keyMissing.length > 0 && !(options.matchBy === 'id' && options.createNew))
						}
					>
						{busy === 'preview' ? 'Перевірка…' : 'Перевірити (симуляція)'}
					</Button>
					{preview && (
						<Button
							variant='primary'
							onClick={run}
							disabled={
								busy !== null ||
								isActive ||
								preview.create + preview.update + (preview.removals ?? []).reduce((sum, group) => sum + group.count, 0) === 0
							}
						>
							{busy === 'run' ? 'Запуск…' : 'Записати зміни'}
						</Button>
					)}
					<Hint wide>{SIMULATION_HELP}</Hint>
				</div>
				<p className='pt-2 text-xs 3xl:text-base text-slate-500'>
					Перевірка нічого не змінює в базі. Оновлюються лише співставлені поля і лише ті записи, де щось змінилося.
				</p>
			</Card>

			{message && <Alert kind='success'>{message}</Alert>}
			{error && <Alert>{error}</Alert>}

			{preview && (
				<Card title='Результат перевірки'>
					<div className='grid gap-3'>
						<div className='grid grid-cols-2 gap-2 md:grid-cols-6'>
							<Stat label='Рядків' value={preview.total} />
							<Stat label='Буде створено' value={preview.create} tone='green' />
							<Stat label='Буде оновлено' value={preview.update} tone='amber' />
							<Stat label='Без змін' value={preview.unchanged} />
							<Stat label='Пропущено' value={preview.skipped} />
							<Stat label='Помилки' value={preview.errors} tone={preview.errors ? 'red' : undefined} />
						</div>
						{(preview.removals ?? []).map(group => (
							<Alert key={group.action}>
								{group.action === 'disable' ? 'Буде вимкнено' : group.action === 'zero' ? 'Кількість стане 0 у' : 'Буде ВИДАЛЕНО'}{' '}
								<b>{group.count.toLocaleString('uk-UA')}</b> товарів:{' '}
								{group.samples
									.slice(0, 8)
									.map(item => item.name || `id ${item.id}`)
									.join('; ')}
								{group.count > 8 && '…'} Перегляньте їх нижче (фільтр «
								{group.action === 'disable' ? 'вимкнення' : group.action === 'zero' ? 'кількість 0' : 'видалення'}»).
							</Alert>
						))}
						{(preview.imagesToDownload ?? 0) > 0 && (
							<p className='text-sm 3xl:text-lg text-slate-600'>
								<span className='font-medium'>Фото за посиланнями:</span> буде завантажено {preview.imagesToDownload!.toLocaleString('uk-UA')} шт.
								Раніше завантажені повторно не качаються.
							</p>
						)}
						{preview.changedFields.length > 0 && (
							<p className='text-sm 3xl:text-lg text-slate-600'>
								<span className='font-medium'>Що зміниться:</span> {preview.changedFields.map(item => `${item.field} (${item.count})`).join(', ')}
							</p>
						)}
						{(['categories', 'manufacturers', 'attributes', 'filters'] as const).map(kind =>
							preview.willCreate[kind]?.length ? (
								<p key={kind} className='text-sm 3xl:text-lg text-slate-600'>
									<span className='font-medium'>
										Буде створено{' '}
										{kind === 'categories' ? 'категорії' : kind === 'manufacturers' ? 'бренди' : kind === 'attributes' ? 'характеристики' : 'фільтри'}
										:
									</span>{' '}
									{preview.willCreate[kind]!.slice(0, 20).join('; ')}
									{preview.willCreate[kind]!.length > 20 && ` …і ще ${preview.willCreate[kind]!.length - 20}`}
								</p>
							) : null
						)}
						<ReportViewer reportId={preview.reportId} />
						<IssueList issues={preview.issues} total={preview.issueCount} />
					</div>
				</Card>
			)}

			{job && (
				<Card title={`Імпорт: ${ENTITY_LABEL[job.entity] ?? job.entity} — ${job.fileName}`}>
					<div className='grid gap-3'>
						<div className='h-3 overflow-hidden rounded-full bg-slate-100'>
							<div
								className={cn(
									'h-full transition-all',
									job.status === 'failed' ? 'bg-red-500' : job.status === 'paused' ? 'bg-sky-400' : 'bg-amber-400'
								)}
								style={{ width: `${job.total ? Math.round((job.processed / job.total) * 100) : isActive ? 0 : 100}%` }}
							/>
						</div>
						<div className='flex flex-wrap items-center gap-3'>
							<p className='text-sm 3xl:text-lg'>
								{job.status === 'running' &&
									(job.stage ?? `Виконується… ${job.processed.toLocaleString('uk-UA')} з ${job.total.toLocaleString('uk-UA')}`)}
								{job.status === 'paused' && `Пауза: записано ${job.processed.toLocaleString('uk-UA')} з ${job.total.toLocaleString('uk-UA')}`}
								{job.status === 'cancelled' &&
									`Імпорт зупинено: записано ${job.processed.toLocaleString('uk-UA')} з ${job.total.toLocaleString('uk-UA')}`}
								{job.status === 'done' && `Імпорт завершено (${new Date(job.finishedAt ?? job.startedAt).toLocaleString('uk-UA')})`}
								{job.status === 'failed' && `Імпорт перервано: ${job.error}`}
								{job.label && <span className='text-slate-500'> · мітка «{job.label}»</span>}
								<span className='text-slate-500'> · {job.user}</span>
							</p>
							{isActive && (
								<>
									<Button onClick={() => pause(job.status !== 'paused')} disabled={job.cancelRequested}>
										{job.status === 'paused' ? 'Продовжити' : 'Пауза'}
									</Button>
									<Button variant='danger' onClick={cancel} disabled={job.cancelRequested}>
										{job.cancelRequested ? 'Зупиняється…' : 'Зупинити імпорт'}
									</Button>
								</>
							)}
						</div>
						<div className='grid grid-cols-2 gap-2 md:grid-cols-5'>
							<Stat label='Створено' value={job.created} tone='green' />
							<Stat label='Оновлено' value={job.updated} tone='amber' />
							<Stat label='Вимкнено / обнулено / видалено' value={job.missing} tone={job.missing ? 'amber' : undefined} />
							<Stat label='Помилок запису' value={job.failed} tone={job.failed ? 'red' : undefined} />
							<Stat label='Усього до запису' value={job.total} />
						</div>
						<IssueList issues={job.issues} total={job.issues.length} />
					</div>
				</Card>
			)}
		</div>
	);
};
