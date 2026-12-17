'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAdminData } from '@/shared/admin/api';
import { Alert, Button, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import { Pagination } from '@/shared/Pagination';
import { OrderStatusSelect } from '@/shared/admin/OrderStatusSelect';
import { CarrierBadge } from '@/shared/admin/CarrierBadge';
import { CopyText } from '@/shared/admin/CopyText';
import { PaymentStatusBadge } from '@/shared/admin/PaymentBadge';
import { formatDateTime, formatPrice } from '@/config';
import type { OrderList } from '@/types/orders';

const AdminOrders = () => {
	const searchParams = useSearchParams();
	const router = useRouter();
	const pathname = usePathname() ?? '/admin/orders';
	const q = searchParams?.get('q') ?? '';
	const status = Number(searchParams?.get('status')) || 0;
	const page = Number(searchParams?.get('page')) || 1;
	const [search, setSearch] = useState(q);
	useEffect(() => setSearch(q), [q]);

	const query = new URLSearchParams({ page: String(page) });
	if (q) query.set('q', q);
	if (status) query.set('status', String(status));
	const { data, error, isLoading, reload } = useAdminData<OrderList>(`/orders?${query}`);
	const [actionError, setActionError] = useState<string | null>(null);

	const navigate = (changes: Record<string, string | number>) => {
		const next = new URLSearchParams(searchParams?.toString() ?? '');
		for (const [key, value] of Object.entries(changes)) {
			if (value === '' || value === 0) next.delete(key);
			else next.set(key, String(value));
		}
		if (!('page' in changes)) next.delete('page');
		router.push(`${pathname}?${next}`);
	};

	return (
		<div>
			<PageHeader title='Замовлення' />
			<form
				onSubmit={event => {
					event.preventDefault();
					navigate({ q: search.trim() });
				}}
				className='flex flex-wrap gap-2 pb-4'
			>
				<input
					value={search}
					onChange={event => setSearch(event.target.value)}
					placeholder='№ замовлення, прізвище, телефон, email або номер ЕН'
					className={`${inputClass} max-w-md`}
					aria-label='Пошук замовлень'
				/>
				<select
					value={status}
					onChange={event => navigate({ status: Number(event.target.value) })}
					className={`${inputClass} max-w-60`}
					aria-label='Статус'
				>
					<option value={0}>Усі статуси</option>
					{data?.statuses.map(item => (
						<option key={item.id} value={item.id}>
							{item.name}
						</option>
					))}
				</select>
				<Button type='submit'>Знайти</Button>
			</form>

			{error && <Alert>{error}</Alert>}
			{actionError && <Alert>{actionError}</Alert>}
			{isLoading && !data && <Spinner />}
			{data && (
				<>
					<p className='pb-2 text-sm 3xl:text-lg text-slate-500'>Знайдено: {data.total.toLocaleString('uk-UA')}</p>
					<div className='overflow-x-auto rounded-xl border border-slate-200 bg-white'>
						<table className='w-full text-sm 3xl:text-lg'>
							<thead className='bg-slate-50 text-left text-slate-600'>
								<tr>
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
									<tr key={order.id} className='border-t border-slate-100 hover:bg-amber-50/40'>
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
										<td className='px-3 py-2 min-w-56'>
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
										<td colSpan={7} className='px-3 py-6 text-center text-slate-500'>
											Замовлень не знайдено
										</td>
									</tr>
								)}
							</tbody>
						</table>
					</div>
					<div className='pt-4'>
						<Pagination page={data.page} maxPages={data.pages} onPageChange={newPage => navigate({ page: newPage })} />
					</div>
				</>
			)}
		</div>
	);
};

export default AdminOrders;
