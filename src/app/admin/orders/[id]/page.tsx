'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, buttonClass, Card, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import { cn, formatDateTime, formatPrice } from '@/config';
import { OrderStatusSelect } from '@/shared/admin/OrderStatusSelect';
import { CarrierBadge } from '@/shared/admin/CarrierBadge';
import { CopyText } from '@/shared/admin/CopyText';
import { MessengerLinks } from '@/shared/admin/MessengerLinks';
import { PaymentCard } from '@/shared/admin/PaymentCard';
import { PaymentStatusBadge } from '@/shared/admin/PaymentBadge';
import type { OrderDetails } from '@/types/orders';
import type { OrderShipment, ShipmentParams } from '@/types/shipping';

const trackingUrl = (shipment: OrderShipment) =>
	shipment.carrier === 'novaposhta'
		? `https://novaposhta.ua/tracking/?cargo_number=${encodeURIComponent(shipment.number)}`
		: `https://track.ukrposhta.ua/tracking_UA.html?barcode=${encodeURIComponent(shipment.number)}`;

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
	<div className='grid grid-cols-[140px_1fr] 3xl:grid-cols-[200px_1fr] gap-2 py-1'>
		<span className='text-slate-500'>{label}</span>
		<span>{children}</span>
	</div>
);

// ---------- ЕН ----------

const ShipmentCard = ({ order, onChanged, onReload }: { order: OrderDetails; onChanged: (order: OrderDetails) => void; onReload: () => void }) => {
	const [params, setParams] = useState<ShipmentParams | null>(order.defaults);
	const [error, setError] = useState<string | null>(null);
	const [isBusy, setIsBusy] = useState(false);
	useEffect(() => setParams(order.defaults), [order.defaults]);

	const { delivery, shipment } = order;
	const set = <K extends keyof ShipmentParams>(key: K, value: ShipmentParams[K]) => setParams(prev => (prev ? { ...prev, [key]: value } : prev));

	const create = async () => {
		if (!params) return;
		setIsBusy(true);
		setError(null);
		try {
			await adminFetch('POST', `/orders/${order.id}/shipment`, params);
			onReload();
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setIsBusy(false);
		}
	};

	const remove = async () => {
		if (!shipment || !window.confirm(`Видалити ЕН ${shipment.number} у кабінеті служби?`)) return;
		setIsBusy(true);
		setError(null);
		try {
			await adminFetch('DELETE', `/orders/${order.id}/shipment`);
			onReload();
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setIsBusy(false);
		}
	};

	const checkTracking = async () => {
		setIsBusy(true);
		setError(null);
		try {
			onChanged(await adminFetch<OrderDetails>('POST', `/orders/${order.id}/tracking`));
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setIsBusy(false);
		}
	};

	if (shipment) {
		return (
			<Card title='Електронна накладна' actions={<CarrierBadge carrier={shipment.carrier} />}>
				<div className='grid gap-3 text-sm 3xl:text-lg'>
					<Row label='Номер'>
						<span className='font-mono text-base 3xl:text-xl font-semibold'>{shipment.number}</span>{' '}
						<a href={trackingUrl(shipment)} target='_blank' rel='noopener noreferrer' className='text-amber-700 underline'>
							відстежити
						</a>
					</Row>
					{shipment.cost !== null && <Row label='Вартість доставки'>{formatPrice(shipment.cost)}</Row>}
					<Row label='Стан доставки'>
						{order.tracking ? (
							<>
								{order.tracking.text || order.tracking.code}{' '}
								<span className='text-xs 3xl:text-base text-slate-500'>(перевірено {formatDateTime(order.tracking.checkedAt)})</span>
							</>
						) : (
							<span className='text-slate-500'>ще не перевірявся — оновлюється автоматично кожні 30 хв</span>
						)}
					</Row>
					<Row label='Створено'>
						{formatDateTime(shipment.createdAt)} {shipment.createdBy && `(${shipment.createdBy})`}
					</Row>
					<div className='flex flex-wrap gap-2 pt-2'>
						<a href={`/api/admin/orders/${order.id}/label?kind=document`} target='_blank' rel='noopener' className={buttonClass('primary')}>
							{shipment.carrier === 'novaposhta' ? 'Друкувати ЕН' : 'Друкувати ярлик'}
						</a>
						{shipment.carrier === 'novaposhta' && (
							<a href={`/api/admin/orders/${order.id}/label?kind=marking`} target='_blank' rel='noopener' className={buttonClass()}>
								Маркування 100×100
							</a>
						)}
						<Button onClick={checkTracking} disabled={isBusy}>
							Перевірити стан доставки
						</Button>
						<Button variant='danger' onClick={remove} disabled={isBusy}>
							Видалити ЕН
						</Button>
					</div>
					{error && <Alert>{error}</Alert>}
				</div>
			</Card>
		);
	}

	if (!delivery || !params) {
		return (
			<Card title='Електронна накладна'>
				<Alert>{order.deliveryProblem ?? 'Не вдалося визначити доставку'}</Alert>
			</Card>
		);
	}

	const isNp = delivery.carrier === 'novaposhta';
	const numberInput = (key: 'weight' | 'length' | 'width' | 'height' | 'declaredPrice', label: string, step = '1') => (
		<Field label={label} htmlFor={`en-${key}`}>
			<input
				id={`en-${key}`}
				type='number'
				min={0}
				step={step}
				value={params[key]}
				onChange={event => set(key, Number(event.target.value))}
				className={inputClass}
			/>
		</Field>
	);

	return (
		<Card title='Електронна накладна' actions={<CarrierBadge carrier={delivery.carrier} />}>
			<div className='grid gap-3'>
				<div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-3'>
					<Field label='Хто платить за доставку' htmlFor='en-payer'>
						<select
							id='en-payer'
							value={params.payer}
							onChange={event => set('payer', event.target.value as ShipmentParams['payer'])}
							className={inputClass}
						>
							<option value='Recipient'>Отримувач</option>
							<option value='Sender'>Відправник (ми)</option>
						</select>
					</Field>
					{numberInput('weight', isNp ? 'Вага, кг' : 'Вага, г', isNp ? '0.1' : '1')}
					{numberInput('declaredPrice', 'Оголошена вартість, грн')}
					{numberInput('length', 'Довжина, см')}
					{numberInput('width', 'Ширина, см')}
					{numberInput('height', 'Висота, см')}
					<Field label='Опис вантажу' htmlFor='en-description' className='sm:col-span-2 lg:col-span-3'>
						<input
							id='en-description'
							value={params.description}
							maxLength={100}
							onChange={event => set('description', event.target.value)}
							className={inputClass}
						/>
					</Field>
					{isNp && delivery.service === 'courier' && (
						<>
							<Field label='Вулиця' htmlFor='en-street'>
								<input id='en-street' value={params.street ?? ''} onChange={event => set('street', event.target.value)} className={inputClass} />
							</Field>
							<Field label='Будинок' htmlFor='en-house'>
								<input id='en-house' value={params.house ?? ''} onChange={event => set('house', event.target.value)} className={inputClass} />
							</Field>
							<Field label='Квартира' htmlFor='en-flat'>
								<input id='en-flat' value={params.flat ?? ''} onChange={event => set('flat', event.target.value)} className={inputClass} />
							</Field>
						</>
					)}
					{!isNp && (
						<>
							<Field label='Індекс відділення отримувача' htmlFor='en-postcode'>
								<input
									id='en-postcode'
									inputMode='numeric'
									maxLength={5}
									value={params.postcode ?? ''}
									onChange={event => set('postcode', event.target.value.replace(/\D/g, ''))}
									className={inputClass}
								/>
							</Field>
							<Field label='По батькові отримувача' hint='Необов’язково' htmlFor='en-middle'>
								<input
									id='en-middle'
									value={params.middleName ?? ''}
									onChange={event => set('middleName', event.target.value)}
									className={inputClass}
								/>
							</Field>
						</>
					)}
				</div>
				<div className='flex flex-wrap items-center gap-3'>
					<Button variant='primary' onClick={create} disabled={isBusy}>
						{isBusy ? 'Створення…' : 'Згенерувати ЕН'}
					</Button>
					<span className='text-xs 3xl:text-base text-slate-500'>
						Накладна створюється в кабінеті {isNp ? 'Нової Пошти' : 'Укрпошти'} від відправника з Налаштувань → Поштові сервіси →{' '}
						{isNp ? 'Нова Пошта' : 'Укрпошта'}.
					</span>
				</div>
				{error && <Alert>{error}</Alert>}
			</div>
		</Card>
	);
};

// ---------- сторінка ----------

const AdminOrder = ({ params }: { params: Promise<{ id: string }> }) => {
	const { id } = use(params);
	const { data, error, reload } = useAdminData<OrderDetails>(`/orders/${encodeURIComponent(id)}`);
	// Після зміни статусу сервер повертає оновлене замовлення — показуємо його без повторного запиту
	const [order, setOrder] = useState<OrderDetails | null>(null);
	const [actionError, setActionError] = useState<string | null>(null);
	useEffect(() => setOrder(data), [data]);

	if (error) return <Alert>{error}</Alert>;
	if (!order) return <Spinner />;

	const delivery = order.delivery;
	return (
		<div className='grid gap-4'>
			<PageHeader
				title={`Замовлення №${order.id}`}
				actions={
					<Link href='/admin/orders' className={buttonClass()}>
						← До списку
					</Link>
				}
			>
				<div className='flex flex-wrap items-center gap-3 text-sm 3xl:text-lg text-slate-500'>
					<span>
						Створено: <span className='font-medium text-slate-800'>{formatDateTime(order.date)}</span>
					</span>
					<span className='flex items-center gap-2'>
						Статус:
						<OrderStatusSelect
							orderId={order.id}
							statusId={order.statusId}
							statusName={order.status}
							options={order.options}
							onChanged={next => {
								setActionError(null);
								setOrder(next);
							}}
							onError={setActionError}
							className='w-auto text-slate-900'
						/>
					</span>
					<span className='flex items-center gap-2'>
						Оплата: <PaymentStatusBadge status={order.payment.status} className='text-sm 3xl:text-lg' />
					</span>
				</div>
			</PageHeader>
			{actionError && <Alert>{actionError}</Alert>}

			<div className='grid gap-4 lg:grid-cols-2'>
				<Card title='Покупець'>
					<div className='text-sm 3xl:text-lg'>
						<Row label='Ім’я'>
							{order.lastname} {order.firstname}
						</Row>
						<Row label='Телефон'>
							<span className='flex flex-wrap items-center gap-x-3 gap-y-1'>
								<a href={`tel:${order.telephone}`} className='underline'>
									{order.telephone}
								</a>
								<MessengerLinks phone={order.telephone} />
							</span>
						</Row>
						{order.email && <Row label='Email'>{order.email}</Row>}
						<Row label='Оплата'>{order.payment.methodName}</Row>
						{order.comment && <Row label='Коментар'>{order.comment}</Row>}
					</div>
				</Card>
				<Card title='Доставка'>
					<div className='text-sm 3xl:text-lg'>
						<Row label='Спосіб'>
							{delivery ? (
								<span className='flex flex-wrap items-center gap-2'>
									<CarrierBadge carrier={delivery.carrier} withName={false} />
									{order.shippingMethod}
								</span>
							) : (
								order.shippingMethod
							)}
						</Row>
						<Row label='Місто'>{delivery?.cityName || order.shippingCity}</Row>
						{delivery?.carrier === 'ukrposhta' ? (
							<Row label='Індекс'>{delivery.postcode || '—'}</Row>
						) : (
							<Row label='Адреса'>{order.shippingAddress}</Row>
						)}
						<Row label='ЕН'>
							{order.shipment ? (
								<CopyText value={order.shipment.number} className='font-semibold' />
							) : (
								<span className='text-slate-500'>ще не створена</span>
							)}
						</Row>
					</div>
				</Card>
			</div>

			<Card title='Товари'>
				<div className='overflow-x-auto'>
					<table className='w-full text-sm 3xl:text-lg'>
						<thead className='text-left text-slate-500'>
							<tr>
								<th className='py-2 pr-3 font-medium'>Товар</th>
								<th className='py-2 pr-3 font-medium'>Модель</th>
								<th className='py-2 pr-3 font-medium text-right'>Кількість</th>
								<th className='py-2 pr-3 font-medium text-right'>Ціна</th>
								<th className='py-2 font-medium text-right'>Сума</th>
							</tr>
						</thead>
						<tbody>
							{order.items.map((item, index) => (
								<tr key={index} className='border-t border-slate-100'>
									<td className='py-2 pr-3'>
										<div className='flex items-center gap-3'>
											{item.image ? (
												// eslint-disable-next-line @next/next/no-img-element
												<img
													src={item.image}
													alt=''
													width={70}
													height={70}
													loading='lazy'
													className='h-[70px] w-[70px] shrink-0 rounded border border-slate-200 bg-white object-contain'
												/>
											) : (
												<div className='h-[70px] w-[70px] shrink-0 rounded border border-dashed border-slate-300 bg-slate-50' />
											)}
											<div>
												<Link href={`/admin/products/${item.productId}`} className='underline'>
													{item.name}
												</Link>
												<div className='text-xs 3xl:text-base text-slate-500'>Артикул: {item.sku || '—'}</div>
												<div
													className={cn(
														'text-xs 3xl:text-base',
														item.stock === null ? 'text-slate-500' : item.stock > 0 ? 'text-green-700' : 'text-red-600'
													)}
												>
													В наявності: {item.stock === null ? 'товар видалено' : `${item.stock} шт.`}
												</div>
											</div>
										</div>
									</td>
									<td className='py-2 pr-3'>{item.model}</td>
									<td className='py-2 pr-3 text-right'>{item.quantity}</td>
									<td className='py-2 pr-3 text-right whitespace-nowrap'>{formatPrice(item.price)}</td>
									<td className='py-2 text-right whitespace-nowrap'>{formatPrice(item.total)}</td>
								</tr>
							))}
						</tbody>
						<tfoot>
							<tr className='border-t border-slate-200 font-semibold'>
								<td colSpan={4} className='py-2 pr-3 text-right'>
									Разом
								</td>
								<td className='py-2 text-right whitespace-nowrap'>{formatPrice(order.total)}</td>
							</tr>
						</tfoot>
					</table>
				</div>
			</Card>

			<PaymentCard order={order} onChanged={setOrder} />

			<ShipmentCard order={order} onChanged={setOrder} onReload={reload} />

			{order.history.length > 0 && (
				<Card title='Історія'>
					<ul className='grid gap-2 text-sm 3xl:text-lg'>
						{order.history.map((item, index) => (
							<li key={index} className={cn('grid gap-1 sm:grid-cols-[180px_160px_1fr]')}>
								<span className='text-slate-500'>{formatDateTime(item.date)}</span>
								<span className='font-medium'>{item.status}</span>
								<span>{item.comment}</span>
							</li>
						))}
					</ul>
				</Card>
			)}
		</div>
	);
};

export default AdminOrder;
