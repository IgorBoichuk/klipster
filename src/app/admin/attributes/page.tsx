'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { adminFetch, invalidateReference, useAdminData } from '@/shared/admin/api';
import { Alert, Button, buttonClass, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import { AttributeTabs } from '@/shared/admin/AttributeTabs';
import { Pagination } from '@/shared/Pagination';
import { cn } from '@/config';
import type { AdminAttributeGroup, AdminAttributeList, AdminAttributeSort } from '@/types/admin';

const PAGE_SIZE = 50;

const COLUMNS: Array<{ key: AdminAttributeSort; label: string; className?: string }> = [
	{ key: 'name', label: 'Назва' },
	{ key: 'group', label: 'Група' },
	{ key: 'sort', label: 'Порядок', className: 'text-right' },
	{ key: 'products', label: 'Товарів', className: 'text-right' },
];

const AdminAttributes = () => {
	const searchParams = useSearchParams();
	const router = useRouter();
	const pathname = usePathname() ?? '/admin/attributes';

	// Пошук, група, сортування й сторінка — в URL, щоб повернутися до того ж списку після редагування
	const q = searchParams?.get('q') ?? '';
	const group = Number(searchParams?.get('group')) || 0;
	const sort = (searchParams?.get('sort') as AdminAttributeSort) || 'name';
	const order = searchParams?.get('order') === 'desc' ? 'desc' : 'asc';
	const page = Number(searchParams?.get('page')) || 1;

	const [search, setSearch] = useState(q);
	const [selected, setSelected] = useState<Set<number>>(new Set());
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isBusy, setIsBusy] = useState(false);

	const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), sort, order });
	if (q) query.set('q', q);
	if (group) query.set('group', String(group));
	const { data, error, isLoading, reload } = useAdminData<AdminAttributeList>(`/attributes?${query}`);
	const { data: groups } = useAdminData<AdminAttributeGroup[]>('/attribute-groups');

	const navigate = (changes: Record<string, string | number | null>) => {
		const next = new URLSearchParams(searchParams?.toString());
		for (const [key, value] of Object.entries(changes)) {
			if (value === null || value === '' || value === 0) next.delete(key);
			else next.set(key, String(value));
		}
		if (!('page' in changes)) next.delete('page');
		setSelected(new Set());
		router.push(`${pathname}?${next}`);
	};

	useEffect(() => {
		if (search.trim() === q) return;
		const timer = setTimeout(() => navigate({ q: search.trim() }), 400);
		return () => clearTimeout(timer);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [search]);

	const attributes = data?.attributes ?? [];
	const allSelected = attributes.length > 0 && attributes.every(item => selected.has(item.id));

	const toggle = (id: number) =>
		setSelected(prev => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});

	const sortBy = (key: AdminAttributeSort) =>
		navigate({ sort: key === 'name' ? null : key, order: sort === key && order === 'asc' ? 'desc' : null });

	const removeSelected = async () => {
		const ids = [...selected];
		if (!window.confirm(`Видалити ${ids.length} характеристик(у)?`)) return;
		setIsBusy(true);
		setMessage(null);
		try {
			await adminFetch('DELETE', '/attributes', { ids });
			setMessage({ kind: 'success', text: `Видалено: ${ids.length}` });
			setSelected(new Set());
			invalidateReference();
			reload();
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<div className='max-w-6xl 3xl:max-w-[1600px]'>
			<PageHeader
				title='Характеристики'
				actions={
					<Link href='/admin/attributes/new' className={buttonClass('primary')}>
						+ Додати характеристику
					</Link>
				}
			>
				{data && <p className='text-sm 3xl:text-lg text-slate-500'>Знайдено: {data.totalCount}</p>}
			</PageHeader>
			<AttributeTabs />

			<div className='grid gap-3 md:grid-cols-[1fr_280px] 3xl:grid-cols-[1fr_400px] pb-4'>
				<input type='search' value={search} onChange={e => setSearch(e.target.value)} placeholder='Пошук за назвою' className={inputClass} aria-label='Пошук характеристик' />
				<select value={group} onChange={e => navigate({ group: Number(e.target.value) })} className={inputClass} aria-label='Група'>
					<option value={0}>Усі групи</option>
					{groups?.map(item => (
						<option key={item.id} value={item.id ?? 0}>
							{item.name} ({item.attributeCount})
						</option>
					))}
				</select>
			</div>

			{message && <div className='pb-3'><Alert kind={message.kind}>{message.text}</Alert></div>}
			{error && <div className='pb-3'><Alert>{error}</Alert></div>}

			{selected.size > 0 && (
				<div className='sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2'>
					<span className='text-sm 3xl:text-lg font-medium'>Вибрано: {selected.size}</span>
					<Button variant='danger' onClick={removeSelected} disabled={isBusy}>Видалити</Button>
					<Button variant='ghost' onClick={() => setSelected(new Set())}>Скасувати</Button>
				</div>
			)}

			{!data && isLoading ? (
				<Spinner />
			) : (
				<div className={cn('overflow-x-auto rounded-xl border border-slate-200 bg-white', isLoading && 'opacity-60')}>
					<table className='w-full text-sm 3xl:text-lg'>
						<thead className='bg-slate-50 text-left text-slate-600'>
							<tr>
								<th className='w-10 px-3 py-2'>
									<input
										type='checkbox'
										aria-label='Вибрати всі на сторінці'
										checked={allSelected}
										onChange={() => setSelected(allSelected ? new Set() : new Set(attributes.map(item => item.id)))}
										className='accent-amber-500'
									/>
								</th>
								{COLUMNS.map(column => (
									<th key={column.key} className={cn('px-2 py-2', column.className)}>
										<button type='button' onClick={() => sortBy(column.key)} className='font-medium hover:text-amber-700'>
											{column.label}
											{sort === column.key && (order === 'asc' ? ' ▲' : ' ▼')}
										</button>
									</th>
								))}
								<th className='px-2 py-2 font-medium'>Значення</th>
							</tr>
						</thead>
						<tbody>
							{attributes.map(item => (
								<tr key={item.id} className={cn('border-t border-slate-100 hover:bg-amber-50/50', selected.has(item.id) && 'bg-amber-50')}>
									<td className='px-3 py-2'>
										<input type='checkbox' aria-label={`Вибрати ${item.name}`} checked={selected.has(item.id)} onChange={() => toggle(item.id)} className='accent-amber-500' />
									</td>
									<td className='px-2 py-2'>
										<Link href={`/admin/attributes/${item.id}`} className='font-medium text-slate-900 hover:text-amber-700 hover:underline'>
											{item.name}
										</Link>
										<div className='text-xs 3xl:text-base text-slate-500'>id {item.id}</div>
									</td>
									<td className='px-2 py-2 text-slate-600'>{item.groupName || '—'}</td>
									<td className='px-2 py-2 text-right'>{item.sortOrder}</td>
									<td className='px-2 py-2 text-right'>{item.productCount}</td>
									<td className='px-2 py-2'>
										<div className='flex flex-wrap gap-1'>
											{item.values.map(value => (
												<span key={value} className='rounded bg-slate-100 px-1.5 py-0.5 text-xs 3xl:text-base text-slate-700'>
													{value}
												</span>
											))}
											{item.valueCount > item.values.length && (
												<Link href={`/admin/attributes/${item.id}`} className='px-1 text-xs 3xl:text-base text-amber-700 hover:underline'>
													ще {item.valueCount - item.values.length}
												</Link>
											)}
											{item.valueCount === 0 && <span className='text-slate-400'>—</span>}
										</div>
									</td>
								</tr>
							))}
							{attributes.length === 0 && (
								<tr>
									<td colSpan={6} className='px-3 py-10 text-center text-slate-500'>
										Характеристик не знайдено
									</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			)}

			{data && (
				<div className='pt-4'>
					<Pagination page={data.page} maxPages={Math.ceil(data.totalCount / data.pageSize)} onPageChange={newPage => navigate({ page: newPage })} />
				</div>
			)}
		</div>
	);
};

export default AdminAttributes;
