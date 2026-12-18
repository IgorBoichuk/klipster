'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import { Pagination } from '@/shared/Pagination';
import { ORDERS_CHANGED_EVENT, OrderStatusSelect } from '@/shared/admin/OrderStatusSelect';
import { CarrierBadge } from '@/shared/admin/CarrierBadge';
import { CopyText } from '@/shared/admin/CopyText';
import { PaymentStatusBadge } from '@/shared/admin/PaymentBadge';
import { PAYMENT_STATUS_NAMES, PAYMENT_STATUSES } from '@/shared/paymentLabels';
import { cn, formatDateTime, formatPrice } from '@/config';
import type { OrderList } from '@/types/orders';

// Параметри фільтра в адресі сторінки
const FILTER_KEYS = ['q', 'status', 'payment', 'carrier', 'from', 'to'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const EXPORT_FORMATS = [
	{ value: 'xlsx', label: 'Excel (XLSX)' },
	{ value: 'csv', label: 'CSV' },
	{ value: 'xml', label: 'XML' },
	{ value: 'json', label: 'JSON' },
];

/** Вибір: окремі замовлення або «усі за фільтром, крім знятих» */
interface Selection {
	all: boolean;
	ids: Set<number>; // all=false: обрані
	excluded: Set<number>; // all=true: зняті галки
}
const EMPTY_SELECTION: Selection = { all: false, ids: new Set(), excluded: new Set() };

const AdminOrders = () => {
	const searchParams = useSearchParams();
	const router = useRouter();

	// Увесь рядок відкриває замовлення, як посилання (Ctrl/Cmd або середня кнопка — у новій вкладці).
	// Тег <a> навколо <tr> неприпустимий у HTML, тому — обробник кліку. Галочка, статус і кнопки
	// в рядку працюють як звичайно; виділення тексту (телефону, ЕН) замовлення не відкриває
	const openOrder = (event: React.MouseEvent, id: number) => {
		if ((event.target as HTMLElement).closest('a, button, input, select, textarea, label, [data-row-ignore]')) return;
		if (window.getSelection()?.toString()) return;
		const url = `/admin/orders/${id}`;
		if (event.ctrlKey || event.metaKey || event.button === 1) window.open(url, '_blank', 'noopener');
		else if (event.button === 0) router.push(url);
	};
	const pathname = usePathname() ?? '/admin/orders';
	const param = (key: string) => searchParams?.get(key) ?? '';
	const page = Number(param('page')) || 1;
	// Чернетка фільтрів: застосовується лише кнопкою «Знайти»
	const readFilters = () => Object.fromEntries(FILTER_KEYS.map(key => [key, searchParams?.get(key) ?? ''])) as Record<FilterKey, string>;
	const [draft, setDraft] = useState<Record<FilterKey, string>>(readFilters);
	useEffect(() => setDraft(readFilters()), [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps
	const setFilter = (key: FilterKey, value: string) => setDraft(previous => ({ ...previous, [key]: value }));

	const filterQuery = new URLSearchParams();
	for (const key of FILTER_KEYS) if (param(key)) filterQuery.set(key, param(key));
	const filterKey = filterQuery.toString();
	const query = new URLSearchParams(filterQuery);
	query.set('page', String(page));
	const { data, error, isLoading, reload } = useAdminData<OrderList>(`/orders?${query}`);
	const [actionError, setActionError] = useState<string | null>(null);
	const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
	const [format, setFormat] = useState('xlsx');
	const [isExporting, setIsExporting] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [restock, setRestock] = useState(true);
	const [isDeleting, setIsDeleting] = useState(false);
	const [message, setMessage] = useState<string | null>(null);

	// Інший фільтр — інший набір замовлень: вибір скидається
	useEffect(() => setSelection(EMPTY_SELECTION), [filterKey]);

	const navigate = (changes: Record<string, string | number>) => {
		const next = new URLSearchParams(searchParams?.toString() ?? '');
		for (const [key, value] of Object.entries(changes)) {
			if (value === '' || value === 0) next.delete(key);
			else next.set(key, String(value));
		}
		if (!('page' in changes)) next.delete('page');
		router.push(`${pathname}?${next}`);
	};
	const hasFilters = FILTER_KEYS.some(key => param(key) || draft[key]);
	const applyFilters = () => {
		const next = new URLSearchParams();
		for (const key of FILTER_KEYS) if (draft[key].trim()) next.set(key, draft[key].trim());
		router.push(next.size ? `${pathname}?${next}` : pathname);
	};
	const resetFilters = () => {
		setDraft(Object.fromEntries(FILTER_KEYS.map(key => [key, ''])) as Record<FilterKey, string>);
		router.push(pathname);
	};

	const isSelected = (id: number) => (selection.all ? !selection.excluded.has(id) : selection.ids.has(id));
	const selectedCount = selection.all ? Math.max(0, (data?.total ?? 0) - selection.excluded.size) : selection.ids.size;
	const pageIds = useMemo(() => data?.items.map(order => order.id) ?? [], [data]);
	const pageChecked = pageIds.length > 0 && pageIds.every(isSelected);
	const pageSome = pageIds.some(isSelected);

	const toggle = (id: number, checked: boolean) =>
		setSelection(previous => {
			const key = previous.all ? 'excluded' : 'ids';
			const set = new Set(previous[key]);
			// all: галка знята → у виключення; окремі: галка стоїть → в обрані
			if (previous.all ? !checked : checked) set.add(id);
			else set.delete(id);
			return { ...previous, [key]: set };
		});
	const togglePage = (checked: boolean) =>
		setSelection(previous => {
			const key = previous.all ? 'excluded' : 'ids';
			const set = new Set(previous[key]);
			for (const id of pageIds) {
				if (previous.all ? !checked : checked) set.add(id);
				else set.delete(id);
			}
			return { ...previous, [key]: set };
		});

	const selectionBody = () =>
		selection.all ? { filter: Object.fromEntries(filterQuery.entries()), exclude: [...selection.excluded] } : { ids: [...selection.ids] };

	const deleteSelected = async () => {
		setIsDeleting(true);
		setActionError(null);
		setMessage(null);
		try {
			const result = await adminFetch<{ deleted: number }>('POST', '/orders/delete', { ...selectionBody(), restock });
			setConfirmDelete(false);
			setSelection(EMPTY_SELECTION);
			setMessage(`Видалено замовлень: ${result.deleted.toLocaleString('uk-UA')}`);
			reload();
			window.dispatchEvent(new Event(ORDERS_CHANGED_EVENT)); // лічильник нових замовлень у меню
		} catch (err) {
			setActionError((err as Error).message);
		} finally {
			setIsDeleting(false);
		}
	};

	// Номери обраних для вікна підтвердження (з поточної сторінки або перелік, якщо обрано вручну)
	const selectedNumbers = selection.all ? [] : [...selection.ids].sort((a, b) => b - a);

	const exportSelected = async () => {
		setIsExporting(true);
		setActionError(null);
		try {
			const body = { format, ...selectionBody() };
			const response = await fetch('/api/admin/orders/export', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body),
				cache: 'no-store',
			});
			if (response.status === 401) window.location.href = '/admin/login?next=/admin/orders';
			if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? `Помилка ${response.status}`);
			const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? `orders.${format}`;
			const url = URL.createObjectURL(await response.blob());
			const link = document.createElement('a');
			link.href = url;
			link.download = name;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 10_000);
		} catch (err) {
			setActionError((err as Error).message);
		} finally {
			setIsExporting(false);
		}
	};

	const fieldClass = inputClass.replace('w-full', 'w-auto');

	return (
		<div>
			<PageHeader title='Замовлення' />
			<form
				onSubmit={event => {
					event.preventDefault();
					applyFilters();
				}}
				className='flex flex-wrap items-center gap-2 pb-4'
			>
				<input
					value={draft.q}
					onChange={event => setFilter('q', event.target.value)}
					placeholder='№, прізвище, телефон, email або ЕН'
					title='№ замовлення, прізвище, телефон, email або номер ЕН'
					className={cn(fieldClass, 'w-72')}
					aria-label='Пошук замовлень'
				/>
				<select value={draft.status} onChange={event => setFilter('status', event.target.value)} className={fieldClass} aria-label='Статус'>
					<option value=''>Усі статуси</option>
					{data?.options.map(item => (
						<option key={item.id} value={item.id}>
							{item.name}
						</option>
					))}
				</select>
				<select value={draft.payment} onChange={event => setFilter('payment', event.target.value)} className={fieldClass} aria-label='Статус оплати'>
					<option value=''>Будь-яка оплата</option>
					{PAYMENT_STATUSES.map(status => (
						<option key={status} value={status}>
							{PAYMENT_STATUS_NAMES[status]}
						</option>
					))}
				</select>
				<select
					value={draft.carrier}
					onChange={event => setFilter('carrier', event.target.value)}
					className={fieldClass}
					aria-label='Поштовий сервіс'
				>
					<option value=''>Усі служби доставки</option>
					<option value='novaposhta'>Нова Пошта</option>
					<option value='ukrposhta'>Укрпошта</option>
					<option value='none'>Інша доставка</option>
				</select>
				<label className='inline-flex items-center gap-1.5 text-sm 3xl:text-lg text-slate-600'>
					з
					<input
						type='date'
						value={draft.from}
						max={draft.to || undefined}
						onChange={event => setFilter('from', event.target.value)}
						className={fieldClass}
						aria-label='Дата з'
					/>
				</label>
				<label className='inline-flex items-center gap-1.5 text-sm 3xl:text-lg text-slate-600'>
					по
					<input
						type='date'
						value={draft.to}
						min={draft.from || undefined}
						onChange={event => setFilter('to', event.target.value)}
						className={fieldClass}
						aria-label='Дата по'
					/>
				</label>
				<Button type='submit' variant='primary'>
					Знайти
				</Button>
				<Button onClick={resetFilters} disabled={!hasFilters}>
					Скинути фільтри
				</Button>
			</form>

			{error && <Alert>{error}</Alert>}
			{actionError && <Alert>{actionError}</Alert>}
			{message && <Alert kind='success'>{message}</Alert>}
			{isLoading && !data && <Spinner />}
			{data && (
				<>
					<div className='flex flex-wrap items-center gap-x-4 gap-y-2 pb-2'>
						<p className='text-sm 3xl:text-lg text-slate-500'>Знайдено: {data.total.toLocaleString('uk-UA')}</p>
						<div className={cn('flex flex-wrap items-center gap-2 text-sm 3xl:text-lg', selectedCount ? 'text-slate-800' : 'text-slate-500')}>
							<span>
								Обрано: <b>{selectedCount.toLocaleString('uk-UA')}</b>
								{selection.all && ' (усі відфільтровані)'}
							</span>
							{!selection.all && data.total > 0 && (
								<Button variant='ghost' className='px-2 py-1' onClick={() => setSelection({ all: true, ids: new Set(), excluded: new Set() })}>
									Обрати всі відфільтровані ({data.total.toLocaleString('uk-UA')})
								</Button>
							)}
							{selectedCount > 0 && (
								<Button variant='ghost' className='px-2 py-1' onClick={() => setSelection(EMPTY_SELECTION)}>
									Зняти вибір
								</Button>
							)}
						</div>
						<div className='ml-auto flex flex-wrap items-center gap-2'>
							<Button
								variant='danger'
								onClick={() => {
									setRestock(true);
									setConfirmDelete(true);
								}}
								disabled={!selectedCount || isDeleting}
							>
								Видалити обрані{selectedCount ? ` (${selectedCount.toLocaleString('uk-UA')})` : ''}
							</Button>
							<select value={format} onChange={event => setFormat(event.target.value)} className={fieldClass} aria-label='Формат експорту'>
								{EXPORT_FORMATS.map(item => (
									<option key={item.value} value={item.value}>
										{item.label}
									</option>
								))}
							</select>
							<Button variant='primary' onClick={exportSelected} disabled={!selectedCount || isExporting}>
								{isExporting ? 'Формування…' : `Експортувати обрані${selectedCount ? ` (${selectedCount.toLocaleString('uk-UA')})` : ''}`}
							</Button>
						</div>
					</div>
					<div className='overflow-x-auto rounded-xl border border-slate-200 bg-white'>
						<table className='w-full text-sm 3xl:text-lg'>
							<thead className='bg-slate-50 text-left text-slate-600'>
								<tr>
									<th className='w-10 px-3 py-2'>
										<input
											type='checkbox'
											checked={pageChecked}
											ref={element => {
												if (element) element.indeterminate = pageSome && !pageChecked;
											}}
											onChange={event => togglePage(event.target.checked)}
											className='h-4 w-4 accent-amber-500'
											aria-label='Обрати всі на сторінці'
											title='Обрати всі на сторінці'
										/>
									</th>
									<th className='px-3 py-2 font-medium'>№</th>
									<th className='px-3 py-2 font-medium'>Дата і час</th>
									<th className='px-3 py-2 font-medium'>Покупець</th>
									<th className='px-3 py-2 font-medium'>Сума</th>
									<th className='px-3 py-2 font-medium'>Статус</th>
									<th className='px-3 py-2 font-medium'>Оплата</th>
									<th className='px-3 py-2 font-medium'>Доставка / ЕН</th>
								</tr>
							</thead>
							<tbody>
								{data.items.map(order => (
									<tr
										key={order.id}
										onClick={event => openOrder(event, order.id)}
										onAuxClick={event => openOrder(event, order.id)}
										className={cn('border-t border-slate-100 cursor-pointer hover:bg-amber-50/40', isSelected(order.id) && 'bg-amber-50/60')}
									>
										<td className='px-3 py-2 cursor-default' data-row-ignore>
											<input
												type='checkbox'
												checked={isSelected(order.id)}
												onChange={event => toggle(order.id, event.target.checked)}
												className='h-4 w-4 accent-amber-500'
												aria-label={`Обрати замовлення ${order.id}`}
											/>
										</td>
										<td className='px-3 py-2'>
											<Link href={`/admin/orders/${order.id}`} className='font-medium text-amber-700 underline'>
												{order.id}
											</Link>
										</td>
										<td className='px-3 py-2 whitespace-nowrap'>{formatDateTime(order.date)}</td>
										<td className='px-3 py-2'>
											{order.customer}
											<div className='text-xs 3xl:text-base text-slate-500'>{order.telephone}</div>
										</td>
										<td className='px-3 py-2 whitespace-nowrap'>{formatPrice(order.total)}</td>
										<td className='px-3 py-2 min-w-56 cursor-default' data-row-ignore>
											<OrderStatusSelect
												orderId={order.id}
												statusId={order.statusId}
												statusName={order.status}
												options={data.options}
												onChanged={() => {
													setActionError(null);
													reload();
												}}
												onError={setActionError}
											/>
										</td>
										<td className='px-3 py-2'>
											<PaymentStatusBadge status={order.payment.status} />
											<div className='pt-0.5 text-xs 3xl:text-base text-slate-500 whitespace-nowrap'>{order.payment.methodName}</div>
										</td>
										<td className='px-3 py-2 whitespace-nowrap'>
											{order.carrier ? <CarrierBadge carrier={order.carrier} /> : '—'}
											{order.shipmentNumber && (
												<div className='pt-0.5 text-xs 3xl:text-base text-slate-600'>
													ЕН <CopyText value={order.shipmentNumber} />
												</div>
											)}
										</td>
									</tr>
								))}
								{!data.items.length && (
									<tr>
										<td colSpan={8} className='px-3 py-6 text-center text-slate-500'>
											Замовлень не знайдено
										</td>
									</tr>
								)}
							</tbody>
						</table>
					</div>
					{confirmDelete && (
						<div
							className='fixed inset-0 z-50 grid place-items-center bg-black/40 p-4'
							role='dialog'
							aria-modal='true'
							aria-labelledby='delete-orders-title'
							onKeyDown={event => event.key === 'Escape' && !isDeleting && setConfirmDelete(false)}
						>
							<div className='grid w-full max-w-md gap-3 rounded-xl bg-white p-5 shadow-xl'>
								<h2 id='delete-orders-title' className='text-lg 3xl:text-2xl font-semibold'>
									{selectedCount === 1
										? `Видалити замовлення №${selectedNumbers[0] ?? ''}?`
										: `Видалити ${selectedCount.toLocaleString('uk-UA')} замовлень?`}
								</h2>
								{selectedCount > 1 && selectedNumbers.length > 0 && (
									<p className='text-sm 3xl:text-lg text-slate-600'>
										№ {selectedNumbers.slice(0, 20).join(', ')}
										{selectedNumbers.length > 20 && ` …і ще ${selectedNumbers.length - 20}`}
									</p>
								)}
								{selection.all && (
									<p className='text-sm 3xl:text-lg text-slate-600'>
										Усі замовлення за поточним фільтром{selection.excluded.size ? `, крім ${selection.excluded.size} знятих` : ''}.
									</p>
								)}
								<p className='text-sm 3xl:text-lg text-red-700'>
									Буде видалено замовлення разом з товарами, історією, доставкою, ЕН, оплатою й чеками. Відновити їх не можна.
								</p>
								<label className='inline-flex items-center gap-2 text-sm 3xl:text-lg'>
									<input
										type='checkbox'
										checked={restock}
										onChange={event => setRestock(event.target.checked)}
										className='h-4 w-4 accent-amber-500'
									/>
									Повернути товари на склад (крім уже скасованих замовлень)
								</label>
								<div className='flex justify-end gap-2'>
									<Button onClick={() => setConfirmDelete(false)} disabled={isDeleting} autoFocus>
										Скасувати
									</Button>
									<Button variant='danger' onClick={deleteSelected} disabled={isDeleting}>
										{isDeleting ? 'Видалення…' : 'Видалити'}
									</Button>
								</div>
							</div>
						</div>
					)}
					<div className='pt-4'>
						<Pagination page={data.page} maxPages={data.pages} onPageChange={newPage => navigate({ page: newPage })} />
					</div>
				</>
			)}
		</div>
	);
};

export default AdminOrders;
