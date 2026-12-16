'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { getPaymentState } from '@/helpers/api';
import { SectionTitle } from '@/shared/SectionTitle';
import { Requisites } from '@/shared/Requisites';
import { PayOnlineButton } from '@/shared/checkout/PayOnlineButton';
import { formatPrice } from '@/config';
import type { PublicPaymentState } from '@/types/payments';

const POLL_INTERVAL = 4000;
const POLL_LIMIT = 45; // ~3 хвилини: далі покупець може оновити сторінку сам

// Сторінка повернення з платіжного сервісу: показує стан оплати, поки сервіс її підтверджує
const PaymentResult = () => {
	const params = useSearchParams();
	const orderId = Number(params?.get('order'));
	const token = params?.get('t') ?? '';
	const [state, setState] = useState<PublicPaymentState | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!orderId || !token) {
			setError('Невірне посилання на оплату');
			return;
		}
		let alive = true;
		let polls = 0;
		let timer: ReturnType<typeof setTimeout>;
		const load = async () => {
			try {
				const next = await getPaymentState(orderId, token);
				if (!alive) return;
				setState(next);
				if (next.status === 'pending' && next.online && ++polls < POLL_LIMIT) timer = setTimeout(load, POLL_INTERVAL);
			} catch (err) {
				if (alive) setError((err as Error).message);
			}
		};
		load();
		return () => {
			alive = false;
			clearTimeout(timer);
		};
	}, [orderId, token]);

	if (error) {
		return (
			<div className='py-10 3xl:text-xl'>
				<SectionTitle title='Оплата замовлення' />
				<p className='pb-6 text-red-700'>{error}</p>
				<Link href='/' className='rounded-xl bg-cyellow px-4 py-2'>
					На головну
				</Link>
			</div>
		);
	}
	if (!state) {
		return (
			<div className='py-10 3xl:text-xl'>
				<SectionTitle title='Оплата замовлення' />
				<p className='text-slate-500'>Перевіряємо оплату…</p>
			</div>
		);
	}

	return (
		<div className='pb-10 3xl:text-xl max-w-3xl 3xl:max-w-5xl grid gap-6'>
			<SectionTitle title={`Замовлення №${state.orderId}`} />

			{state.status === 'paid' && (
				<section className='rounded-xl border-2 border-green-400 bg-green-50 p-4 3xl:p-8 grid gap-2'>
					<h2 className='text-lg 3xl:text-2xl font-semibold text-green-800'>Оплату {formatPrice(state.total)} отримано. Дякуємо!</h2>
					<p>Менеджер зв&apos;яжеться з вами, щойно замовлення буде готове до відправлення.</p>
				</section>
			)}

			{state.status === 'pending' && (
				<section className='rounded-xl border-2 border-amber-400 bg-amber-50 p-4 3xl:p-8 grid gap-3'>
					<h2 className='text-lg 3xl:text-2xl font-semibold'>Очікуємо підтвердження оплати</h2>
					<p>
						{state.online
							? 'Платіжний сервіс ще обробляє оплату. Сторінка оновиться сама; якщо ви не завершили оплату — можна спробувати ще раз.'
							: `Оплатіть ${formatPrice(state.total)} за реквізитами нижче.`}
					</p>
					{state.online && <PayOnlineButton orderId={state.orderId} token={token} label='Оплатити ще раз' />}
				</section>
			)}

			{(state.status === 'failed' || state.status === 'unpaid') && (
				<section className='rounded-xl border-2 border-red-300 bg-red-50 p-4 3xl:p-8 grid gap-3'>
					<h2 className='text-lg 3xl:text-2xl font-semibold text-red-800'>{state.status === 'failed' ? 'Оплата не пройшла' : 'Замовлення ще не оплачене'}</h2>
					<p>Замовлення збережене. Спробуйте оплатити ще раз або скористайтеся реквізитами.</p>
					{state.online && <PayOnlineButton orderId={state.orderId} token={token} label='Спробувати ще раз' />}
				</section>
			)}

			{state.status === 'refunded' && (
				<section className='rounded-xl border-2 border-slate-300 bg-slate-50 p-4 3xl:p-8'>
					<h2 className='text-lg 3xl:text-2xl font-semibold'>Кошти за замовлення повернено</h2>
				</section>
			)}

			{state.status !== 'paid' && state.status !== 'refunded' && (
				<section className='rounded-xl border p-4 3xl:p-8 grid gap-3'>
					<h2 className='text-lg 3xl:text-2xl font-semibold'>Оплата за реквізитами</h2>
					<Requisites purpose={`Оплата замовлення №${state.orderId}`} />
				</section>
			)}

			<Link href='/categories' className='justify-self-start rounded-xl bg-cyellow px-4 py-2 3xl:px-6 3xl:py-3'>
				Продовжити покупки
			</Link>
		</div>
	);
};

const PaymentPage = () => (
	<Suspense fallback={null}>
		<PaymentResult />
	</Suspense>
);

export default PaymentPage;
