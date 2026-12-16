'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProductTile } from './ProductCard';
import { cn } from '@/config';
import type { ProductSummary } from '@/types';

const Arrow = ({ direction, disabled, onClick }: { direction: 'prev' | 'next'; disabled: boolean; onClick: () => void }) => (
	<button
		type='button'
		onClick={onClick}
		disabled={disabled}
		aria-label={direction === 'prev' ? 'Попередні товари' : 'Наступні товари'}
		className={cn(
			'absolute top-[calc(50%-1.5rem)] z-10 flex h-9 w-9 md:h-11 md:w-11 3xl:h-16 3xl:w-16 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-md backdrop-blur transition hover:bg-cyellow',
			'disabled:pointer-events-none disabled:opacity-0',
			direction === 'prev' ? '-left-2 md:-left-4 3xl:-left-8' : '-right-2 md:-right-4 3xl:-right-8'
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
			<path d={direction === 'prev' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'} />
		</svg>
	</button>
);

/**
 * Горизонтальна карусель товарів з ручною прокруткою: стрілки (гортають на ширину видимої частини),
 * свайп на телефоні, тачпад/колесо з Shift. Без автопрокрутки.
 */
export const ProductCarousel = ({ products, label }: { products: ProductSummary[]; label: string }) => {
	const track = useRef<HTMLUListElement>(null);
	const [edges, setEdges] = useState({ start: true, end: true });

	const update = useCallback(() => {
		const element = track.current;
		if (!element) return;
		const max = element.scrollWidth - element.clientWidth;
		setEdges({ start: element.scrollLeft <= 2, end: element.scrollLeft >= max - 2 });
	}, []);

	useEffect(() => {
		const element = track.current;
		if (!element) return;
		update();
		element.addEventListener('scroll', update, { passive: true });
		const observer = new ResizeObserver(update);
		observer.observe(element);
		return () => {
			element.removeEventListener('scroll', update);
			observer.disconnect();
		};
	}, [update, products.length]);

	// Список змінився (новий товар став першим) — повертаємо карусель на початок, щоб його було видно.
	// Інакше браузер тримає прокрутку на попередньому товарі (scroll snap), і новий ховається зліва.
	const firstId = products[0]?.id;
	useEffect(() => {
		const element = track.current;
		if (!element) return;
		element.scrollTo({ left: 0, behavior: 'instant' as ScrollBehavior });
		update();
	}, [firstId, update]);

	const scroll = (direction: 1 | -1) => {
		const element = track.current;
		if (!element) return;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		element.scrollBy({ left: direction * element.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
	};

	return (
		<div className='relative' role='region' aria-roledescription='карусель' aria-label={label}>
			<Arrow direction='prev' disabled={edges.start} onClick={() => scroll(-1)} />
			<ul
				ref={track}
				tabIndex={0}
				aria-label={label}
				className='flex gap-4 3xl:gap-8 overflow-x-auto overscroll-x-contain snap-x snap-mandatory scroll-smooth py-2 -my-2 outline-none focus-visible:ring-2 focus-visible:ring-cyellow rounded-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
			>
				{products.map(product => (
					<li
						key={product.id}
						className='shrink-0 snap-start w-[calc((100%_-_2rem)/3)] md:w-[calc((100%_-_4rem)/5)] lg:w-[calc((100%_-_5rem)/6)] 3xl:w-[calc((100%_-_14rem)/8)]'
					>
						<ProductTile product={product} />
					</li>
				))}
			</ul>
			<Arrow direction='next' disabled={edges.end} onClick={() => scroll(1)} />
		</div>
	);
};
