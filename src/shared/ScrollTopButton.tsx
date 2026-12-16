'use client';
import { useEffect, useState } from 'react';
import { cn } from '@/config';

// Кнопка «Нагору»: з’являється, коли сторінку прокрутили нижче першого екрана
export const ScrollTopButton = () => {
	const [visible, setVisible] = useState(false);

	useEffect(() => {
		const update = () => setVisible(window.scrollY > window.innerHeight);
		update();
		window.addEventListener('scroll', update, { passive: true });
		return () => window.removeEventListener('scroll', update);
	}, []);

	const toTop = () => {
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
	};

	return (
		<button
			type='button'
			onClick={toTop}
			aria-label='Нагору'
			tabIndex={visible ? 0 : -1}
			aria-hidden={!visible}
			className={cn(
				'fixed bottom-5 right-5 3xl:bottom-10 3xl:right-10 z-[90] flex h-11 w-11 3xl:h-16 3xl:w-16 items-center justify-center rounded-full bg-cyellow text-cblack shadow-lg transition-all hover:scale-110',
				visible ? 'opacity-100' : 'pointer-events-none translate-y-4 opacity-0'
			)}
		>
			<svg
				viewBox='0 0 24 24'
				aria-hidden
				className='h-5 w-5 3xl:h-8 3xl:w-8'
				fill='none'
				stroke='currentColor'
				strokeWidth={2.5}
				strokeLinecap='round'
				strokeLinejoin='round'
			>
				<path d='M18 15l-6-6-6 6' />
			</svg>
		</button>
	);
};
