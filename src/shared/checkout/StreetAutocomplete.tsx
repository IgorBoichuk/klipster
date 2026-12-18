'use client';
import { useEffect, useRef, useState } from 'react';
import { searchNpStreets } from '@/helpers/api';
import type { NpStreet } from '@/types';

interface StreetAutocompleteProps {
	cityRef: string;
	value: string;
	onChange: (street: string) => void;
	inputClassName: string;
}

// Вулиця з підказками з довідника Нової Пошти. Можна ввести й свою: у малих населених пунктах
// довідник неповний, а без зв'язку з Новою Поштою підказок просто немає
export const StreetAutocomplete = ({ cityRef, value, onChange, inputClassName }: StreetAutocompleteProps) => {
	const [options, setOptions] = useState<NpStreet[]>([]);
	const [isOpen, setIsOpen] = useState(false);
	const [isLoading, setIsLoading] = useState(false);
	const [highlighted, setHighlighted] = useState(0);
	const [picked, setPicked] = useState(''); // щойно вибрана підказка — не шукаємо її знову
	const containerRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const text = value.trim();
		if (!isOpen || text.length < 2 || text === picked) {
			setOptions([]);
			return;
		}
		const controller = new AbortController();
		const timer = setTimeout(() => {
			setIsLoading(true);
			searchNpStreets(cityRef, text, controller.signal)
				.then(streets => {
					setOptions(streets);
					setHighlighted(0);
				})
				.catch(() => !controller.signal.aborted && setOptions([]))
				.finally(() => !controller.signal.aborted && setIsLoading(false));
		}, 250);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [value, isOpen, cityRef, picked]);

	useEffect(() => {
		const onClick = (event: MouseEvent) => {
			if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
		};
		document.addEventListener('mousedown', onClick);
		return () => document.removeEventListener('mousedown', onClick);
	}, []);

	const select = (street: NpStreet) => {
		setPicked(street.name);
		onChange(street.name);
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

	const showList = isOpen && value.trim().length >= 2 && value.trim() !== picked && (isLoading || options.length > 0);

	return (
		<div ref={containerRef} className='relative'>
			<input
				id='street'
				type='text'
				required
				maxLength={80}
				autoComplete='off'
				role='combobox'
				aria-expanded={showList}
				aria-controls='street-options'
				placeholder='Почніть вводити назву вулиці'
				value={value}
				onChange={event => {
					onChange(event.target.value);
					setIsOpen(true);
				}}
				onFocus={() => setIsOpen(true)}
				onKeyDown={onKeyDown}
				className={inputClassName}
			/>
			{showList && (
				<ul id='street-options' role='listbox' className='absolute z-20 mt-1 w-full max-h-72 overflow-y-auto rounded-lg border bg-cwhite shadow-lg'>
					{isLoading && options.length === 0 && <li className='px-3 py-2 text-slate-500'>Пошук…</li>}
					{options.map((street, index) => (
						<li
							key={street.ref}
							role='option'
							aria-selected={index === highlighted}
							onMouseDown={event => {
								event.preventDefault();
								select(street);
							}}
							onMouseEnter={() => setHighlighted(index)}
							className={`px-3 py-2 cursor-pointer ${index === highlighted ? 'bg-amber-100' : ''}`}
						>
							{street.name}
						</li>
					))}
				</ul>
			)}
		</div>
	);
};
