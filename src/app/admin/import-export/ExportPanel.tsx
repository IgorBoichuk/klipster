'use client';
import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useReference } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass } from '@/shared/admin/ui';
import { CategorySelect } from '@/shared/admin/CategorySelect';
import { ProfileBar } from '@/shared/admin/ProfileBar';
import type { ExportFieldOption, ExportProfile, ExportProfileSettings, ImportEntity } from '@/types/importExport';

const FORMATS = [
	{ value: 'xlsx', label: 'Excel (XLSX)' },
	{ value: 'csv', label: 'CSV (роздільник «;», UTF-8)' },
	{ value: 'xml', label: 'XML' },
] as const;

const DEFAULT_SETTINGS: ExportProfileSettings = { entity: 'products', format: 'xlsx', categoryId: 0, status: '', fields: [], attributes: 'all' };

export const ExportPanel = () => {
	const { reference } = useReference();
	const [profiles, setProfiles] = useState<ExportProfile[]>([]);
	const [profileId, setProfileId] = useState(0);
	const [settings, setSettings] = useState<ExportProfileSettings>(DEFAULT_SETTINGS);
	const [fieldOptions, setFieldOptions] = useState<Record<ImportEntity, ExportFieldOption[]> | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);

	const loadProfiles = useCallback(async () => {
		const list = await adminFetch<Array<ExportProfile | { kind: 'import' }>>('GET', '/ie-profiles');
		setProfiles(list.filter((profile): profile is ExportProfile => profile.kind === 'export'));
	}, []);

	useEffect(() => {
		loadProfiles().catch(err => setError((err as Error).message));
		adminFetch<Record<ImportEntity, ExportFieldOption[]>>('GET', '/export?meta=1')
			.then(setFieldOptions)
			.catch(err => setError((err as Error).message));
	}, [loadProfiles]);

	const update = (patch: Partial<ExportProfileSettings>) => setSettings(previous => ({ ...previous, ...patch }));
	const options = fieldOptions?.[settings.entity] ?? [];
	const allFields = settings.fields.length === 0;
	const isChecked = (key: string) => allFields || settings.fields.includes(key);

	const toggleField = (key: string, checked: boolean) => {
		const current = allFields ? options.map(option => option.key) : settings.fields;
		const next = checked ? options.map(option => option.key).filter(item => item === key || current.includes(item)) : current.filter(item => item !== key);
		// Усі відмічені = порожній список (нові поля теж потраплять у файл)
		update({ fields: next.length === options.length ? [] : next });
	};

	const query = new URLSearchParams({ entity: settings.entity, format: settings.format });
	if (settings.entity === 'products') {
		if (settings.categoryId) query.set('category', String(settings.categoryId));
		if (settings.status) query.set('status', settings.status);
		query.set('attributes', settings.attributes);
	}
	if (settings.fields.length) query.set('fields', settings.fields.join(','));
	const nothingSelected = !allFields && settings.fields.length === 0;

	return (
		<div className='grid gap-4'>
			<Card title='Профіль експорту'>
				<ProfileBar<ExportProfile>
					kind='export'
					profiles={profiles}
					selectedId={profileId}
					onSelect={profile => {
						setProfileId(profile?.id ?? 0);
						setSettings(profile?.settings ?? DEFAULT_SETTINGS);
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
						<select id='export-entity' value={settings.entity} onChange={event => update({ entity: event.target.value as ImportEntity, fields: [] })} className={inputClass}>
							<option value='products'>Товари</option>
							<option value='categories'>Категорії</option>
						</select>
					</Field>
					<Field label='Формат' htmlFor='export-format'>
						<select id='export-format' value={settings.format} onChange={event => update({ format: event.target.value as ExportProfileSettings['format'] })} className={inputClass}>
							{FORMATS.map(item => (
								<option key={item.value} value={item.value}>
									{item.label}
								</option>
							))}
						</select>
					</Field>
					{settings.entity === 'products' && (
						<>
							<Field label='Категорія' hint='Разом з підкатегоріями' htmlFor='export-category'>
								<CategorySelect id='export-category' categories={reference?.categories ?? []} value={settings.categoryId} onChange={categoryId => update({ categoryId })} emptyLabel='Усі товари' />
							</Field>
							<Field label='Статус' htmlFor='export-status'>
								<select id='export-status' value={settings.status} onChange={event => update({ status: event.target.value as ExportProfileSettings['status'] })} className={inputClass}>
									<option value=''>Будь-який</option>
									<option value='on'>Лише увімкнені</option>
									<option value='off'>Лише вимкнені</option>
								</select>
							</Field>
						</>
					)}
				</div>
			</Card>

			<Card
				title={`Поля (${allFields ? 'усі' : settings.fields.length})`}
				actions={
					<div className='flex gap-2'>
						<Button variant='ghost' onClick={() => update({ fields: [] })}>
							Усі
						</Button>
						<Button variant='ghost' onClick={() => update({ fields: options.slice(0, 1).map(option => option.key) })}>
							Лише перше
						</Button>
					</div>
				}
			>
				<div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3 3xl:grid-cols-4'>
					{options.map(option => (
						<Checkbox key={option.key} checked={isChecked(option.key)} onChange={checked => toggleField(option.key, checked)} label={option.label} />
					))}
				</div>
				{settings.entity === 'products' && (
					<div className='pt-4'>
						<Checkbox checked={settings.attributes === 'all'} onChange={checked => update({ attributes: checked ? 'all' : 'none' })} label='Характеристики (кожна — окрема колонка)' />
					</div>
				)}
			</Card>

			{message && <Alert kind='success'>{message}</Alert>}
			{error && <Alert>{error}</Alert>}

			<div className='flex flex-wrap items-center gap-3'>
				{nothingSelected ? (
					<span className='text-sm 3xl:text-lg text-red-700'>Оберіть хоча б одне поле</span>
				) : (
					<a href={`/api/admin/export?${query}`} className='inline-flex items-center rounded-lg border border-amber-400 bg-amber-400 px-4 py-2 text-sm 3xl:text-lg font-medium hover:bg-amber-500'>
						Завантажити файл
					</a>
				)}
				<p className='text-xs 3xl:text-base text-slate-500'>Файл експорту підходить і як шаблон для імпорту — колонки співставляться автоматично.</p>
			</div>
		</div>
	);
};
