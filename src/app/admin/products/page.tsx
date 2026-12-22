'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { adminFetch, useAdminData, useReference } from '@/shared/admin/api';
import { Alert, Button, buttonClass, inputClass, PageHeader, Spinner, StatusBadge } from '@/shared/admin/ui';
import { CategorySelect } from '@/shared/admin/CategorySelect';
import { MoveToCategoryDialog } from '@/shared/admin/MoveToCategoryDialog';
import { Pagination } from '@/shared/Pagination';
import { cn } from '@/config';
import type { AdminProductList } from '@/types/admin';

const PAGE_SIZE = 50;

// Усі фільтри списку — параметри адреси; ціна дробова, кількість ціла, обидві від 0
const FILTER_KEYS = ['q', 'category', 'status', 'priceFrom', 'priceTo', 'qtyFrom', 'qtyTo'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
type Filters = Record<FilterKey, string>;
const EMPTY_FILTERS = Object.fromEntries(FILTER_KEYS.map(key => [key, ''])) as Filters;

// Поле «від»/«до»: пропускає лише цифри (і для ціни — одну кому чи крапку)
const RangeInput = ({
	value,
	onChange,
	decimal,
	placeholder,
	label,
	invalid,
}: {
	value: string;
	onChange: (value: string) => void;
	decimal: boolean;
	placeholder: string;
	label: string;
	invalid: boolean;
}) => {
	const clean = (text: string) => {
		if (!decimal) return text.replace(/\D/g, '');
		const [whole, ...rest] = text
			.replace(/[^\d.,]/g, '')
			.replace(/,/g, '.')
			.split('.');
		return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
	};
	return (
		<input
			type='text'
			inputMode={decimal ? 'decimal' : 'numeric'}
			value={value}
			onChange={event => onChange(clean(event.target.value))}
			placeholder={placeholder}
			aria-label={label}
			className={cn(inputClass, 'w-28 3xl:w-36', invalid && 'border-red-400')}
		/>
	);
};

const AdminProducts = () => {
	const searchParams = useSearchParams();
	const router = useRouter();
	const pathname = usePathname() ?? '/admin/products';
	const { reference } = useReference();

	// Пошук і фільтри — в URL, щоб після редагування товару повернутися до того ж списку
	const page = Number(searchParams?.get('page')) || 1;
	const applied = Object.fromEntries(FILTER_KEYS.map(key => [key, searchParams?.get(key) ?? ''])) as Filters;
	const appliedKey = FILTER_KEYS.map(key => applied[key]).join('|');
	// Введені, але ще не застосовані значення; застосовуються кнопкою «Застосувати» (або Enter)
	const [draft, setDraft] = useState(applied);
	useEffect(() => setDraft(applied), [appliedKey]); // eslint-disable-line react-hooks/exhaustive-deps
	const set = (key: FilterKey, value: string) => setDraft(prev => ({ ...prev, [key]: value }));
	const normalized = { ...draft, q: draft.q.trim() };
	const isDirty = FILTER_KEYS.some(key => normalized[key] !== applied[key]);
	const hasFilters = FILTER_KEYS.some(key => applied[key] !== '');
	const isReversed = (from: string, to: string) => from !== '' && to !== '' && Number(from) > Number(to);
	const priceReversed = isReversed(draft.priceFrom, draft.priceTo);
	const qtyReversed = isReversed(draft.qtyFrom, draft.qtyTo);
	// -1 — «Без категорії» (у адресі ?category=none)
	const draftCategory = draft.category === 'none' ? -1 : Number(draft.category) || 0;

	const [selected, setSelected] = useState<Set<number>>(new Set());
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isBusy, setIsBusy] = useState(false);
	const [showMove, setShowMove] = useState(false);

	const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
	for (const key of FILTER_KEYS) if (applied[key] !== '') query.set(key, applied[key]);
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

			<form
				onSubmit={event => {
					event.preventDefault();
					if (isDirty) navigate({ ...normalized });
				}}
				className='space-y-3 pb-4'
			>
				<div className='grid gap-3 md:grid-cols-[1fr_280px_180px] 3xl:grid-cols-[1fr_420px_240px]'>
					<input
						type='search'
						value={draft.q}
						onChange={event => set('q', event.target.value)}
						placeholder='Пошук за назвою, артикулом, моделлю або id'
						className={inputClass}
						aria-label='Пошук товарів'
					/>
					<CategorySelect
						categories={reference?.categories ?? []}
						value={draftCategory}
						onChange={id => set('category', id === -1 ? 'none' : id ? String(id) : '')}
						emptyLabel='Усі категорії'
						noneLabel='Без категорії'
					/>
					<select value={draft.status} onChange={event => set('status', event.target.value)} className={inputClass} aria-label='Статус'>
						<option value=''>Будь-який статус</option>
						<option value='on'>Увімкнені</option>
						<option value='off'>Вимкнені</option>
					</select>
				</div>
				<div className='flex flex-wrap items-center gap-x-6 gap-y-3 text-sm 3xl:text-lg text-slate-600'>
					<div className='flex items-center gap-2'>
						<span>Ціна, грн:</span>
						<RangeInput
							value={draft.priceFrom}
							onChange={value => set('priceFrom', value)}
							decimal
							placeholder='від'
							label='Ціна від'
							invalid={priceReversed}
						/>
						<span>—</span>
						<RangeInput
							value={draft.priceTo}
							onChange={value => set('priceTo', value)}
							decimal
							placeholder='до'
							label='Ціна до'
							invalid={priceReversed}
						/>
					</div>
					<div className='flex items-center gap-2'>
						<span>Кількість:</span>
						<RangeInput
							value={draft.qtyFrom}
							onChange={value => set('qtyFrom', value)}
							decimal={false}
							placeholder='від'
							label='Кількість від'
							invalid={qtyReversed}
						/>
						<span>—</span>
						<RangeInput
							value={draft.qtyTo}
							onChange={value => set('qtyTo', value)}
							decimal={false}
							placeholder='до'
							label='Кількість до'
							invalid={qtyReversed}
						/>
					</div>
					<div className='flex items-center gap-2'>
						<Button type='submit' variant={isDirty ? 'primary' : undefined} disabled={!isDirty}>
							Застосувати
						</Button>
						{(hasFilters || isDirty) && (
							<Button
								variant='ghost'
								onClick={() => {
									setDraft(EMPTY_FILTERS);
									if (hasFilters) navigate({ ...EMPTY_FILTERS });
								}}
							>
								Скинути
							</Button>
						)}
					</div>
					{(priceReversed || qtyReversed) && <span className='text-red-600'>«Від» більше за «до» — нічого не знайдеться</span>}
				</div>
			</form>

			{message && (
				<div className='pb-3'>
					<Alert kind={message.kind}>{message.text}</Alert>
				</div>
			)}
			{error && (
				<div className='pb-3'>
					<Alert>{error}</Alert>
				</div>
			)}

			{selected.size > 0 && (
				<div className='sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2'>
					<span className='text-sm 3xl:text-lg font-medium'>Вибрано: {selected.size}</span>
					<Button onClick={() => bulk('enable')} disabled={isBusy}>
						Увімкнути
					</Button>
					<Button onClick={() => bulk('disable')} disabled={isBusy}>
						Вимкнути
					</Button>
					<Button onClick={() => setShowMove(true)} disabled={isBusy || !reference}>
						У категорію…
					</Button>
					<Button variant='danger' onClick={() => bulk('delete')} disabled={isBusy}>
						Видалити
					</Button>
					<Button variant='ghost' onClick={() => setSelected(new Set())}>
						Скасувати
					</Button>
				</div>
			)}

			{showMove && reference && (
				<MoveToCategoryDialog
					ids={[...selected]}
					categories={reference.categories}
					onClose={() => setShowMove(false)}
					onDone={text => {
						setShowMove(false);
						setMessage({ kind: 'success', text });
						setSelected(new Set());
						reload();
					}}
				/>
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
									<td className='px-2 py-2 text-right whitespace-nowrap'>
										{product.price.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} грн
									</td>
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
					<Pagination page={data.page} maxPages={Math.ceil(data.totalCount / data.pageSize)} onPageChange={newPage => navigate({ page: newPage })} />
				</div>
			)}
		</div>
	);
};

export default AdminProducts;
