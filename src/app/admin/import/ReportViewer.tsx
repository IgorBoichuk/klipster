'use client';
import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '@/shared/admin/api';
import { Button, inputClass } from '@/shared/admin/ui';
import { cn } from '@/config';
import type { ReportRow, RowAction } from '@/types/importExport';

interface ReportPage {
	total: number;
	offset: number;
	rows: ReportRow[];
	counts: Partial<Record<RowAction, number>>;
}

export const ACTION_LABEL: Record<RowAction, string> = {
	create: 'створення',
	update: 'оновлення',
	unchanged: 'без змін',
	skip: 'пропуск',
	error: 'помилка',
	disable: 'вимкнення',
	zero: 'кількість 0',
	delete: 'видалення',
};

const ACTION_TONE: Record<RowAction, string> = {
	create: 'bg-green-100 text-green-800',
	update: 'bg-amber-100 text-amber-900',
	unchanged: 'bg-slate-100 text-slate-600',
	skip: 'bg-slate-200 text-slate-700',
	error: 'bg-red-100 text-red-800',
	disable: 'bg-orange-100 text-orange-900',
	zero: 'bg-orange-100 text-orange-900',
	delete: 'bg-red-200 text-red-900',
};

const PAGE_SIZE = 10;

/** Симуляція: результат перевірки по кожному рядку з гортанням (⏮ ◀ ▶ ⏭), фільтром і пошуком */
export const ReportViewer = ({ reportId }: { reportId: string }) => {
	const [page, setPage] = useState<ReportPage | null>(null);
	const [offset, setOffset] = useState(0);
	const [action, setAction] = useState('');
	const [query, setQuery] = useState('');
	const [goTo, setGoTo] = useState('');
	const [open, setOpen] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);

	const load = useCallback(
		async (nextOffset: number) => {
			try {
				const params = new URLSearchParams({ id: reportId, offset: String(nextOffset), limit: String(PAGE_SIZE), action, q: query });
				const result = await adminFetch<ReportPage>('GET', `/import/report?${params}`);
				setPage(result);
				setOffset(result.offset);
				setOpen(null);
				setError(null);
			} catch (err) {
				setError((err as Error).message);
			}
		},
		[reportId, action, query]
	);

	useEffect(() => {
		const timer = setTimeout(() => load(0), 250);
		return () => clearTimeout(timer);
	}, [load]);

	if (error) return <p className='text-sm text-red-700'>{error}</p>;
	if (!page) return null;
	const last = Math.max(0, Math.floor((page.total - 1) / PAGE_SIZE) * PAGE_SIZE);
	const counts = Object.entries(page.counts) as Array<[RowAction, number]>;

	return (
		<div className='grid gap-2'>
			<div className='flex flex-wrap items-center gap-2'>
				<select value={action} onChange={event => setAction(event.target.value)} className={cn(inputClass, 'w-auto')} aria-label='Фільтр за дією'>
					<option value=''>Усі рядки</option>
					{counts.map(([key, count]) => (
						<option key={key} value={key}>
							{ACTION_LABEL[key]} ({count.toLocaleString('uk-UA')})
						</option>
					))}
				</select>
				<input
					value={query}
					onChange={event => setQuery(event.target.value)}
					placeholder='Пошук: назва, ID, № рядка, текст'
					className={cn(inputClass, 'w-64')}
					aria-label='Пошук у звіті'
				/>
				<div className='ml-auto flex items-center gap-1'>
					<Button variant='ghost' className='px-2 py-1' onClick={() => load(0)} disabled={offset === 0} aria-label='На початок'>
						⏮
					</Button>
					<Button
						variant='ghost'
						className='px-2 py-1'
						onClick={() => load(Math.max(0, offset - PAGE_SIZE))}
						disabled={offset === 0}
						aria-label='Назад'
					>
						◀
					</Button>
					<span className='px-2 text-sm 3xl:text-lg text-slate-600'>
						{page.total ? `${(offset + 1).toLocaleString('uk-UA')}–${Math.min(offset + PAGE_SIZE, page.total).toLocaleString('uk-UA')}` : '0'} з{' '}
						{page.total.toLocaleString('uk-UA')}
					</span>
					<Button variant='ghost' className='px-2 py-1' onClick={() => load(offset + PAGE_SIZE)} disabled={offset >= last} aria-label='Далі'>
						▶
					</Button>
					<Button variant='ghost' className='px-2 py-1' onClick={() => load(last)} disabled={offset >= last} aria-label='В кінець'>
						⏭
					</Button>
					<input
						value={goTo}
						onChange={event => setGoTo(event.target.value.replace(/\D/g, ''))}
						onKeyDown={event => {
							if (event.key === 'Enter' && goTo) load(Math.max(0, Number(goTo) - 1));
						}}
						placeholder='№'
						title='Перейти до запису № (Enter)'
						className={cn(inputClass, 'w-20')}
						aria-label='Перейти до запису'
					/>
				</div>
			</div>
			<div className='overflow-x-auto rounded-lg border border-slate-200'>
				<table className='w-full text-sm 3xl:text-lg'>
					<thead className='bg-slate-50 text-left text-slate-600'>
						<tr>
							<th className='px-3 py-2 font-medium'>Рядок</th>
							<th className='px-3 py-2 font-medium'>Дія</th>
							<th className='px-3 py-2 font-medium'>Запис</th>
							<th className='px-3 py-2 font-medium'>Деталі</th>
						</tr>
					</thead>
					<tbody>
						{page.rows.map((row, index) => {
							const values = Object.entries(row.values).filter(([, value]) => value !== '');
							const isOpen = open === index;
							return (
								<tr key={`${row.line}-${index}`} className='border-t border-slate-100 align-top'>
									<td className='px-3 py-1.5 text-slate-500'>{row.line || 'не у файлі'}</td>
									<td className='px-3 py-1.5'>
										<span className={cn('rounded-full px-2 py-0.5 text-xs 3xl:text-base', ACTION_TONE[row.action])}>{ACTION_LABEL[row.action]}</span>
									</td>
									<td className='px-3 py-1.5'>
										{row.name || '—'}
										{row.id && <span className='text-slate-400'> · id {row.id}</span>}
									</td>
									<td className='px-3 py-1.5 text-slate-600'>
										{row.message}
										{values.length > 0 && (
											<button type='button' onClick={() => setOpen(isOpen ? null : index)} className='ml-2 text-xs text-amber-700 underline'>
												{isOpen ? 'сховати значення' : 'значення'}
											</button>
										)}
										{isOpen && (
											<dl className='mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded bg-slate-50 p-2 text-xs 3xl:text-base'>
												{values.map(([key, value]) => (
													<div key={key} className='contents'>
														<dt className='text-slate-500'>{key}</dt>
														<dd className='break-all'>{value.length > 300 ? `${value.slice(0, 300)}…` : value}</dd>
													</div>
												))}
											</dl>
										)}
									</td>
								</tr>
							);
						})}
						{!page.rows.length && (
							<tr>
								<td colSpan={4} className='px-3 py-4 text-center text-slate-500'>
									Немає рядків
								</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
		</div>
	);
};
