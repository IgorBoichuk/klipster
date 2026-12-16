'use client';
import { useState } from 'react';
import { startPayment } from '@/helpers/api';
import { cn } from '@/config';

// Перехід на сторінку платіжного сервісу (повторна спроба оплати замовлення)
export const PayOnlineButton = ({ orderId, token, label = 'Оплатити онлайн', className }: { orderId: number; token: string; label?: string; className?: string }) => {
	const [isBusy, setIsBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const pay = async () => {
		setIsBusy(true);
		setError(null);
		try {
			window.location.assign(await startPayment(orderId, token));
		} catch (err) {
			setError((err as Error).message);
			setIsBusy(false);
		}
	};

	return (
		<div className='grid gap-2 justify-items-start'>
			<button
				type='button'
				onClick={pay}
				disabled={isBusy}
				className={cn('rounded-xl bg-cyellow px-5 py-2.5 3xl:px-8 3xl:py-4 font-medium hover:bg-amber-500 disabled:bg-cgray disabled:cursor-wait', className)}
			>
				{isBusy ? 'Переходимо до оплати…' : label}
			</button>
			{error && (
				<p role='alert' className='text-red-700'>
					{error}
				</p>
			)}
		</div>
	);
};
