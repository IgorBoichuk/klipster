'use client';
import { useEffect, useRef, useState } from 'react';
import { searchNpCities } from '@/helpers/api';
import type { NpCity } from '@/types';

interface CityAutocompleteProps {
	value: NpCity | null;
	onChange: (city: NpCity | null) => void;
	inputClassName: string;
}

const cityLabel = (city: NpCity) => `${city.name} (${city.area} обл.)`;

// Пошук міста в довіднику Нової Пошти з підказками
export const CityAutocomplete = ({ value, onChange, inputClassName }: CityAutocompleteProps) => {
	const [query, setQuery] = useState(value ? cityLabel(value) : '');
	const [options, setOptions] = useState<NpCity[]>([]);
	const [isOpen, setIsOpen] = useState(false);
	const [isLoading, setIsLoading] = useState(false);
	const [highlighted, setHighlighted] = useState(0);
	const containerRef = useRef<HTMLDivElement>(null);

	// Запит з невеликою затримкою, щоб не надсилати його на кожну літеру
	useEffect(() => {
		const text = query.trim();
		if (!isOpen || text.length < 2 || (value && query === cityLabel(value))) {
			setOptions([]);
			return;
		}
		const controller = new AbortController();
		const timer = setTimeout(() => {
			setIsLoading(true);
			searchNpCities(text, controller.signal)
				.then(cities => {
					setOptions(cities);
					setHighlighted(0);
				})
				.catch(() => !controller.signal.aborted && setOptions([]))
				.finally(() => !controller.signal.aborted && setIsLoading(false));
		}, 250);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [query, isOpen, value]);

	// Закриваємо список при кліку поза полем
	useEffect(() => {
		const onClick = (event: MouseEvent) => {
			if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
		};
		document.addEventListener('mousedown', onClick);
		return () => document.removeEventListener('mousedown', onClick);
	}, []);

	const select = (city: NpCity) => {
		onChange(city);
		setQuery(cityLabel(city));
		setIsOpen(false);
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
		if (!isOpen || options.length === 0) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			setHighlighted(index => Math.min(index + 1, options.length - 1));
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			setHighlighted(index => Math.max(index - 1, 0));
		} else if (event.key === 'Enter') {
			event.preventDefault();
			select(options[highlighted]);
		} else if (event.key === 'Escape') {
			setIsOpen(false);
		}
	};

	return (
		<div ref={containerRef} className='relative'>
			<input
				id='city'
				type='text'
				autoComplete='off'
				role='combobox'
				aria-expanded={isOpen && options.length > 0}
				aria-controls='city-options'
				placeholder='Почніть вводити назву міста'
				value={query}
				onChange={event => {
					setQuery(event.target.value);
					setIsOpen(true);
					if (value) onChange(null); // змінили текст — вибране місто скидається
				}}
				onFocus={() => setIsOpen(true)}
				onKeyDown={onKeyDown}
				className={inputClassName}
			/>
			{isOpen && query.trim().length >= 2 && !value && (
				<ul
					id='city-options'
					role='listbox'
					className='absolute z-20 mt-1 w-full max-h-72 overflow-y-auto rounded-lg border bg-cwhite shadow-lg'
				>
					{isLoading && options.length === 0 && <li className='px-3 py-2 text-slate-500'>Пошук…</li>}
					{!isLoading && options.length === 0 && <li className='px-3 py-2 text-slate-500'>Місто не знайдено</li>}
					{options.map((city, index) => (
						<li
							key={city.ref}
							role='option'
							aria-selected={index === highlighted}
							onMouseDown={event => {
								event.preventDefault();
								select(city);
							}}
							onMouseEnter={() => setHighlighted(index)}
							className={`px-3 py-2 cursor-pointer ${index === highlighted ? 'bg-amber-100' : ''}`}
						>
							<span className='font-medium'>{city.name}</span>{' '}
							<span className='text-sm text-slate-500'>
								{city.type}, {city.area} обл.
							</span>
						</li>
					))}
				</ul>
			)}
		</div>
	);
};
