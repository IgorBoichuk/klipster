'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { readLastOrder, type LastOrder } from '@/helpers/lastOrder';
import { Requisites } from '@/shared/Requisites';
import { SectionTitle } from '@/shared/SectionTitle';
import { formatPrice, telegramLink, viberLink } from '@/config';
import { useSite } from '@/app/providers/SiteProvider';
import { PayOnlineButton } from '@/shared/checkout/PayOnlineButton';

const OrderSuccess = () => {
	const { settings } = useSite();
	const [order, setOrder] = useState<LastOrder | null | undefined>(undefined);

	useEffect(() => setOrder(readLastOrder()), []);

	if (order === undefined) return null; // ще читаємо sessionStorage

	if (!order) {
		return (
			<div className='py-10 3xl:text-xl'>
				<SectionTitle title='Замовлення' />
				<p className='pb-6'>Інформацію про замовлення не знайдено.</p>
				<Link href='/' className='rounded-xl bg-cyellow px-4 py-2'>
					На головну
				</Link>
			</div>
		);
	}

	return (
		<div className='pb-10 3xl:text-xl max-w-3xl 3xl:max-w-5xl'>
			<SectionTitle title={`Дякуємо! Замовлення №${order.orderId} прийнято`} />

			<div className='grid gap-6 3xl:gap-10'>
				{order.payment?.online && (
					<section className='rounded-xl border-2 border-amber-400 bg-amber-50 p-4 3xl:p-8 grid gap-3'>
						<h2 className='text-lg 3xl:text-2xl font-semibold'>Оплатіть {formatPrice(order.total)} онлайн</h2>
						{order.payError && <p className='text-red-700'>Не вдалося відкрити сторінку оплати: {order.payError}</p>}
						<p>Карткою Visa / Mastercard, Google Pay або Apple Pay. Замовлення вже прийняте — можна оплатити зараз або пізніше.</p>
						<PayOnlineButton orderId={order.orderId} token={order.payment.token} />
						<Link
							href={`/checkout/payment?order=${order.orderId}&t=${order.payment.token}`}
							className='justify-self-start text-sm 3xl:text-lg text-amber-700 underline'
						>
							Перевірити стан оплати
						</Link>
					</section>
				)}

				{order.payment?.method === 'cod' && (
					<section className='rounded-xl border-2 border-amber-400 bg-amber-50 p-4 3xl:p-8 grid gap-2'>
						<h2 className='text-lg 3xl:text-2xl font-semibold'>Оплата {formatPrice(order.total)} при отриманні</h2>
						<p>Оплатіть замовлення у відділенні під час отримання посилки. Перевізник бере комісію за переказ коштів.</p>
					</section>
				)}

				{(!order.payment || order.payment.method === 'transfer') && (
					<section className='rounded-xl border-2 border-amber-400 bg-amber-50 p-4 3xl:p-8 grid gap-3'>
						<h2 className='text-lg 3xl:text-2xl font-semibold'>Оплатіть {formatPrice(order.total)} за реквізитами</h2>
						<Requisites purpose={`Оплата замовлення №${order.orderId}`} />
						<p className='text-sm 3xl:text-lg'>
							Після оплати надішліть, будь ласка, скриншот у{' '}
							<a href={viberLink(settings.viber || settings.phone)} className='text-amber-700 underline'>
								Viber
							</a>{' '}
							або{' '}
							<a href={telegramLink(settings.telegram)} target='_blank' rel='noopener noreferrer' className='text-amber-700 underline'>
								Telegram
							</a>{' '}
							на номер {settings.phone}. Відправляємо після повної оплати.
						</p>
					</section>
				)}

				<section className='grid gap-2'>
					<h2 className='text-lg 3xl:text-2xl font-semibold'>Склад замовлення</h2>
					<ul className='divide-y rounded-xl border'>
						{order.items.map(item => (
							<li key={item.id} className='flex justify-between gap-4 px-4 py-2'>
								<span>
									{item.name} <span className='text-slate-500'>(арт. {item.sku})</span>
									<span className='block text-sm text-slate-500'>
										{item.quantity} × {formatPrice(item.price)}
									</span>
								</span>
								<span className='font-medium text-nowrap'>{formatPrice(item.total)}</span>
							</li>
						))}
						<li className='flex justify-between px-4 py-2 font-semibold'>
							<span>Разом</span>
							<span>{formatPrice(order.total)}</span>
						</li>
					</ul>
					<p>
						<span className='text-slate-500'>Доставка Новою Поштою:</span> {order.delivery}
					</p>
				</section>

				<p>
					Менеджер зв&apos;яжеться з вами для підтвердження. Питання —{' '}
					<a href={`tel:${settings.phone}`} className='text-amber-700 underline'>
						{settings.phone}
					</a>
					.
				</p>

				<Link href='/categories' className='justify-self-start rounded-xl bg-cyellow px-4 py-2 3xl:px-6 3xl:py-3'>
					Продовжити покупки
				</Link>
			</div>
		</div>
	);
};

export default OrderSuccess;
