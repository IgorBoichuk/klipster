'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { adminFetch, useAdminData } from './api';
import { Alert, Button, Checkbox, inputClass, Spinner } from './ui';
import { cn } from '@/config';
import type { AdminCategoryAttribute, AdminCategoryAttributes } from '@/types/admin';

type Row = AdminCategoryAttribute;

/**
 * Характеристики категорії: усі, що є в товарах категорії (з підкатегоріями).
 * Галка «У товарі» — показувати в картці товару, «Фільтр» — показувати у фільтрах категорії.
 */
export const CategoryAttributesPanel = ({ categoryId }: { categoryId: number }) => {
	const { data, error, reload } = useAdminData<AdminCategoryAttributes>(`/categories/${categoryId}/attributes`);
	const [rows, setRows] = useState<Row[]>([]);
	const [saved, setSaved] = useState('');
	const [search, setSearch] = useState('');
	const [onlyChecked, setOnlyChecked] = useState(false);
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	useEffect(() => {
		if (!data) return;
		setRows(data.attributes);
		// Успадковані налаштування ще не збережені для цієї категорії — вважаємо їх зміною
		setSaved(data.source === 'own' ? JSON.stringify(data.attributes) : '');
	}, [data]);

	const visible = useMemo(() => {
		const term = search.trim().toLowerCase();
		return rows.filter(
			row =>
				(!term || row.name.toLowerCase().includes(term) || row.groupName.toLowerCase().includes(term)) &&
				(!onlyChecked || row.showInProduct || row.isFilter)
		);
	}, [rows, search, onlyChecked]);

	if (error) return <Alert>{error}</Alert>;
	if (!data) return <Spinner />;

	const isDirty = JSON.stringify(rows) !== saved;
	const shownCount = rows.filter(row => row.showInProduct).length;
	const filterCount = rows.filter(row => row.isFilter).length;

	const update = (attributeId: number, changes: Partial<Row>) =>
		setRows(prev => prev.map(row => (row.attributeId === attributeId ? { ...row, ...changes } : row)));

	const setAll = (key: 'showInProduct' | 'isFilter', value: boolean) => {
		const ids = new Set(visible.map(row => row.attributeId));
		setRows(prev => prev.map(row => (ids.has(row.attributeId) ? { ...row, [key]: value } : row)));
	};

	const save = async (attributes: Row[]) => {
		setIsSaving(true);
		setMessage(null);
		try {
			await adminFetch('PUT', `/categories/${categoryId}/attributes`, {
				attributes: attributes.map(({ attributeId, showInProduct, isFilter, sortOrder }) => ({ attributeId, showInProduct, isFilter, sortOrder })),
			});
			setMessage({ kind: 'success', text: attributes.length ? 'Збережено. Зміни вже на сайті.' : 'Налаштування скинуто.' });
			reload();
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const resetToInherited = () => {
		if (window.confirm('Видалити власні налаштування цієї категорії? Вона братиме їх у батьківської категорії.')) save([]);
	};

	const allShown = visible.length > 0 && visible.every(row => row.showInProduct);
	const allFilters = visible.length > 0 && visible.every(row => row.isFilter);

	return (
		<div className='grid gap-4'>
			{data.source === 'own' && (
				<Alert kind='info'>
					У категорії власні налаштування; підкатегорії без своїх налаштувань беруть ці.{' '}
					<button type='button' className='underline' onClick={resetToInherited} disabled={isSaving}>
						Скинути й успадковувати від батька
					</button>
				</Alert>
			)}
			{data.source === 'inherited' && data.inheritedFrom && (
				<Alert kind='info'>
					Зараз діють налаштування категорії{' '}
					<Link href={`/admin/categories/${data.inheritedFrom.id}?tab=attributes`} className='underline'>
						«{data.inheritedFrom.name}»
					</Link>
					. Збережіть, щоб задати власні для цієї категорії.
				</Alert>
			)}
			{data.source === 'default' && (
				<Alert kind='info'>
					Налаштувань ще немає: на сайті показуються всі характеристики, крім технічних, а фільтри — марка, модель, місце встановлення й колір.
					Відмітьте потрібні та збережіть.
				</Alert>
			)}

			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<div className='flex flex-wrap items-center gap-x-6 gap-y-2 text-sm 3xl:text-lg'>
				<span>
					Товарів у категорії: <b>{data.productCount}</b>
				</span>
				<span>
					Характеристик: <b>{rows.length}</b>
				</span>
				<span>
					У товарі: <b>{shownCount}</b>
				</span>
				<span>
					Фільтрів: <b>{filterCount}</b>
				</span>
			</div>

			<div className='flex flex-wrap items-center gap-3'>
				<input
					type='search'
					value={search}
					onChange={event => setSearch(event.target.value)}
					placeholder='Знайти характеристику'
					className={cn(inputClass, 'max-w-sm')}
					aria-label='Знайти характеристику'
				/>
				<Checkbox checked={onlyChecked} onChange={setOnlyChecked} label='Лише відмічені' />
			</div>

			<div className='overflow-x-auto rounded-xl border border-slate-200 bg-white'>
				<table className='w-full text-sm 3xl:text-lg'>
					<thead className='bg-slate-50 text-left text-slate-600'>
						<tr>
							<th className='px-3 py-2'>Характеристика</th>
							<th className='px-2 py-2 text-right' title='Скільки товарів категорії мають цю характеристику'>Товарів</th>
							<th className='px-2 py-2 text-right'>Значень</th>
							<th className='px-2 py-2'>Приклади значень</th>
							<th className='px-2 py-2'>
								<Checkbox checked={allShown} onChange={value => setAll('showInProduct', value)} label='У товарі' title='Відмітити / зняти всі видимі' />
							</th>
							<th className='px-2 py-2'>
								<Checkbox checked={allFilters} onChange={value => setAll('isFilter', value)} label='Фільтр' title='Відмітити / зняти всі видимі' />
							</th>
							<th className='px-2 py-2' title='Порядок фільтрів на сторінці категорії: менше число — вище'>
								Порядок
							</th>
						</tr>
					</thead>
					<tbody>
						{visible.map(row => (
							<tr key={row.attributeId} className={cn('border-t border-slate-100', (row.showInProduct || row.isFilter) && 'bg-amber-50/40')}>
								<td className='px-3 py-2'>
									<div className='font-medium'>{row.name}</div>
									<div className='text-xs 3xl:text-base text-slate-500'>{row.groupName}</div>
								</td>
								<td className='px-2 py-2 text-right whitespace-nowrap'>
									{row.productCount}
									<div className='ml-auto mt-1 h-1 w-16 rounded bg-slate-100'>
										<div className='h-1 rounded bg-amber-400' style={{ width: `${data.productCount ? Math.round((row.productCount / data.productCount) * 100) : 0}%` }} />
									</div>
								</td>
								<td className='px-2 py-2 text-right'>{row.valueCount}</td>
								<td className='px-2 py-2 text-slate-500 max-w-md'>
									<span className='line-clamp-2'>{row.samples.join('; ')}</span>
								</td>
								<td className='px-2 py-2'>
									<Checkbox checked={row.showInProduct} onChange={value => update(row.attributeId, { showInProduct: value })} label={<span className='sr-only'>Показувати «{row.name}» у товарі</span>} />
								</td>
								<td className='px-2 py-2'>
									<Checkbox checked={row.isFilter} onChange={value => update(row.attributeId, { isFilter: value })} label={<span className='sr-only'>«{row.name}» — фільтр</span>} />
								</td>
								<td className='px-2 py-2'>
									<input
										type='number'
										value={row.sortOrder}
										disabled={!row.isFilter}
										onChange={event => update(row.attributeId, { sortOrder: Number(event.target.value) || 0 })}
										className={cn(inputClass, 'w-20 py-1')}
										aria-label={`Порядок фільтра «${row.name}»`}
									/>
								</td>
							</tr>
						))}
						{visible.length === 0 && (
							<tr>
								<td colSpan={7} className='px-3 py-10 text-center text-slate-500'>
									{rows.length ? 'Нічого не знайдено' : 'У товарів цієї категорії ще немає характеристик'}
								</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>

			<div className='sticky bottom-0 z-10 -mx-4 md:-mx-6 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white px-4 md:px-6 py-3'>
				<Button variant='primary' onClick={() => save(rows)} disabled={isSaving || rows.length === 0}>
					{isSaving ? 'Збереження…' : 'Зберегти характеристики'}
				</Button>
				{isDirty && (
					<span className='text-sm 3xl:text-lg text-amber-700'>
						{data.source === 'own' ? 'Є незбережені зміни' : 'Ще не збережено для цієї категорії'}
					</span>
				)}
			</div>
		</div>
	);
};
