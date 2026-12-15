'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { adminFetch, useAdminData, useReference } from '@/shared/admin/api';
import { Alert, Button, buttonClass, inputClass, PageHeader, Spinner, StatusBadge } from '@/shared/admin/ui';
import { CategorySelect } from '@/shared/admin/CategorySelect';
import { Pagination } from '@/shared/Pagination';
import { cn } from '@/config';
import type { AdminProductList } from '@/types/admin';

const PAGE_SIZE = 50;

const AdminProducts = () => {
	const searchParams = useSearchParams();
	const router = useRouter();
	const pathname = usePathname() ?? '/admin/products';
	const { reference } = useReference();

	// Пошук і фільтри — в URL, щоб після редагування товару повернутися до того ж списку
	const q = searchParams?.get('q') ?? '';
	const category = Number(searchParams?.get('category')) || 0;
	const status = searchParams?.get('status') ?? '';
	const page = Number(searchParams?.get('page')) || 1;

	const [search, setSearch] = useState(q);
	const [selected, setSelected] = useState<Set<number>>(new Set());
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isBusy, setIsBusy] = useState(false);

	const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
	if (q) query.set('q', q);
	if (category) query.set('category', String(category));
	if (status) query.set('status', status);
	const { data, error, isLoading, reload } = useAdminData<AdminProductList>(`/products?${query}`);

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

	// Пошук запускається через 400 мс після останнього введеного символу
	useEffect(() => {
		if (search.trim() === q) return;
		const timer = setTimeout(() => navigate({ q: search.trim() }), 400);
		return () => clearTimeout(timer);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [search]);

	const products = data?.products ?? [];
	const allSelected = products.length > 0 && products.every(product => selected.has(product.id));

	const toggle = (id: number) =>
		setSelected(prev => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});

	const bulk = async (action: 'enable' | 'disable' | 'delete') => {
		const ids = [...selected];
		if (action === 'delete' && !window.confirm(`Видалити ${ids.length} товар(ів) назавжди? Це не можна скасувати.`)) return;
		setIsBusy(true);
		setMessage(null);
		try {
			await adminFetch('POST', '/products/bulk', { action, ids });
			setMessage({ kind: 'success', text: action === 'delete' ? `Видалено: ${ids.length}` : `Оновлено: ${ids.length}` });
			setSelected(new Set());
			reload();
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<div>
			<PageHeader
				title='Товари'
				actions={
					<Link href='/admin/products/new' className={buttonClass('primary')}>
						+ Додати товар
					</Link>
				}
			>
				{data && <p className='text-sm 3xl:text-lg text-slate-500'>Знайдено: {data.totalCount}</p>}
			</PageHeader>

			<div className='grid gap-3 md:grid-cols-[1fr_280px_180px] 3xl:grid-cols-[1fr_420px_240px] pb-4'>
				<input
					type='search'
					value={search}
					onChange={event => setSearch(event.target.value)}
					placeholder='Пошук за назвою, артикулом, моделлю або id'
					className={inputClass}
					aria-label='Пошук товарів'
				/>
				<CategorySelect
					categories={reference?.categories ?? []}
					value={category}
					onChange={id => navigate({ category: id })}
					emptyLabel='Усі категорії'
				/>
				<select value={status} onChange={event => navigate({ status: event.target.value })} className={inputClass} aria-label='Статус'>
					<option value=''>Будь-який статус</option>
					<option value='on'>Увімкнені</option>
					<option value='off'>Вимкнені</option>
				</select>
			</div>

			{message && <div className='pb-3'><Alert kind={message.kind}>{message.text}</Alert></div>}
			{error && <div className='pb-3'><Alert>{error}</Alert></div>}

			{selected.size > 0 && (
				<div className='sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2'>
					<span className='text-sm 3xl:text-lg font-medium'>Вибрано: {selected.size}</span>
					<Button onClick={() => bulk('enable')} disabled={isBusy}>Увімкнути</Button>
					<Button onClick={() => bulk('disable')} disabled={isBusy}>Вимкнути</Button>
					<Button variant='danger' onClick={() => bulk('delete')} disabled={isBusy}>Видалити</Button>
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
										onChange={() => setSelected(allSelected ? new Set() : new Set(products.map(product => product.id)))}
										className='accent-amber-500'
									/>
								</th>
								<th className='w-16 px-2 py-2'>Фото</th>
								<th className='px-2 py-2'>Назва</th>
								<th className='px-2 py-2'>Артикул</th>
								<th className='px-2 py-2'>Категорія</th>
								<th className='px-2 py-2 text-right'>Ціна</th>
								<th className='px-2 py-2 text-right'>К-сть</th>
								<th className='px-2 py-2'>Статус</th>
							</tr>
						</thead>
						<tbody>
							{products.map(product => (
								<tr key={product.id} className={cn('border-t border-slate-100 hover:bg-amber-50/50', selected.has(product.id) && 'bg-amber-50')}>
									<td className='px-3 py-2'>
										<input
											type='checkbox'
											aria-label={`Вибрати ${product.name}`}
											checked={selected.has(product.id)}
											onChange={() => toggle(product.id)}
											className='accent-amber-500'
										/>
									</td>
									<td className='px-2 py-2'>
										{product.image ? (
											// eslint-disable-next-line @next/next/no-img-element
											<img src={product.image} alt='' loading='lazy' className='h-10 w-10 3xl:h-14 3xl:w-14 rounded object-contain bg-slate-50' />
										) : (
											<div className='h-10 w-10 3xl:h-14 3xl:w-14 rounded bg-slate-100' />
										)}
									</td>
									<td className='px-2 py-2'>
										<Link href={`/admin/products/${product.id}`} className='font-medium text-slate-900 hover:text-amber-700 hover:underline'>
											{product.name}
										</Link>
										<div className='text-xs 3xl:text-base text-slate-500'>
											id {product.id}
											{product.model && ` · ${product.model}`}
										</div>
									</td>
									<td className='px-2 py-2 whitespace-nowrap'>{product.sku}</td>
									<td className='px-2 py-2 text-slate-600'>{product.category ?? '—'}</td>
									<td className='px-2 py-2 text-right whitespace-nowrap'>{product.price.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} грн</td>
									<td className={cn('px-2 py-2 text-right', product.quantity <= 0 && 'text-red-600')}>{product.quantity}</td>
									<td className='px-2 py-2'>
										<StatusBadge on={product.status} />
									</td>
								</tr>
							))}
							{products.length === 0 && (
								<tr>
									<td colSpan={8} className='px-3 py-10 text-center text-slate-500'>
										Товарів не знайдено
									</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			)}

			{data && (
				<div className='pt-4'>
					<Pagination
						page={data.page}
						maxPages={Math.ceil(data.totalCount / data.pageSize)}
						onPageChange={newPage => navigate({ page: newPage })}
					/>
				</div>
			)}
		</div>
	);
};

export default AdminProducts;
