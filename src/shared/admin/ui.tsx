'use client';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/config';

// Базові елементи інтерфейсу адмінки

export const inputClass =
	'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm 3xl:text-lg outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200 disabled:bg-slate-100';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

const buttonVariants: Record<ButtonVariant, string> = {
	primary: 'bg-amber-400 hover:bg-amber-500 text-slate-900 border-amber-400',
	secondary: 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300',
	danger: 'bg-white hover:bg-red-50 text-red-700 border-red-300',
	ghost: 'bg-transparent hover:bg-slate-100 text-slate-700 border-transparent',
};

export const buttonClass = (variant: ButtonVariant = 'secondary') =>
	cn(
		'inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm 3xl:text-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
		buttonVariants[variant]
	);

export const Button = ({
	variant = 'secondary',
	className,
	type = 'button',
	...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) => (
	<button type={type} className={cn(buttonClass(variant), className)} {...props} />
);

/**
 * Підказка «?» біля назви поля: з’являється при наведенні або фокусі, на телефоні — за дотиком.
 * Текст може містити списки й приклади.
 */
export const Hint = ({ children, wide = false, label = 'Підказка' }: { children: ReactNode; wide?: boolean; label?: string }) => {
	const [isPinned, setIsPinned] = useState(false);
	const [isHover, setIsHover] = useState(false);
	const [alignRight, setAlignRight] = useState(false);
	const ref = useRef<HTMLSpanElement>(null);
	const id = useId();

	useEffect(() => {
		if (!isPinned) return;
		const close = (event: MouseEvent | KeyboardEvent) => {
			if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) setIsPinned(false);
		};
		document.addEventListener('mousedown', close);
		document.addEventListener('keydown', close);
		return () => {
			document.removeEventListener('mousedown', close);
			document.removeEventListener('keydown', close);
		};
	}, [isPinned]);

	const isOpen = isPinned || isHover;
	const show = () => {
		// Біля правого краю екрана підказка відкривається вліво
		const rect = ref.current?.getBoundingClientRect();
		setAlignRight(Boolean(rect && rect.left > window.innerWidth - (wide ? 480 : 340)));
		setIsHover(true);
	};

	return (
		<span ref={ref} className='relative inline-flex align-middle' onMouseEnter={show} onMouseLeave={() => setIsHover(false)}>
			<button
				type='button'
				aria-label={label}
				aria-expanded={isOpen}
				aria-describedby={isOpen ? id : undefined}
				onClick={() => setIsPinned(value => !value)}
				onFocus={show}
				onBlur={() => setIsHover(false)}
				className={cn(
					'inline-flex h-4 w-4 3xl:h-5 3xl:w-5 items-center justify-center rounded-full border text-[10px] 3xl:text-xs font-bold leading-none transition-colors',
					isOpen
						? 'border-amber-500 bg-amber-400 text-slate-900'
						: 'border-slate-300 bg-white text-slate-500 hover:border-amber-500 hover:text-amber-700'
				)}
			>
				?
			</button>
			{isOpen && (
				<span
					id={id}
					role='tooltip'
					className={cn(
						'absolute top-6 z-50 block rounded-lg border border-slate-200 bg-white p-3 text-left text-xs 3xl:text-base font-normal leading-relaxed text-slate-700 shadow-xl',
						wide ? 'w-[28rem] max-w-[90vw]' : 'w-80 max-w-[85vw]',
						alignRight ? 'right-0' : 'left-0'
					)}
				>
					{children}
				</span>
			)}
		</span>
	);
};

/** Розгорнута довідка «Як це працює» всередині картки (як інформаційні панелі модулів OpenCart) */
export const HelpPanel = ({
	title = 'Як це працює',
	children,
	defaultOpen = false,
}: {
	title?: string;
	children: ReactNode;
	defaultOpen?: boolean;
}) => (
	<details open={defaultOpen} className='group mb-3 rounded-lg border border-sky-200 bg-sky-50/70 text-sm 3xl:text-lg text-sky-950'>
		<summary className='flex cursor-pointer list-none items-center gap-2 px-3 py-2 font-medium select-none [&::-webkit-details-marker]:hidden'>
			<span className='inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-200 text-xs font-bold'>i</span>
			{title}
			<span className='ml-auto text-xs text-sky-700 transition-transform group-open:rotate-180'>▼</span>
		</summary>
		<div className='grid gap-2 border-t border-sky-200 px-3 py-3 leading-relaxed [&_code]:rounded [&_code]:bg-white [&_code]:px-1 [&_code]:text-[0.9em] [&_li]:ml-4 [&_li]:list-disc [&_pre]:whitespace-pre-wrap [&_pre]:break-all [&_pre]:rounded [&_pre]:bg-white [&_pre]:p-2 [&_pre]:text-xs'>
			{children}
		</div>
	</details>
);

export const Field = ({
	label,
	hint,
	help,
	htmlFor,
	children,
	className,
}: {
	label: string;
	hint?: ReactNode;
	help?: ReactNode; // підказка «?» біля назви
	htmlFor?: string;
	children: ReactNode;
	className?: string;
}) => (
	<div className={cn('grid gap-1 content-start', className)}>
		<span className='flex items-center gap-1.5'>
			<label htmlFor={htmlFor} className='text-sm 3xl:text-lg font-medium text-slate-700'>
				{label}
			</label>
			{help && <Hint label={`Підказка: ${label}`}>{help}</Hint>}
		</span>
		{children}
		{hint && <p className='text-xs 3xl:text-base text-slate-500'>{hint}</p>}
	</div>
);

export const Card = ({ title, actions, children, className }: { title?: string; actions?: ReactNode; children: ReactNode; className?: string }) => (
	<section className={cn('rounded-xl border border-slate-200 bg-white p-4 3xl:p-6 shadow-sm', className)}>
		{(title || actions) && (
			<div className='flex flex-wrap items-center justify-between gap-2 pb-3'>
				{title && <h2 className='text-base 3xl:text-xl font-semibold text-slate-800'>{title}</h2>}
				{actions}
			</div>
		)}
		{children}
	</section>
);

export const Checkbox = ({
	checked,
	onChange,
	label,
	disabled,
	title,
}: {
	checked: boolean;
	onChange: (checked: boolean) => void;
	label?: ReactNode;
	disabled?: boolean;
	title?: string;
}) => (
	<label className={cn('inline-flex items-center gap-2 text-sm 3xl:text-lg', disabled ? 'opacity-50' : 'cursor-pointer')} title={title}>
		<input
			type='checkbox'
			checked={checked}
			disabled={disabled}
			onChange={event => onChange(event.target.checked)}
			className='h-4 w-4 3xl:h-5 3xl:w-5 accent-amber-500'
		/>
		{label}
	</label>
);

export const Alert = ({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children: ReactNode }) => (
	<div
		role={kind === 'error' ? 'alert' : 'status'}
		className={cn(
			'rounded-lg border px-4 py-3 text-sm 3xl:text-lg',
			kind === 'error' && 'border-red-200 bg-red-50 text-red-800',
			kind === 'success' && 'border-green-200 bg-green-50 text-green-800',
			kind === 'info' && 'border-sky-200 bg-sky-50 text-sky-900'
		)}
	>
		{children}
	</div>
);

export const StatusBadge = ({ on, labels = ['Увімкнено', 'Вимкнено'] }: { on: boolean; labels?: [string, string] }) => (
	<span
		className={cn(
			'inline-block rounded-full px-2 py-0.5 text-xs 3xl:text-base font-medium',
			on ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-600'
		)}
	>
		{on ? labels[0] : labels[1]}
	</span>
);

export const PageHeader = ({ title, actions, children }: { title: string; actions?: ReactNode; children?: ReactNode }) => (
	<div className='flex flex-wrap items-start justify-between gap-3 pb-4 3xl:pb-6'>
		<div>
			<h1 className='text-xl 3xl:text-3xl font-semibold text-slate-900'>{title}</h1>
			{children}
		</div>
		{actions && <div className='flex flex-wrap gap-2'>{actions}</div>}
	</div>
);

export const Spinner = ({ text = 'Завантаження…' }: { text?: string }) => <p className='py-10 text-center text-slate-500 3xl:text-xl'>{text}</p>;
