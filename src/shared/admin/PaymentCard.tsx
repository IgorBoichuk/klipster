'use client';
import { useState } from 'react';
import Link from 'next/link';
import { adminFetch } from './api';
import { Alert, Button, Card, inputClass } from './ui';
import { PaymentStatusBadge } from './PaymentBadge';
import { cn, formatDateTime, formatPrice } from '@/config';
import { isOnline, PAYMENT_METHOD_NAMES, PAYMENT_METHODS, PAYMENT_STATUS_NAMES, PAYMENT_STATUS_TONE, PAYMENT_STATUSES } from '@/shared/paymentLabels';
import type { OrderDetails } from '@/types/orders';

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
	<div className='grid grid-cols-[140px_1fr] 3xl:grid-cols-[200px_1fr] items-center gap-2 py-1'>
		<span className='text-slate-500'>{label}</span>
		<span>{children}</span>
	</div>
);

const RECEIPT_STATUS: Record<string, string> = {
	CREATING: 'створюється',
	CREATED: 'фіскалізується',
	DONE: 'фіскалізовано',
	ERROR: 'помилка',
};

// Оплата замовлення: спосіб і статус (змінюються вручну), дані платежу, перевірка в сервісі, фіскальний чек
export const PaymentCard = ({ order, onChanged }: { order: OrderDetails; onChanged: (order: OrderDetails) => void }) => {
	const { payment } = order;
	const [busy, setBusy] = useState<string | null>(null);
	const [message, setMessage] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);

	const run = async (name: string, action: () => Promise<void>) => {
		setBusy(name);
		setMessage(null);
		try {
			await action();
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setBusy(null);
		}
	};

	const update = (body: { method?: string; status?: string }) =>
		run('update', async () => onChanged(await adminFetch<OrderDetails>('PUT', `/orders/${order.id}/payment`, body)));

	const check = () =>
		run('check', async () => {
			const result = await adminFetch<{ message: string; order: OrderDetails }>('POST', `/orders/${order.id}/payment`);
			onChanged(result.order);
			setMessage({ kind: 'info', text: result.message });
		});

	const issue = () => {
		if (!window.confirm(`Видати фіскальний чек на ${formatPrice(payment.amount)} через Checkbox?`)) return;
		void run('receipt', async () => {
			onChanged(await adminFetch<OrderDetails>('POST', `/orders/${order.id}/receipt`));
			setMessage({ kind: 'success', text: 'Чек видано' });
		});
	};

	const refreshReceipt = () => run('receipt', async () => onChanged(await adminFetch<OrderDetails>('PUT', `/orders/${order.id}/receipt`)));

	const { details, receipt } = payment;
	const online = isOnline(payment.method);
	const receiptBlocked =
		payment.status !== 'paid'
			? 'Чек видається після оплати'
			: payment.method === 'cod'
				? 'За оплату при отриманні чек видає перевізник'
				: payment.method === 'other'
					? 'Оберіть спосіб оплати'
					: null;

	return (
		<Card title='Оплата' actions={<PaymentStatusBadge status={payment.status} className='text-sm 3xl:text-lg' />}>
			<div className='grid gap-3 text-sm 3xl:text-lg'>
				{message && <Alert kind={message.kind}>{message.text}</Alert>}
				<div className='grid gap-x-6 lg:grid-cols-2'>
					<div>
						<Row label='Спосіб'>
							<select
								value={payment.method}
								onChange={event => update({ method: event.target.value })}
								disabled={busy !== null}
								className={cn(inputClass, 'py-1.5')}
								aria-label='Спосіб оплати'
							>
								{payment.method === 'other' && (
									<option value='other' disabled>
										{payment.methodName}
									</option>
								)}
								{PAYMENT_METHODS.map(method => (
									<option key={method} value={method}>
										{PAYMENT_METHOD_NAMES[method]}
									</option>
								))}
							</select>
						</Row>
						<Row label='Статус оплати'>
							<select
								value={payment.status}
								onChange={event => update({ status: event.target.value })}
								disabled={busy !== null}
								className={cn(inputClass, 'py-1.5 font-medium', PAYMENT_STATUS_TONE[payment.status])}
								aria-label='Статус оплати'
							>
								{PAYMENT_STATUSES.map(status => (
									<option key={status} value={status}>
										{PAYMENT_STATUS_NAMES[status]}
									</option>
								))}
							</select>
						</Row>
						<Row label='Сума'>{formatPrice(payment.amount)}</Row>
						{payment.paidAt && <Row label='Оплачено'>{formatDateTime(payment.paidAt)}</Row>}
					</div>
					<div>
						{(details.wallet || details.cardMask) && (
							<Row label='Картка'>{[details.wallet, details.paymentSystem, details.cardMask].filter(Boolean).join(' · ')}</Row>
						)}
						{details.rrn && <Row label='RRN'>{details.rrn}</Row>}
						{details.authCode && <Row label='Код авторизації'>{details.authCode}</Row>}
						{details.transactionId && <Row label='ID платежу'>{details.transactionId}</Row>}
						{payment.providerStatus && <Row label='Стан у сервісі'>{payment.providerStatus}</Row>}
					</div>
				</div>
				<p className='text-xs 3xl:text-base text-slate-500'>
					Статус оплати не змінює статус замовлення. Зміни способу й статусу записуються в історію.
				</p>
				{online && (
					<div>
						<Button onClick={check} disabled={busy !== null}>
							{busy === 'check' ? 'Перевірка…' : `Перевірити оплату в ${payment.methodName}`}
						</Button>
					</div>
				)}

				<div className='border-t border-slate-100 pt-3'>
					<h3 className='pb-2 font-semibold text-slate-800'>Фіскальний чек</h3>
					{!payment.receiptsEnabled ? (
						<p className='text-slate-500'>
							Checkbox не налаштовано —{' '}
							<Link href='/admin/settings/checkbox' className='text-amber-700 underline'>
								Налаштування → Чеки (Checkbox)
							</Link>
						</p>
					) : receipt && receipt.status !== 'ERROR' ? (
						<div className='grid gap-2'>
							<Row label='Стан'>
								<span className={cn('font-medium', receipt.status === 'DONE' ? 'text-green-700' : 'text-amber-700')}>
									{RECEIPT_STATUS[receipt.status] ?? receipt.status}
								</span>
								<span className='text-slate-500'>
									{' '}
									· {formatDateTime(receipt.createdAt)} ({receipt.createdBy})
								</span>
							</Row>
							{receipt.fiscalCode && <Row label='Фіскальний номер'>{receipt.fiscalCode}</Row>}
							<div className='flex flex-wrap gap-2'>
								{receipt.status === 'DONE' ? (
									<>
										<a
											href={`/api/admin/orders/${order.id}/receipt`}
											target='_blank'
											rel='noopener noreferrer'
											className='rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50'
										>
											Переглянути чек (PDF)
										</a>
										{receipt.taxUrl && (
											<a
												href={receipt.taxUrl}
												target='_blank'
												rel='noopener noreferrer'
												className='rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50'
											>
												Чек на сайті ДПС
											</a>
										)}
									</>
								) : (
									<Button onClick={refreshReceipt} disabled={busy !== null}>
										{busy === 'receipt' ? 'Оновлення…' : 'Оновити стан чека'}
									</Button>
								)}
							</div>
						</div>
					) : (
						<div className='grid gap-2 justify-items-start'>
							{receipt?.status === 'ERROR' && <Alert>Попередня спроба не вдалася: {receipt.error}</Alert>}
							<Button variant='primary' onClick={issue} disabled={busy !== null || receiptBlocked !== null}>
								{busy === 'receipt' ? 'Видаємо чек…' : receipt ? 'Видати чек ще раз' : 'Видати чек'}
							</Button>
							{receiptBlocked && <p className='text-xs 3xl:text-base text-slate-500'>{receiptBlocked}</p>}
							{payment.autoReceipt && payment.status !== 'paid' && (
								<p className='text-xs 3xl:text-base text-slate-500'>Чек буде видано автоматично після онлайн-оплати.</p>
							)}
						</div>
					)}
				</div>
			</div>
		</Card>
	);
};
