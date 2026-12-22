'use client';
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { inputClass } from './ui';
import { cn } from '@/config';

export interface SearchOption {
	value: string;
	label: string;
	group?: string;
	suffix?: string; // дописується до назви, напр. « *» для обов'язкового поля
}

interface SearchSelectProps {
	value: string;
	options: SearchOption[];
	onChange: (value: string) => void;
	/** Пункт без значення («— не імпортувати —»); не задано — його немає */
	emptyLabel?: string;
	/** Текст на кнопці, коли значення не обрано (типово — emptyLabel) */
	placeholder?: string;
	/** Додаткові пункти внизу списку, видимі за будь-якого пошуку (напр. «+ Створити характеристику») */
	extra?: (query: string) => SearchOption[];
	/** Назва для обраного значення, якого немає серед options */
	unknownLabel?: (value: string) => string;
	className?: string;
	ariaLabel: string;
}

const POPUP_MAX_HEIGHT = 320;

const normalize = (text: string) => text.toLocaleLowerCase('uk').replace(/ё/g, 'е');

/** Підсвічує збіг з пошуком у назві */
const highlight = (label: string, query: string): ReactNode => {
	if (!query) return label;
	const index = normalize(label).indexOf(normalize(query));
	if (index === -1) return label;
	return (
		<>
			{label.slice(0, index)}
			<mark className='rounded-sm bg-amber-200 text-inherit'>{label.slice(index, index + query.length)}</mark>
			{label.slice(index + query.length)}
		</>
	);
};

/**
 * Випадний список з живим пошуком: показує лише пункти, що містять введений текст («наяв» → «Наявність»,
 * «Наявність 4G модуля»…). Список малюється лише відкритим — сотні таких полів на сторінці не гальмують.
 */
export const SearchSelect = ({ value, options, onChange, emptyLabel, placeholder, extra, unknownLabel, className, ariaLabel }: SearchSelectProps) => {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const [active, setActive] = useState(0);
	const [position, setPosition] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLUListElement>(null);
	const listId = useId();

	const selected = options.find(option => option.value === value) ?? extra?.('').find(option => option.value === value);
	const buttonLabel = value
		? selected
			? `${selected.label}${selected.suffix ?? ''}`
			: (unknownLabel?.(value) ?? value)
		: (placeholder ?? emptyLabel ?? '');

	// Видимі пункти: «порожній», збіги з пошуком у порядку груп, потім додаткові
	const items = useMemo(() => {
		if (!open) return [];
		const term = normalize(query.trim());
		const result: SearchOption[] = [];
		if (emptyLabel !== undefined && !term) result.push({ value: '', label: emptyLabel });
		for (const option of options) if (!term || normalize(option.label).includes(term)) result.push(option);
		for (const option of extra?.(query.trim()) ?? []) if (!result.some(item => item.value === option.value)) result.push(option);
		return result;
	}, [open, query, options, extra, emptyLabel]);

	const close = (focusButton = true) => {
		setOpen(false);
		setQuery('');
		if (focusButton) button.current?.focus();
	};

	const choose = (option: SearchOption) => {
		onChange(option.value);
		close();
	};

	const openWith = (text = '') => {
		setQuery(text);
		setOpen(true);
	};

	// Список — у document.body з position: fixed: таблиця співставлення прокручується по горизонталі й обрізала б його
	useLayoutEffect(() => {
		if (!open) return;
		const place = () => {
			const rect = button.current?.getBoundingClientRect();
			if (!rect) return;
			const below = window.innerHeight - rect.bottom;
			const up = below < POPUP_MAX_HEIGHT + 60 && rect.top > below;
			setPosition({ top: up ? rect.top : rect.bottom, left: rect.left, width: Math.max(rect.width, 288), up });
		};
		place();
		window.addEventListener('resize', place);
		window.addEventListener('scroll', place, true);
		return () => {
			window.removeEventListener('resize', place);
			window.removeEventListener('scroll', place, true);
		};
	}, [open]);

	// Клік поза списком закриває його
	useEffect(() => {
		if (!open) return;
		const onDown = (event: MouseEvent) => {
			const target = event.target as Node;
			if (!popup.current?.contains(target) && !button.current?.contains(target)) close(false);
		};
		document.addEventListener('mousedown', onDown);
		return () => document.removeEventListener('mousedown', onDown);
	});

	// Підсвічений пункт: на початку — обране значення, після введення — перший збіг
	useEffect(() => {
		if (!open) return;
		const index = query ? 0 : items.findIndex(item => item.value === value);
		setActive(Math.max(0, index));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, query]);

	useEffect(() => {
		list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
	}, [active, open]);

	const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			setActive(index => Math.min(items.length - 1, index + 1));
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			setActive(index => Math.max(0, index - 1));
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (items[active]) choose(items[active]);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			close();
		} else if (event.key === 'Tab') {
			close(false);
		}
	};

	const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>) => {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			openWith();
		} else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== ' ') {
			// Почали друкувати на закритому списку — відкриваємо з цим текстом у пошуку
			event.preventDefault();
			openWith(event.key);
		}
	};

	let lastGroup: string | undefined;

	return (
		<>
			<button
				ref={button}
				type='button'
				onClick={() => (open ? close() : openWith())}
				onKeyDown={onButtonKey}
				aria-haspopup='listbox'
				aria-expanded={open}
				aria-label={`${ariaLabel}: ${buttonLabel}`}
				className={cn(inputClass, 'flex items-center justify-between gap-2 text-left', className)}
			>
				<span className={cn('truncate', !value && 'text-slate-500')}>{buttonLabel}</span>
				<svg viewBox='0 0 20 20' aria-hidden className='h-4 w-4 shrink-0 text-slate-400' fill='currentColor'>
					<path d='M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z' />
				</svg>
			</button>
			{open &&
				position &&
				createPortal(
					<div
						ref={popup}
						style={{
							position: 'fixed',
							left: position.left,
							width: position.width,
							...(position.up ? { bottom: window.innerHeight - position.top + 4 } : { top: position.top + 4 }),
						}}
						className={cn('z-[60] flex flex-col rounded-lg border border-slate-200 bg-white shadow-xl', position.up && 'flex-col-reverse')}
					>
						<div className='border-slate-100 p-2'>
							<input
								autoFocus
								value={query}
								onChange={event => setQuery(event.target.value)}
								onKeyDown={onSearchKey}
								placeholder='Пошук…'
								role='combobox'
								aria-expanded
								aria-controls={listId}
								aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
								aria-label={`${ariaLabel}: пошук`}
								className={cn(inputClass, 'py-1.5')}
							/>
						</div>
						<ul ref={list} id={listId} role='listbox' aria-label={ariaLabel} className='overflow-y-auto pb-1' style={{ maxHeight: POPUP_MAX_HEIGHT }}>
							{items.length === 0 && <li className='px-3 py-2 text-sm 3xl:text-lg text-slate-500'>Нічого не знайдено</li>}
							{items.map((item, index) => {
								const header = item.group && item.group !== lastGroup ? item.group : null;
								lastGroup = item.group;
								return (
									<Fragment key={`${item.group ?? ''}|${item.value}`}>
										{header && (
											<li role='presentation' className='px-3 pb-1 pt-2 text-xs 3xl:text-base font-semibold uppercase tracking-wide text-slate-400'>
												{header}
											</li>
										)}
										<li
											id={`${listId}-${index}`}
											data-index={index}
											role='option'
											aria-selected={item.value === value}
											onMouseEnter={() => setActive(index)}
											onMouseDown={event => event.preventDefault()}
											onClick={() => choose(item)}
											className={cn(
												'cursor-pointer px-3 py-1.5 text-sm 3xl:text-lg',
												index === active && 'bg-amber-100',
												item.value === value && 'font-semibold',
												!item.value && 'text-slate-500'
											)}
										>
											{highlight(item.label, query.trim())}
											{item.suffix}
										</li>
									</Fragment>
								);
							})}
						</ul>
					</div>,
					document.body
				)}
		</>
	);
};
