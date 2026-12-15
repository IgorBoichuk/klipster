'use client';
import { useMemo, useState } from 'react';
import { cn } from '@/config';
import type { Facet } from '@/types';

interface FiltersForCategoryProps {
	facet: Facet;
	selected: string[];
	onToggle: (value: string) => void;
	hint?: string; // показується замість списку (напр. «спершу оберіть марку»)
}

const SEARCH_THRESHOLD = 12; // з якої кількості значень показувати поле пошуку

export const FiltersForCategory = ({ facet, selected, onToggle, hint }: FiltersForCategoryProps) => {
	const [search, setSearch] = useState('');

	const visibleValues = useMemo(() => {
		const term = search.trim().toLowerCase();
		const found = term ? facet.values.filter(item => item.value.toLowerCase().includes(term)) : facet.values;
		// Вибрані значення — завжди вгорі, щоб не губились у довгому списку (напр. після переходу з картки товару)
		return [...found.filter(item => selected.includes(item.value)), ...found.filter(item => !selected.includes(item.value))];
	}, [facet.values, search, selected]);

	return (
		<div className='border rounded-lg pl-3 pr-2 py-2 3xl:pl-5 3xl:py-4'>
			<p className='font-semibold mb-2 3xl:text-xl'>
				{facet.name}
				{selected.length > 0 && <span className='ml-1 text-amber-600'>({selected.length})</span>}
			</p>

			{hint ? (
				<p className='text-xs 3xl:text-base text-slate-500'>{hint}</p>
			) : (
				<>
					{facet.values.length > SEARCH_THRESHOLD && (
						<input
							type='search'
							value={search}
							onChange={event => setSearch(event.target.value)}
							placeholder='Пошук…'
							aria-label={`Пошук: ${facet.name}`}
							className='w-full mb-2 px-2 py-1 border rounded text-sm 3xl:text-lg'
						/>
					)}
					<ul className='space-y-1.5 max-h-64 3xl:max-h-96 overflow-y-auto pr-1'>
						{visibleValues.map(({ value, count }) => {
							const id = `filter-${facet.key}-${value}`;
							const isChecked = selected.includes(value);
							return (
								<li key={value} className='flex items-start gap-2'>
									<input
										type='checkbox'
										id={id}
										checked={isChecked}
										disabled={count === 0 && !isChecked}
										onChange={() => onToggle(value)}
										className='mt-0.5 accent-amber-500 3xl:w-5 3xl:h-5'
									/>
									<label
										htmlFor={id}
										className={cn('text-sm 3xl:text-lg', count === 0 ? 'text-gray-400' : 'text-gray-700 cursor-pointer')}
									>
										{value} <span className='text-gray-400'>({count})</span>
									</label>
								</li>
							);
						})}
						{visibleValues.length === 0 && <li className='text-xs text-slate-500'>Нічого не знайдено</li>}
					</ul>
				</>
			)}
		</div>
	);
};
