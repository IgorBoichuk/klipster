'use client';
import { useMemo, useState } from 'react';
import { useReference } from '@/shared/admin/api';
import { Button, Field, inputClass } from '@/shared/admin/ui';
import { CategorySelect } from '@/shared/admin/CategorySelect';
import { BINDINGS_HELP } from '@/shared/admin/ieHelp';
import { cn } from '@/config';
import type { CategoryBindings as Bindings } from '@/types/importExport';

const MODES: Array<{ value: Bindings['mode']; label: string }> = [
	{ value: 'mixed', label: 'Змішаний: прив’язані замінюються, решта — як у файлі' },
	{ value: 'exclusive', label: 'Лише прив’язані' },
	{ value: 'exclusiveSkip', label: 'Лише прив’язані, товар без прив’язки — пропускати' },
	{ value: 'skipUnbound', label: 'Пропускати товар з неприв’язаною категорією' },
];

/** Прив’язка категорій постачальника (з файлу) до категорій сайту */
export const CategoryBindings = ({
	value,
	onChange,
	loadValues,
	canLoad,
}: {
	value: Bindings;
	onChange: (value: Bindings) => void;
	loadValues: () => Promise<Array<{ value: string; count: number }>>;
	canLoad: boolean;
}) => {
	const { reference } = useReference();
	const [sourceValues, setSourceValues] = useState<Array<{ value: string; count: number }> | null>(null);
	const [filter, setFilter] = useState('');
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const rows = useMemo(() => {
		const list = new Map<string, number | null>((sourceValues ?? []).map(item => [item.value, item.count]));
		for (const source of Object.keys(value.map)) if (!list.has(source)) list.set(source, null);
		const term = filter.trim().toLowerCase();
		return [...list].filter(([source]) => !term || source.toLowerCase().includes(term));
	}, [sourceValues, value.map, filter]);

	const load = async () => {
		setIsLoading(true);
		setError(null);
		try {
			setSourceValues(await loadValues());
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setIsLoading(false);
		}
	};

	const bind = (source: string, id: number) => {
		const map = { ...value.map };
		if (id) map[source] = id;
		else delete map[source];
		onChange({ ...value, map });
	};
	const bound = Object.keys(value.map).length;

	return (
		<div className='grid gap-3'>
			<div className='grid gap-3 md:grid-cols-2'>
				<Field label='Режим прив’язки' help={BINDINGS_HELP}>
					<select value={value.mode} onChange={event => onChange({ ...value, mode: event.target.value as Bindings['mode'] })} className={inputClass}>
						{MODES.map(mode => (
							<option key={mode.value} value={mode.value}>
								{mode.label}
							</option>
						))}
					</select>
				</Field>
				<div className='flex flex-wrap items-end gap-2'>
					<Button onClick={load} disabled={!canLoad || isLoading}>
						{isLoading ? 'Завантаження…' : 'Завантажити категорії з файлу'}
					</Button>
					{bound > 0 && (
						<Button variant='ghost' onClick={() => window.confirm('Прибрати всі прив’язки?') && onChange({ ...value, map: {} })}>
							Очистити ({bound})
						</Button>
					)}
				</div>
			</div>
			{!canLoad && (
				<p className='text-xs 3xl:text-base text-slate-500'>Прочитайте файл і співставте колонку з полем «Категорії» або «Основна категорія».</p>
			)}
			{error && <p className='text-sm text-red-700'>{error}</p>}
			{rows.length > 0 && (
				<>
					<input
						value={filter}
						onChange={event => setFilter(event.target.value)}
						placeholder='Пошук категорії файлу'
						className={cn(inputClass, 'max-w-sm')}
					/>
					<div className='max-h-[28rem] overflow-y-auto rounded-lg border border-slate-200'>
						<table className='w-full text-sm 3xl:text-lg'>
							<thead className='sticky top-0 bg-slate-50 text-left text-slate-600'>
								<tr>
									<th className='px-3 py-2 font-medium'>Категорія у файлі</th>
									<th className='w-1/2 px-3 py-2 font-medium'>Категорія сайту</th>
								</tr>
							</thead>
							<tbody>
								{rows.map(([source, count]) => (
									<tr key={source} className='border-t border-slate-100'>
										<td className='px-3 py-1.5'>
											{source}
											<span className='text-xs text-slate-400'>
												{' '}
												{count === null ? '· немає у файлі' : `· ${count.toLocaleString('uk-UA')} тов.`}
											</span>
										</td>
										<td className='px-3 py-1.5'>
											<CategorySelect
												categories={reference?.categories ?? []}
												value={value.map[source] ?? 0}
												onChange={id => bind(source, id)}
												emptyLabel='— не прив’язано —'
												className={cn(inputClass, value.map[source] ? 'border-amber-400 bg-amber-50' : '')}
											/>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</>
			)}
		</div>
	);
};
