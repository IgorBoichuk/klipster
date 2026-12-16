'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { HeaderSettings } from '@/types/layout';

const STORAGE_KEY = 'top-bar-closed';

// Смуга-оголошення над шапкою. Закрита відвідувачем — не показується, поки в адмінці не змінять текст
export const TopBar = ({ text, link, background, color, dismissible }: HeaderSettings['topBar']) => {
	const [closed, setClosed] = useState(false);

	useEffect(() => {
		if (dismissible && localStorage.getItem(STORAGE_KEY) === text) setClosed(true);
	}, [dismissible, text]);

	if (closed) return null;

	const close = () => {
		localStorage.setItem(STORAGE_KEY, text);
		setClosed(true);
	};
	const external = /^https?:\/\//i.test(link);

	return (
		<div style={{ backgroundColor: background, color }} className='relative px-10 py-2 3xl:py-3 text-center text-sm lg:text-base 3xl:text-xl'>
			{link ? (
				external ? (
					<a href={link} target='_blank' rel='noopener noreferrer' className='underline-offset-2 hover:underline'>
						{text}
					</a>
				) : (
					<Link href={link} className='underline-offset-2 hover:underline'>
						{text}
					</Link>
				)
			) : (
				text
			)}
			{dismissible && (
				<button
					type='button'
					onClick={close}
					aria-label='Закрити оголошення'
					className='absolute right-2 3xl:right-4 top-1/2 -translate-y-1/2 h-7 w-7 3xl:h-10 3xl:w-10 rounded-full text-lg 3xl:text-2xl leading-none opacity-70 hover:opacity-100'
				>
					×
				</button>
			)}
		</div>
	);
};
