'use client';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import Link from 'next/link';
import { cn } from '@/config';
import type { BannerAspect, BannerMobileAspect, HomeBanner as Banner } from '@/types/home';

interface HomeBannerProps {
	banners: Banner[];
	autoplay: boolean;
	interval: number; // секунд
	aspect: BannerAspect;
	mobileAspect: BannerMobileAspect;
}

const ratio = (value: string) => value.replace(':', '/');
const SWIPE_THRESHOLD = 40;
const SLIDE_MS = 500; // тривалість гортання

const isExternal = (link: string) => /^https?:\/\//i.test(link);

const SlideLink = ({
	banner,
	className,
	children,
	tabIndex,
}: {
	banner: Banner;
	className?: string;
	children: React.ReactNode;
	tabIndex?: number;
}) => {
	const target = banner.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {};
	return isExternal(banner.link) ? (
		<a href={banner.link} className={className} tabIndex={tabIndex} {...target}>
			{children}
		</a>
	) : (
		<Link href={banner.link} className={className} tabIndex={tabIndex} {...target}>
			{children}
		</Link>
	);
};

const Slide = ({ banner, index, total, active }: { banner: Banner; index: number; total: number; active: boolean }) => {
	const hasText = Boolean(banner.title || banner.subtitle || banner.buttonText);
	const light = banner.textColor === 'light';
	const wholeLink = Boolean(banner.link) && !banner.buttonText;
	const tabIndex = active ? undefined : -1;

	const picture = (
		<picture>
			{banner.imageMobile && <source media='(max-width: 767px)' srcSet={banner.imageMobile} />}
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img
				src={banner.image}
				alt={banner.alt || banner.title}
				loading={index === 0 ? 'eager' : 'lazy'}
				fetchPriority={index === 0 ? 'high' : 'auto'}
				decoding='async'
				draggable={false}
				className='absolute inset-0 h-full w-full object-cover'
			/>
		</picture>
	);

	const content = (
		<>
			{picture}
			{hasText && banner.overlay > 0 && (
				<div
					aria-hidden
					className={cn(
						'absolute inset-0',
						banner.textPosition === 'center' && (light ? 'bg-black' : 'bg-white'),
						banner.textPosition === 'left' && (light ? 'bg-gradient-to-r from-black' : 'bg-gradient-to-r from-white'),
						banner.textPosition === 'right' && (light ? 'bg-gradient-to-l from-black' : 'bg-gradient-to-l from-white')
					)}
					style={{ opacity: banner.overlay / 100 }}
				/>
			)}
			{hasText && (
				<div
					className={cn(
						'absolute inset-0 flex flex-col justify-center gap-1.5 min-[400px]:gap-2 md:gap-4 3xl:gap-6 p-4 pb-7 min-[400px]:p-5 md:p-10 lg:p-16 3xl:p-24',
						banner.textPosition === 'left' && 'items-start text-left',
						banner.textPosition === 'center' && 'items-center text-center',
						banner.textPosition === 'right' && 'items-end text-right',
						light ? 'text-white' : 'text-slate-900'
					)}
				>
					{banner.title && (
						<p className='max-w-[85%] md:max-w-[60%] text-xl min-[400px]:text-2xl md:text-4xl lg:text-5xl 3xl:text-7xl font-semibold leading-tight [text-wrap:balance]'>
							{banner.title}
						</p>
					)}
					{banner.subtitle && <p className='max-w-[85%] md:max-w-[50%] text-xs min-[400px]:text-sm md:text-lg lg:text-xl 3xl:text-3xl'>{banner.subtitle}</p>}
					{banner.buttonText && banner.link && (
						<SlideLink
							banner={banner}
							tabIndex={tabIndex}
							className='mt-1 md:mt-2 inline-flex items-center rounded-lg bg-cyellow px-4 py-2 min-[400px]:px-5 min-[400px]:py-2.5 md:px-7 md:py-3 3xl:px-10 3xl:py-5 text-xs min-[400px]:text-sm md:text-base 3xl:text-2xl font-medium text-slate-900 shadow-md transition-transform hover:scale-105'
						>
							{banner.buttonText}
						</SlideLink>
					)}
				</div>
			)}
		</>
	);

	return (
		<div
			role='group'
			aria-roledescription='слайд'
			aria-label={`${index + 1} з ${total}`}
			aria-hidden={!active}
			className='relative h-full w-full shrink-0 overflow-hidden'
		>
			{wholeLink ? (
				<SlideLink banner={banner} tabIndex={tabIndex} className='absolute inset-0 block'>
					{content}
				</SlideLink>
			) : (
				content
			)}
		</div>
	);
};

const Arrow = ({ direction, onClick }: { direction: 'prev' | 'next'; onClick: () => void }) => (
	<button
		type='button'
		onClick={onClick}
		aria-label={direction === 'prev' ? 'Попередній слайд' : 'Наступний слайд'}
		className={cn(
			'absolute top-1/2 -translate-y-1/2 hidden md:flex h-10 w-10 3xl:h-16 3xl:w-16 items-center justify-center rounded-full bg-white/70 text-slate-900 shadow-md backdrop-blur transition hover:bg-white',
			'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
			direction === 'prev' ? 'left-3 3xl:left-6' : 'right-3 3xl:right-6'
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

// Банер-карусель над розділами на головній: фото для комп’ютера й телефона, текст, кнопка або клікабельний слайд
export const HomeBanner = ({ banners, autoplay, interval, aspect, mobileAspect }: HomeBannerProps) => {
	// Нескінченна прокрутка: на краях стрічки — копії останнього (позиція 0) і першого (total + 1) слайдів.
	// Доїхавши до копії, після анімації непомітно перескакуємо на справжній слайд — і рух іде далі по колу
	const [position, setPosition] = useState(1);
	const [animate, setAnimate] = useState(true);
	const [paused, setPaused] = useState(false);
	const [reducedMotion, setReducedMotion] = useState(false);
	const [dragOffset, setDragOffset] = useState(0);
	const drag = useRef<{ startX: number; startY: number; id: number; moved: boolean } | null>(null);
	const suppressClick = useRef(false);
	const total = banners.length;
	const loop = total > 1;
	const current = loop ? (((position - 1) % total) + total) % total : 0;

	useEffect(() => {
		const query = window.matchMedia('(prefers-reduced-motion: reduce)');
		const update = () => setReducedMotion(query.matches);
		update();
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	}, []);

	const step = useCallback(
		(delta: number) => {
			if (!loop) return;
			if (reducedMotion) {
				setPosition(value => ((((value - 1 + delta) % total) + total) % total) + 1);
				return;
			}
			setAnimate(true);
			// Поки стоїмо на копії (чекаємо кінця анімації), нові кроки ігноруємо
			setPosition(value => (value < 1 || value > total ? value : value + delta));
		},
		[loop, reducedMotion, total]
	);

	const goTo = (index: number) => {
		setAnimate(!reducedMotion);
		setPosition(index + 1);
	};

	// Доїхали до копії — після анімації стрибок без анімації на справжній слайд (за таймером: подія
	// transitionend не завжди приходить, наприклад на прихованій вкладці)
	useEffect(() => {
		if (!loop || (position >= 1 && position <= total)) return;
		const timer = window.setTimeout(() => {
			setAnimate(false);
			setPosition(position > total ? 1 : total);
		}, SLIDE_MS + 20);
		return () => window.clearTimeout(timer);
	}, [loop, position, total]);

	// Анімацію вмикаємо знову лише після того, як стрибок намальовано
	useEffect(() => {
		if (animate) return;
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => setAnimate(true));
		});
		return () => cancelAnimationFrame(frame);
	}, [animate]);

	// Автопрокрутка: пауза під курсором, під час перетягування, на прихованій вкладці і для «зменшити рух»
	useEffect(() => {
		if (!autoplay || paused || reducedMotion || total < 2 || dragOffset !== 0) return;
		const timer = window.setTimeout(() => {
			if (document.visibilityState === 'visible') step(1);
		}, interval * 1000);
		return () => window.clearTimeout(timer);
	}, [autoplay, paused, reducedMotion, total, dragOffset, interval, position, step]);

	if (!total) return null;

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === 'ArrowLeft') step(-1);
		else if (event.key === 'ArrowRight') step(1);
	};

	const onPointerDown = (event: PointerEvent) => {
		if (total < 2 || (event.pointerType === 'mouse' && event.button !== 0)) return;
		drag.current = { startX: event.clientX, startY: event.clientY, id: event.pointerId, moved: false };
	};
	const onPointerMove = (event: PointerEvent) => {
		const state = drag.current;
		if (!state || state.id !== event.pointerId) return;
		const dx = event.clientX - state.startX;
		if (!state.moved) {
			// Вертикальний рух — прокрутка сторінки, не гортання
			if (Math.abs(event.clientY - state.startY) > Math.abs(dx)) {
				drag.current = null;
				return;
			}
			if (Math.abs(dx) < 6) return;
			state.moved = true;
			event.currentTarget.setPointerCapture(event.pointerId);
		}
		setDragOffset(dx);
	};
	const onPointerEnd = () => {
		const state = drag.current;
		drag.current = null;
		if (!state?.moved) return;
		suppressClick.current = true;
		window.setTimeout(() => (suppressClick.current = false), 0);
		if (dragOffset <= -SWIPE_THRESHOLD) step(1);
		else if (dragOffset >= SWIPE_THRESHOLD) step(-1);
		setDragOffset(0);
	};
	// Після перетягування не переходити за посиланням слайда
	const onClickCapture = (event: React.MouseEvent) => {
		if (suppressClick.current) {
			event.preventDefault();
			event.stopPropagation();
		}
	};

	const style = { '--ar-mobile': ratio(mobileAspect), '--ar-desktop': ratio(aspect) } as CSSProperties;

	return (
		<section
			aria-roledescription='карусель'
			aria-label='Банер'
			tabIndex={total > 1 ? 0 : undefined}
			onKeyDown={total > 1 ? onKeyDown : undefined}
			onMouseEnter={() => setPaused(true)}
			onMouseLeave={() => setPaused(false)}
			onFocus={() => setPaused(true)}
			onBlur={() => setPaused(false)}
			style={style}
			className='group relative mt-4 md:mt-6 3xl:mt-10 overflow-hidden rounded-xl 3xl:rounded-2xl bg-slate-200 shadow-md outline-none focus-visible:ring-2 focus-visible:ring-cyellow aspect-[var(--ar-mobile)] md:aspect-[var(--ar-desktop)]'
		>
			<div
				className='flex h-full touch-pan-y select-none'
				style={{
					transform: `translateX(calc(${-(loop ? position : 0) * 100}% + ${dragOffset}px))`,
					// Без анімації — під час перетягування, для «зменшити рух» і при стрибку з копії на справжній слайд
					transition: animate && dragOffset === 0 && !reducedMotion ? `transform ${SLIDE_MS}ms ease-out` : 'none',
				}}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={onPointerEnd}
				onPointerCancel={onPointerEnd}
				onClickCapture={onClickCapture}
				onDragStart={event => event.preventDefault()}
				aria-live={autoplay && !paused ? 'off' : 'polite'}
			>
				{loop && <Slide key='clone-last' banner={banners[total - 1]} index={total - 1} total={total} active={false} />}
				{banners.map((banner, index) => (
					<Slide key={banner.id} banner={banner} index={index} total={total} active={loop ? index + 1 === position : true} />
				))}
				{loop && <Slide key='clone-first' banner={banners[0]} index={0} total={total} active={false} />}
			</div>

			{total > 1 && (
				<>
					<Arrow direction='prev' onClick={() => step(-1)} />
					<Arrow direction='next' onClick={() => step(1)} />
					<div className='absolute inset-x-0 bottom-3 3xl:bottom-6 flex justify-center gap-2 3xl:gap-3'>
						{banners.map((banner, index) => (
							<button
								key={banner.id}
								type='button'
								onClick={() => goTo(index)}
								aria-label={`Слайд ${index + 1}`}
								aria-current={index === current}
								className={cn(
									'h-2.5 3xl:h-4 rounded-full shadow transition-all',
									index === current ? 'w-7 3xl:w-12 bg-cyellow' : 'w-2.5 3xl:w-4 bg-white/80 hover:bg-white'
								)}
							/>
						))}
					</div>
				</>
			)}
		</section>
	);
};
