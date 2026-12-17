'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/config';

const TOAST_MS = 3000;

const copy = async (text: string) => {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		// Без HTTPS або без дозволу — старий спосіб через тимчасове поле
		const area = document.createElement('textarea');
		area.value = text;
		area.setAttribute('readonly', '');
		area.style.position = 'fixed';
		area.style.opacity = '0';
		document.body.append(area);
		area.select();
		const ok = document.execCommand('copy');
		area.remove();
		return ok;
	}
};

/** Текст, що копіюється кліком; після копіювання на 3 секунди з’являється віконце «Скопійовано» */
export const CopyText = ({ value, className, title = 'Натисніть, щоб скопіювати' }: { value: string; className?: string; title?: string }) => {
	const [toast, setToast] = useState<'ok' | 'fail' | null>(null);
	const timer = useRef<number | undefined>(undefined);

	useEffect(() => () => window.clearTimeout(timer.current), []);

	const onClick = async (event: React.MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
		const ok = await copy(value);
		setToast(ok ? 'ok' : 'fail');
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => setToast(null), TOAST_MS);
	};

	return (
		<>
			<button
				type='button'
				onClick={onClick}
				title={title}
				aria-label={`${value} — скопіювати`}
				className={cn(
					'inline-flex items-center gap-1.5 rounded px-1 -mx-1 font-mono hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400',
					className
				)}
			>
				{value}
				<svg
					viewBox='0 0 24 24'
					aria-hidden
					className='h-3.5 w-3.5 3xl:h-5 3xl:w-5 shrink-0 text-slate-400'
					fill='none'
					stroke='currentColor'
					strokeWidth={2}
				>
					<rect x='9' y='9' width='12' height='12' rx='2' />
					<path d='M5 15V5a2 2 0 0 1 2-2h10' />
				</svg>
			</button>
			{toast &&
				createPortal(
					<div
						role='status'
						className={cn(
							'fixed bottom-6 left-1/2 z-[300] -translate-x-1/2 rounded-lg px-4 py-2 3xl:px-6 3xl:py-3 text-sm 3xl:text-lg font-medium text-white shadow-lg',
							toast === 'ok' ? 'bg-slate-900' : 'bg-red-700'
						)}
					>
						{toast === 'ok' ? 'Скопійовано' : 'Не вдалося скопіювати'}
					</div>,
					document.body
				)}
		</>
	);
};
