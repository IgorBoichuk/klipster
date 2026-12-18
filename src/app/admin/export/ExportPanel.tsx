'use client';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { adminFetch, useReference } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, HelpPanel, Hint, inputClass } from '@/shared/admin/ui';
import { CategorySelect } from '@/shared/admin/CategorySelect';
import { ProfileBar } from '@/shared/admin/ProfileBar';
import { EXPORT_HELP } from '@/shared/admin/ieHelp';
import { XmlTemplateDialog } from '@/shared/admin/XmlTemplateDialog';
import { cn } from '@/config';
import type {
	ExportEntity,
	ExportFieldOption,
	ExportFilters,
	ExportOptions,
	ExportProfile,
	ExportProfileSettings,
	FeedFile,
} from '@/types/importExport';

const FORMATS: Array<{ value: ExportProfileSettings['format']; label: string }> = [
	{ value: 'xlsx', label: 'Excel (XLSX)' },
	{ value: 'csv', label: 'CSV' },
	{ value: 'xml', label: 'XML' },
	{ value: 'json', label: 'JSON' },
	{ value: 'yml', label: 'YML для маркетплейсів (Prom, Rozetka…)' },
];

const DEFAULT_FILTERS: ExportFilters = {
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

const DEFAULT_OPTIONS: ExportOptions = {
	priceMultiplier: 1,
	priceRound: '',
	imageMode: 'inline',
	imagePath: 'relative',
	delimiter: ';',
	dateFormat: 'datetime',
	header: true,
};

const DEFAULT_SETTINGS: ExportProfileSettings = {
	entity: 'products',
	format: 'xlsx',
	fields: [],
	attributes: 'all',
	filters: DEFAULT_FILTERS,
	options: DEFAULT_OPTIONS,
	publish: { enabled: false, fileName: '' },
	xmlTemplate: '',
};

/** Старі профілі (категорія й статус на верхньому рівні) → новий вигляд */
const normalize = (saved?: Partial<ExportProfileSettings>): ExportProfileSettings => {
	const filters = { ...DEFAULT_FILTERS, ...(saved?.filters ?? {}) };
	if (saved?.categoryId && !filters.categoryIds.length) filters.categoryIds = [saved.categoryId];
	if (saved?.status && !filters.status) filters.status = saved.status;
	return {
		...DEFAULT_SETTINGS,
		...saved,
		filters,
		options: { ...DEFAULT_OPTIONS, ...(saved?.options ?? {}) },
		publish: { ...DEFAULT_SETTINGS.publish, ...(saved?.publish ?? {}) },
	};
};

const formatSize = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.ceil(bytes / 1024)} КБ`);

/** Вибір кількох значень зі списку: обрані — «таблетками» */
const MultiSelect = ({
	items,
	value,
	onChange,
	placeholder,
	renderSelect,
}: {
	items: Array<{ id: number; name: string }>;
	value: number[];
	onChange: (value: number[]) => void;
	placeholder: string;
	renderSelect?: (onPick: (id: number) => void) => ReactNode;
}) => {
	const name = (id: number) => items.find(item => item.id === id)?.name ?? `#${id}`;
	const pick = (id: number) => id && !value.includes(id) && onChange([...value, id]);
	return (
		<div className='grid gap-1.5'>
			{renderSelect ? (
				renderSelect(pick)
			) : (
				<select value={0} onChange={event => pick(Number(event.target.value))} className={inputClass}>
					<option value={0}>{placeholder}</option>
					{items
						.filter(item => !value.includes(item.id))
						.map(item => (
							<option key={item.id} value={item.id}>
								{item.name}
							</option>
						))}
				</select>
			)}
			{value.length > 0 && (
				<div className='flex flex-wrap gap-1.5'>
					{value.map(id => (
						<span key={id} className='inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs 3xl:text-base'>
							{name(id).trim()}
							<button type='button' aria-label={`Прибрати ${name(id)}`} onClick={() => onChange(value.filter(item => item !== id))}>
								×
							</button>
						</span>
					))}
				</div>
			)}
		</div>
	);
};

export const ExportPanel = () => {
	const { reference } = useReference();
	const [profiles, setProfiles] = useState<ExportProfile[]>([]);
	const [profileId, setProfileId] = useState(0);
	const [settings, setSettings] = useState<ExportProfileSettings>(DEFAULT_SETTINGS);
	const [meta, setMeta] = useState<{ fields: Record<ExportEntity, ExportFieldOption[]>; titles: Record<ExportEntity, string> } | null>(null);
	const [orderStatuses, setOrderStatuses] = useState<Array<{ id: number; name: string }>>([]);
	const [feeds, setFeeds] = useState<{ folder: string; files: FeedFile[] } | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [busy, setBusy] = useState<string | null>(null);
	const [showTemplate, setShowTemplate] = useState(false);

	const loadProfiles = useCallback(async () => {
		const list = await adminFetch<Array<ExportProfile | { kind: 'import' }>>('GET', '/ie-profiles');
		setProfiles(list.filter((profile): profile is ExportProfile => profile.kind === 'export'));
	}, []);
	const loadFeeds = useCallback(() => adminFetch<{ folder: string; files: FeedFile[] }>('GET', '/feeds').then(setFeeds), []);

	useEffect(() => {
		loadProfiles().catch(err => setError((err as Error).message));
		loadFeeds().catch(() => undefined);
		adminFetch<NonNullable<typeof meta>>('GET', '/export?meta=1')
			.then(setMeta)
			.catch(err => setError((err as Error).message));
	}, [loadProfiles, loadFeeds]);

	useEffect(() => {
		if (settings.entity !== 'orders' || orderStatuses.length) return;
		adminFetch<{ statuses: Array<{ id: number; name: string }> }>('GET', '/orders?page=1')
			.then(result => setOrderStatuses(result.statuses))
			.catch(() => undefined);
	}, [settings.entity, orderStatuses.length]);

	const update = (patch: Partial<ExportProfileSettings>) => setSettings(previous => ({ ...previous, ...patch }));
	const updateFilters = (patch: Partial<ExportFilters>) => setSettings(previous => ({ ...previous, filters: { ...previous.filters, ...patch } }));
	const updateOptions = (patch: Partial<ExportOptions>) => setSettings(previous => ({ ...previous, options: { ...previous.options, ...patch } }));
	const { entity, format, filters, options } = settings;
	const fieldOptions = useMemo(() => meta?.fields[entity] ?? [], [meta, entity]);
	const allFields = settings.fields.length === 0;
	const isChecked = (key: string) => allFields || settings.fields.includes(key);
	const isProducts = entity === 'products';
	const isYml = format === 'yml';
	const hasDates = ['products', 'reviews', 'customers', 'orders'].includes(entity);

	const toggleField = (key: string, checked: boolean) => {
		const current = allFields ? fieldOptions.map(option => option.key) : settings.fields;
		const next = checked
			? fieldOptions.map(option => option.key).filter(item => item === key || current.includes(item))
			: current.filter(item => item !== key);
		update({ fields: next.length === fieldOptions.length ? [] : next });
	};
	const nothingSelected = !allFields && settings.fields.length === 0;

	const download = async () => {
		setBusy('download');
		setError(null);
		setMessage(null);
		try {
			const response = await fetch('/api/admin/export', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ settings }),
				cache: 'no-store',
			});
			if (response.status === 401) window.location.href = '/admin/login?next=/admin/export';
			if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? `Помилка ${response.status}`);
			const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? `${entity}.${format}`;
			const url = URL.createObjectURL(await response.blob());
			const link = document.createElement('a');
			link.href = url;
			link.download = name;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 10_000);
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setBusy(null);
		}
	};

	const publishNow = async () => {
		setBusy('publish');
		setError(null);
		setMessage(null);
		try {
			const result = await adminFetch<{ name: string; url: string; rows: number }>('POST', '/feeds', { profileId });
			setMessage(`Прайс оновлено: ${result.url} (записів: ${result.rows.toLocaleString('uk-UA')})`);
			await loadFeeds();
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setBusy(null);
		}
	};

	const savedProfile = profiles.find(profile => profile.id === profileId);

	// Структура XML зберігається одразу в обраному профілі (лише вона — інші незбережені зміни сторінки не чіпаємо)
	const saveTemplate = async (xmlTemplate: string) => {
		update({ xmlTemplate });
		if (savedProfile) {
			await adminFetch<ExportProfile>('PUT', `/ie-profiles/${savedProfile.id}`, {
				kind: 'export',
				name: savedProfile.name,
				settings: { ...normalize(savedProfile.settings), xmlTemplate },
			});
			await loadProfiles();
			setMessage(`Структуру XML збережено в профілі «${savedProfile.name}»`);
		} else {
			setMessage('Структуру XML застосовано. Збережіть профіль, щоб вона запам’яталась');
		}
		setError(null);
		setShowTemplate(false);
	};
	const publishChanged = savedProfile && JSON.stringify(normalize(savedProfile.settings)) !== JSON.stringify(settings);

	return (
		<div className='grid gap-4'>
			<Card title='Профіль експорту'>
				<HelpPanel title='Навіщо профіль'>
					<p>
						Профіль зберігає тип даних, формат, поля, фільтри й налаштування. Профіль з увімкненою «Публікацією прайсу» можна оновлювати за розкладом
						(сторінка «Автозавдання») — тоді на сайті завжди лежить свіжий файл для маркетплейсів і партнерів.
					</p>
				</HelpPanel>
				<ProfileBar<ExportProfile>
					kind='export'
					profiles={profiles}
					selectedId={profileId}
					onSelect={profile => {
						setProfileId(profile?.id ?? 0);
						setSettings(normalize(profile?.settings));
						setMessage(null);
					}}
					onDetach={() => setProfileId(0)}
					getSettings={() => settings}
					onSaved={profile => {
						setProfileId(profile.id);
						loadProfiles().catch(() => undefined);
					}}
					onDeleted={() => {
						setProfileId(0);
						setSettings(DEFAULT_SETTINGS);
						loadProfiles().catch(() => undefined);
					}}
					onError={setError}
					onMessage={setMessage}
				/>
			</Card>

			<Card title='Що вивантажити'>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field label='Дані' htmlFor='export-entity'>
						<select
							id='export-entity'
							value={entity}
							onChange={event => {
								const next = event.target.value as ExportEntity;
								update({ entity: next, fields: [], format: next !== 'products' && format === 'yml' ? 'xlsx' : format });
							}}
							className={inputClass}
						>
							{meta &&
								(Object.keys(meta.titles) as ExportEntity[]).map(key => (
									<option key={key} value={key}>
										{meta.titles[key]}
									</option>
								))}
						</select>
					</Field>
					<Field label='Формат' help={EXPORT_HELP.format} htmlFor='export-format'>
						<select
							id='export-format'
							value={format}
							onChange={event => update({ format: event.target.value as ExportProfileSettings['format'] })}
							className={inputClass}
						>
							{FORMATS.filter(item => item.value !== 'yml' || isProducts).map(item => (
								<option key={item.value} value={item.value}>
									{item.label}
								</option>
							))}
						</select>
					</Field>
					{isYml && (
						<div className='flex flex-wrap items-center gap-3 md:col-span-2'>
							<Button onClick={() => setShowTemplate(true)}>Структура XML</Button>
							<span className='text-sm 3xl:text-lg text-slate-600'>
								{settings.xmlTemplate ? 'Своя структура цього профілю' : 'Стандартна структура YML'} — теги й поля файлу під вимоги маркетплейсу
							</span>
						</div>
					)}
				</div>
			</Card>

			{showTemplate && (
				<XmlTemplateDialog
					settings={settings}
					profileName={savedProfile?.name ?? null}
					onSave={saveTemplate}
					onClose={() => setShowTemplate(false)}
				/>
			)}

			{entity !== 'categories' && (
				<Card title='Фільтри'>
					<div className='grid gap-3 md:grid-cols-2 xl:grid-cols-3'>
						{isProducts && (
							<>
								<Field label='Категорії' hint='Разом з підкатегоріями. Порожньо — усі.'>
									<MultiSelect
										items={(reference?.categories ?? []).map(category => ({ id: category.id, name: category.name }))}
										value={filters.categoryIds}
										onChange={categoryIds => updateFilters({ categoryIds })}
										placeholder=''
										renderSelect={pick => (
											<CategorySelect categories={reference?.categories ?? []} value={0} onChange={pick} emptyLabel='+ Додати категорію' />
										)}
									/>
								</Field>
								<Field label='Бренди' hint='Порожньо — усі.'>
									<MultiSelect
										items={reference?.manufacturers ?? []}
										value={filters.manufacturerIds}
										onChange={manufacturerIds => updateFilters({ manufacturerIds })}
										placeholder='+ Додати бренд'
									/>
								</Field>
							</>
						)}
						{['products', 'manufacturers', 'categories', 'reviews', 'customers', 'pages'].includes(entity) && (
							<Field label='Статус'>
								<select
									value={filters.status}
									onChange={event => updateFilters({ status: event.target.value as ExportFilters['status'] })}
									className={inputClass}
								>
									<option value=''>Будь-який</option>
									<option value='on'>Лише увімкнені</option>
									<option value='off'>Лише вимкнені</option>
								</select>
							</Field>
						)}
						{entity === 'orders' && (
							<Field label='Статуси замовлень' hint='Порожньо — усі.'>
								<MultiSelect
									items={orderStatuses}
									value={filters.orderStatusIds}
									onChange={orderStatusIds => updateFilters({ orderStatusIds })}
									placeholder='+ Додати статус'
								/>
							</Field>
						)}
						<Field label={entity === 'customers' ? 'Ім’я / email / телефон містить' : entity === 'orders' ? 'Покупець містить' : 'Назва містить'}>
							<input value={filters.name} onChange={event => updateFilters({ name: event.target.value })} className={inputClass} />
						</Field>
						{isProducts && (
							<>
								<Field label='Артикули / моделі' help={EXPORT_HELP.models}>
									<input
										value={filters.models}
										onChange={event => updateFilters({ models: event.target.value })}
										placeholder='ABC-1|ABC-2'
										className={inputClass}
									/>
								</Field>
								<Field label='Мітка імпорту' help='Лише товари з цією міткою (поле import_batch) — напр. товари одного постачальника.'>
									<input value={filters.label} onChange={event => updateFilters({ label: event.target.value })} className={inputClass} />
								</Field>
							</>
						)}
						{(isProducts || entity === 'orders') && (
							<Field label={entity === 'orders' ? 'Сума, від — до' : 'Ціна, від — до'}>
								<div className='flex items-center gap-2'>
									<input
										value={filters.priceMin}
										inputMode='decimal'
										onChange={event => updateFilters({ priceMin: event.target.value })}
										className={inputClass}
										aria-label='Від'
									/>
									—
									<input
										value={filters.priceMax}
										inputMode='decimal'
										onChange={event => updateFilters({ priceMax: event.target.value })}
										className={inputClass}
										aria-label='До'
									/>
								</div>
							</Field>
						)}
						{isProducts && (
							<Field label='Кількість, від — до' hint='Напр. від 1 — лише в наявності.'>
								<div className='flex items-center gap-2'>
									<input
										value={filters.quantityMin}
										inputMode='numeric'
										onChange={event => updateFilters({ quantityMin: event.target.value })}
										className={inputClass}
										aria-label='Від'
									/>
									—
									<input
										value={filters.quantityMax}
										inputMode='numeric'
										onChange={event => updateFilters({ quantityMax: event.target.value })}
										className={inputClass}
										aria-label='До'
									/>
								</div>
							</Field>
						)}
						{hasDates && (
							<Field label={entity === 'orders' ? 'Дата замовлення, з — по' : 'Дата додавання, з — по'}>
								<div className='flex items-center gap-2'>
									<input
										type='date'
										value={filters.dateFrom}
										onChange={event => updateFilters({ dateFrom: event.target.value })}
										className={inputClass}
										aria-label='З'
									/>
									—
									<input
										type='date'
										value={filters.dateTo}
										onChange={event => updateFilters({ dateTo: event.target.value })}
										className={inputClass}
										aria-label='По'
									/>
								</div>
							</Field>
						)}
						{isProducts && (
							<Field label='Змінені після' hint='Лише записи, змінені з цієї дати — для обміну лише змінами.'>
								<input
									type='date'
									value={filters.modifiedFrom}
									onChange={event => updateFilters({ modifiedFrom: event.target.value })}
									className={inputClass}
								/>
							</Field>
						)}
						<Field label='Пропустити / не більше' help={EXPORT_HELP.limit}>
							<div className='flex items-center gap-2'>
								<input
									type='number'
									min={0}
									value={filters.start}
									onChange={event => updateFilters({ start: Math.max(0, Math.trunc(Number(event.target.value)) || 0) })}
									className={inputClass}
									aria-label='Пропустити'
								/>
								/
								<input
									type='number'
									min={0}
									value={filters.limit}
									onChange={event => updateFilters({ limit: Math.max(0, Math.trunc(Number(event.target.value)) || 0) })}
									className={inputClass}
									aria-label='Не більше (0 — усі)'
								/>
							</div>
						</Field>
					</div>
				</Card>
			)}

			{!isYml && (
				<Card
					title={`Поля (${allFields ? 'усі' : settings.fields.length})`}
					actions={
						<div className='flex items-center gap-2'>
							<Hint>{EXPORT_HELP.fields}</Hint>
							<Button variant='ghost' onClick={() => update({ fields: [] })}>
								Усі
							</Button>
							<Button variant='ghost' onClick={() => update({ fields: fieldOptions.slice(0, 1).map(option => option.key) })}>
								Лише перше
							</Button>
						</div>
					}
				>
					<div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3 3xl:grid-cols-4'>
						{fieldOptions.map(option => (
							<Checkbox
								key={option.key}
								checked={isChecked(option.key)}
								onChange={checked => toggleField(option.key, checked)}
								label={option.label}
							/>
						))}
					</div>
					{isProducts && (
						<div className='pt-4'>
							<Checkbox
								checked={settings.attributes === 'all'}
								onChange={checked => update({ attributes: checked ? 'all' : 'none' })}
								label='Характеристики (кожна — окрема колонка)'
							/>
						</div>
					)}
				</Card>
			)}

			<Card title='Налаштування файлу'>
				<div className='grid gap-3 md:grid-cols-2 xl:grid-cols-3'>
					{isProducts && (
						<>
							<Field label='Множник цін' help={EXPORT_HELP.priceMultiplier}>
								<input
									type='number'
									step='0.01'
									min={0.01}
									value={options.priceMultiplier}
									onChange={event => updateOptions({ priceMultiplier: Number(event.target.value) || 1 })}
									className={inputClass}
								/>
							</Field>
							<Field label='Округлення цін'>
								<select
									value={options.priceRound}
									onChange={event => updateOptions({ priceRound: event.target.value as ExportOptions['priceRound'] })}
									className={inputClass}
								>
									<option value=''>Без змін</option>
									<option value='0'>До цілих</option>
									<option value='1'>До 1 знака</option>
									<option value='2'>До 2 знаків</option>
								</select>
							</Field>
							{!isYml && (
								<Field label='Фото' help={EXPORT_HELP.imageMode}>
									<select
										value={options.imageMode}
										onChange={event => updateOptions({ imageMode: event.target.value as ExportOptions['imageMode'] })}
										className={inputClass}
									>
										<option value='inline'>Однією колонкою</option>
										<option value='columns'>Кожне в окремій колонці</option>
									</select>
								</Field>
							)}
							<Field label='Посилання на фото' help={EXPORT_HELP.imagePath}>
								<select
									value={options.imagePath}
									onChange={event => updateOptions({ imagePath: event.target.value as ExportOptions['imagePath'] })}
									className={inputClass}
								>
									<option value='relative'>Відносний шлях</option>
									<option value='absolute'>Повне посилання</option>
								</select>
							</Field>
						</>
					)}
					{format === 'csv' && (
						<Field label='Роздільник CSV' help='Для Excel в українській локалі — «;». Для Google Таблиць і програм — «,».'>
							<select
								value={options.delimiter}
								onChange={event => updateOptions({ delimiter: event.target.value as ExportOptions['delimiter'] })}
								className={inputClass}
							>
								<option value=';'>; крапка з комою</option>
								<option value=','>, кома</option>
								<option value={'\t'}>табуляція</option>
							</select>
						</Field>
					)}
					{hasDates && !isYml && (
						<Field label='Формат дат'>
							<select
								value={options.dateFormat}
								onChange={event => updateOptions({ dateFormat: event.target.value as ExportOptions['dateFormat'] })}
								className={inputClass}
							>
								<option value='datetime'>2026-12-17 14:30:00</option>
								<option value='iso'>2026-12-17</option>
								<option value='eu'>17.12.2026</option>
							</select>
						</Field>
					)}
					{(format === 'csv' || format === 'xlsx') && (
						<div className='flex items-end pb-2'>
							<Checkbox checked={options.header} onChange={header => updateOptions({ header })} label='Рядок заголовків' />
						</div>
					)}
				</div>
			</Card>

			<Card title='Публікація прайсу на сайті'>
				<HelpPanel title='Як це працює'>{EXPORT_HELP.publish}</HelpPanel>
				<div className='grid gap-3 md:grid-cols-2'>
					<div className='flex items-end pb-2'>
						<Checkbox
							checked={settings.publish.enabled}
							onChange={enabled => update({ publish: { ...settings.publish, enabled } })}
							label='Публікувати файл за постійною адресою'
						/>
					</div>
					<Field
						label='Назва файлу'
						help='Латиниця, цифри, крапка, дефіс. Розширення бажано як у формату: prom.xml, price.xlsx, partners.csv.'
						hint={settings.publish.fileName && meta ? `Адреса: /feeds/${settings.publish.fileName}` : undefined}
					>
						<input
							value={settings.publish.fileName}
							onChange={event =>
								update({ publish: { ...settings.publish, fileName: event.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') } })
							}
							placeholder={isYml ? 'prom.xml' : `price.${format}`}
							className={inputClass}
							disabled={!settings.publish.enabled}
						/>
					</Field>
				</div>
				<div className='flex flex-wrap items-center gap-3 pt-3'>
					<Button
						variant='primary'
						onClick={publishNow}
						disabled={busy !== null || !profileId || !savedProfile?.settings.publish?.enabled || Boolean(publishChanged)}
					>
						{busy === 'publish' ? 'Публікація…' : 'Опублікувати зараз'}
					</Button>
					<span className='text-xs 3xl:text-base text-slate-500'>
						{!profileId
							? 'Спершу збережіть профіль.'
							: publishChanged
								? 'Є незбережені зміни — збережіть профіль, публікується саме він.'
								: 'Розклад оновлення — на сторінці «Автозавдання».'}
					</span>
				</div>
				{feeds && (
					<div className='pt-4'>
						<h3 className='pb-2 text-sm 3xl:text-lg font-medium text-slate-700'>Опубліковані файли</h3>
						{feeds.files.length ? (
							<ul className='grid gap-1 text-sm 3xl:text-lg'>
								{feeds.files.map(file => (
									<li key={file.name} className='flex flex-wrap items-center gap-2'>
										<a href={file.url} target='_blank' rel='noreferrer' className='text-amber-700 underline'>
											{file.url}
										</a>
										<span className='text-slate-500'>
											{formatSize(file.size)} · {new Date(file.updatedAt).toLocaleString('uk-UA')}
										</span>
										<button
											type='button'
											className='text-xs text-slate-500 underline'
											onClick={() => navigator.clipboard?.writeText(file.url).then(() => setMessage('Посилання скопійовано'))}
										>
											копіювати
										</button>
									</li>
								))}
							</ul>
						) : (
							<p className='text-sm 3xl:text-lg text-slate-500'>Поки немає.</p>
						)}
					</div>
				)}
			</Card>

			{message && <Alert kind='success'>{message}</Alert>}
			{error && <Alert>{error}</Alert>}

			<div className='flex flex-wrap items-center gap-3'>
				{nothingSelected ? (
					<span className='text-sm 3xl:text-lg text-red-700'>Оберіть хоча б одне поле</span>
				) : (
					<Button variant='primary' onClick={download} disabled={busy !== null}>
						{busy === 'download' ? 'Формування файлу…' : 'Завантажити файл'}
					</Button>
				)}
				<p className={cn('text-xs 3xl:text-base text-slate-500')}>
					Файл експорту підходить і як шаблон для імпорту — колонки співставляться автоматично.
				</p>
			</div>
		</div>
	);
};
