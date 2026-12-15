'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useAdminData } from '@/shared/admin/api';
import { Alert, buttonClass, inputClass, PageHeader, Spinner, StatusBadge } from '@/shared/admin/ui';
import { cn } from '@/config';
import type { AdminCategory } from '@/types/admin';

const AdminCategories = () => {
	const { data, error } = useAdminData<AdminCategory[]>('/categories');
	const [search, setSearch] = useState('');
	// Розгорнуті гілки; за замовчуванням дерево згорнуте — видно лише кореневі категорії
	const [expanded, setExpanded] = useState<Set<number>>(new Set());

	const hasChildren = useMemo(() => new Set((data ?? []).map(category => category.parentId)), [data]);

	const visible = useMemo(() => {
		const list = data ?? [];
		const term = search.trim().toLowerCase();
		if (term) return list.filter(category => category.name.toLowerCase().includes(term) || category.keyword.includes(term));
		// Ховаємо підкатегорії згорнутих гілок
		const hidden = new Set<number>();
		return list.filter(category => {
			if (category.level > 0 && (hidden.has(category.parentId) || !expanded.has(category.parentId))) {
				hidden.add(category.id);
				return false;
			}
			return true;
		});
	}, [data, search, expanded]);

	const toggle = (id: number) =>
		setExpanded(prev => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});

	if (error) return <Alert>{error}</Alert>;
	if (!data) return <Spinner />;

	return (
		<div>
			<PageHeader
				title='Категорії'
				actions={
					<Link href='/admin/categories/new' className={buttonClass('primary')}>
						+ Додати категорію
					</Link>
				}
			>
				<p className='text-sm 3xl:text-lg text-slate-500'>Усього: {data.length}</p>
			</PageHeader>

			<div className='flex flex-wrap gap-3 pb-4'>
				<input
					type='search'
					value={search}
					onChange={event => setSearch(event.target.value)}
					placeholder='Пошук категорії'
					className={cn(inputClass, 'max-w-md')}
					aria-label='Пошук категорії'
				/>
				<button type='button' className='text-sm 3xl:text-lg text-slate-600 underline' onClick={() => setExpanded(new Set())}>
					Згорнути все
				</button>
				<button type='button' className='text-sm 3xl:text-lg text-slate-600 underline' onClick={() => setExpanded(new Set(hasChildren))}>
					Розгорнути все
				</button>
			</div>

			<div className='overflow-x-auto rounded-xl border border-slate-200 bg-white'>
				<table className='w-full text-sm 3xl:text-lg'>
					<thead className='bg-slate-50 text-left text-slate-600'>
						<tr>
							<th className='px-3 py-2'>Назва</th>
							<th className='px-2 py-2'>SEO-адреса</th>
							<th className='px-2 py-2 text-right' title='Товари самої категорії / разом з підкатегоріями'>Товарів</th>
							<th className='px-2 py-2'>Статус</th>
							<th className='px-2 py-2' />
						</tr>
					</thead>
					<tbody>
						{visible.map(category => (
							<tr key={category.id} className='border-t border-slate-100 hover:bg-amber-50/50'>
								<td className='px-3 py-1.5'>
									<div className='flex items-center gap-1' style={{ paddingLeft: search ? 0 : `${category.level * 1.5}rem` }}>
										{hasChildren.has(category.id) && !search ? (
											<button
												type='button'
												onClick={() => toggle(category.id)}
												className='w-5 text-slate-500'
												aria-label={expanded.has(category.id) ? 'Згорнути' : 'Розгорнути'}
											>
												{expanded.has(category.id) ? '▾' : '▸'}
											</button>
										) : (
											<span className='w-5' />
										)}
										<Link href={`/admin/categories/${category.id}`} className={cn('hover:text-amber-700 hover:underline', category.level === 0 && 'font-semibold')}>
											{category.name}
										</Link>
									</div>
								</td>
								<td className='px-2 py-1.5 text-slate-500'>{category.keyword || '—'}</td>
								<td className='px-2 py-1.5 text-right whitespace-nowrap'>
									{category.productCount}
									{category.branchCount !== category.productCount && <span className='text-slate-400'> / {category.branchCount}</span>}
								</td>
								<td className='px-2 py-1.5'>
									<StatusBadge on={category.status} />
								</td>
								<td className='px-2 py-1.5 whitespace-nowrap text-right'>
									<Link href={`/admin/categories/${category.id}?tab=attributes`} className='text-amber-700 hover:underline'>
										Характеристики
									</Link>
									<span className='px-2 text-slate-300'>|</span>
									<Link href={`/admin/products?category=${category.id}`} className='text-slate-600 hover:underline'>
										Товари
									</Link>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
};

export default AdminCategories;
