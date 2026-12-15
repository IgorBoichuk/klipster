'use client';
import { useEffect, useRef, useState } from 'react';
import { adminFetch } from './api';
import { Button, inputClass } from './ui';
import { cn } from '@/config';
import type { OrderDetails, OrderStatusOption } from '@/types/orders';

interface OrderStatusSelectProps {
	orderId: number;
	statusId: number;
	statusName: string;
	options: OrderStatusOption[];
	onChanged: (order: OrderDetails) => void;
	onError: (message: string) => void;
	className?: string;
}

// Кольори статусів: видно стан замовлення одразу в списку
const TONE: Record<OrderStatusOption['key'], string> = {
	new: 'border-sky-300 bg-sky-50',
	awaitingPayment: 'border-amber-300 bg-amber-50',
	accepted: 'border-indigo-300 bg-indigo-50',
	awaitingPickup: 'border-violet-300 bg-violet-50',
	shipped: 'border-blue-300 bg-blue-50',
	completed: 'border-green-300 bg-green-50',
	cancelled: 'border-red-300 bg-red-50',
};

/** Вибір статусу замовлення; «Скасовано» — з необов'язковим коментарем-причиною */
/** Подія для меню адмінки: оновити лічильник нових замовлень */
export const ORDERS_CHANGED_EVENT = 'klip:orders-changed';

export const OrderStatusSelect = ({ orderId, statusId, statusName, options, onChanged, onError, className }: OrderStatusSelectProps) => {
	const [isBusy, setIsBusy] = useState(false);
	const [cancelTo, setCancelTo] = useState<OrderStatusOption | null>(null);
	const [comment, setComment] = useState('');
	const textarea = useRef<HTMLTextAreaElement>(null);
	const current = options.find(option => option.id === statusId);

	useEffect(() => {
		if (cancelTo) textarea.current?.focus();
	}, [cancelTo]);

	const apply = async (target: OrderStatusOption, text = '') => {
		setIsBusy(true);
		try {
			onChanged(await adminFetch<OrderDetails>('PUT', `/orders/${orderId}/status`, { statusId: target.id, comment: text }));
			window.dispatchEvent(new Event(ORDERS_CHANGED_EVENT));
			setCancelTo(null);
			setComment('');
		} catch (err) {
			onError((err as Error).message);
		} finally {
			setIsBusy(false);
		}
	};

	const choose = (id: number) => {
		const target = options.find(option => option.id === id);
		if (!target || target.id === statusId) return;
		if (target.key === 'cancelled') setCancelTo(target);
		else apply(target);
	};

	return (
		<>
			<select
				value={statusId}
				onChange={event => choose(Number(event.target.value))}
				disabled={isBusy}
				aria-label={`Статус замовлення ${orderId}`}
				className={cn(inputClass, 'py-1.5', current && TONE[current.key], className)}
			>
				{!current && (
					<option value={statusId} disabled>
						{statusName}
					</option>
				)}
				{options.map(option => (
					<option key={option.id} value={option.id}>
						{option.name}
						{option.auto ? ' (авто)' : ''}
					</option>
				))}
			</select>

			{cancelTo && (
				<div className='fixed inset-0 z-50 grid place-items-center bg-black/40 p-4' role='dialog' aria-modal='true' aria-labelledby={`cancel-title-${orderId}`}>
					<div className='w-full max-w-md rounded-xl bg-white p-5 shadow-xl grid gap-3'>
						<h2 id={`cancel-title-${orderId}`} className='text-lg 3xl:text-2xl font-semibold'>
							Скасувати замовлення №{orderId}?
						</h2>
						<label htmlFor={`cancel-comment-${orderId}`} className='text-sm 3xl:text-lg font-medium text-slate-700'>
							Причина скасування <span className='font-normal text-slate-500'>(необов’язково)</span>
						</label>
						<textarea
							ref={textarea}
							id={`cancel-comment-${orderId}`}
							rows={3}
							maxLength={2000}
							value={comment}
							onChange={event => setComment(event.target.value)}
							className={inputClass}
							placeholder='Напр.: покупець передумав'
						/>
						<p className='text-xs 3xl:text-base text-slate-500'>Товари повернуться на склад.</p>
						<div className='flex justify-end gap-2'>
							<Button
								onClick={() => {
									setCancelTo(null);
									setComment('');
								}}
								disabled={isBusy}
							>
								Назад
							</Button>
							<Button variant='danger' onClick={() => apply(cancelTo, comment.trim())} disabled={isBusy}>
								{isBusy ? 'Збереження…' : 'Скасувати замовлення'}
							</Button>
						</div>
					</div>
				</div>
			)}
		</>
	);
};
