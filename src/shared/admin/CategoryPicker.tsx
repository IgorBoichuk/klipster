'use client';
import { useMemo, useState } from 'react';
import { cn } from '@/config';
import type { AdminCategory } from '@/types/admin';
import { inputClass } from './ui';

interface CategoryPickerProps {
	categories: AdminCategory[];
	selected: number[];
	mainId: number | null;
	onChange: (selected: number[], mainId: number | null) => void;
}

// Вибір категорій товару: пошук по дереву, галочки й основна категорія (від неї — URL і характеристики)
export const CategoryPicker = ({ categories, selected, mainId, onChange }: CategoryPickerProps) => {
	const [search, setSearch] = useState('');
	const byId = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories]);

	const pathOf = (category: AdminCategory) => {
		const names: string[] = [];
		for (let current: AdminCategory | undefined = category; current; current = byId.get(current.parentId)) {
			names.unshift(current.name);
			if (names.length > 10) break;
		}
		return names.join(' › ');
	};

	const term = search.trim().toLowerCase();
	const visible = term ? categories.filter(category => pathOf(category).toLowerCase().includes(term)) : categories;

	const toggle = (id: number) => {
		const next = selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id];
		const nextMain = next.includes(mainId ?? -1) ? mainId : (next[0] ?? null);
		onChange(next, nextMain);
	};

	return (
		<div className='grid gap-3'>
			{selected.length > 0 ? (
				<ul className='grid gap-1'>
					{selected.map(id => {
						const category = byId.get(id);
						return (
							<li key={id} className='flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm 3xl:text-lg'>
								<label className='flex items-center gap-2 cursor-pointer' title='Основна категорія: з неї будується адреса товару і беруться налаштування характеристик'>
									<input type='radio' name='main-category' checked={mainId === id} onChange={() => onChange(selected, id)} className='accent-amber-500' />
									<span className={cn(mainId === id && 'font-semibold')}>{category ? pathOf(category) : `Категорія ${id}`}</span>
								</label>
								{mainId === id && <span className='rounded-full bg-amber-100 px-2 text-xs text-amber-800'>основна</span>}
								<button type='button' onClick={() => toggle(id)} className='ml-auto text-slate-500 hover:text-red-600' aria-label='Прибрати категорію'>
									✕
								</button>
							</li>
						);
					})}
				</ul>
			) : (
				<p className='text-sm text-amber-700'>Товар без категорії не з’явиться в каталозі сайту.</p>
			)}
			<input type='search' value={search} onChange={event => setSearch(event.target.value)} placeholder='Знайти категорію' className={inputClass} />
			<ul className='max-h-64 3xl:max-h-96 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100'>
				{visible.map(category => (
					<li key={category.id}>
						<label
							className='flex items-center gap-2 px-3 py-1.5 text-sm 3xl:text-lg cursor-pointer hover:bg-amber-50'
							style={{ paddingLeft: term ? undefined : `${0.75 + category.level * 1.25}rem` }}
						>
							<input type='checkbox' checked={selected.includes(category.id)} onChange={() => toggle(category.id)} className='accent-amber-500' />
							<span className={cn(!category.status && 'text-slate-400')}>{term ? pathOf(category) : category.name}</span>
							<span className='ml-auto text-xs text-slate-400'>{category.branchCount}</span>
						</label>
					</li>
				))}
				{visible.length === 0 && <li className='px-3 py-2 text-sm text-slate-500'>Нічого не знайдено</li>}
			</ul>
		</div>
	);
};
