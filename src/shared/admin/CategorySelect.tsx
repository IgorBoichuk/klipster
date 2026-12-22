'use client';
import type { AdminCategory } from '@/types/admin';
import { inputClass } from './ui';

interface CategorySelectProps {
	id?: string;
	categories: AdminCategory[];
	value: number;
	onChange: (id: number) => void;
	emptyLabel: string;
	/** Пункт «Без категорії» (значення -1) одразу після emptyLabel */
	noneLabel?: string;
	exclude?: Set<number>; // напр. сама категорія і її підкатегорії при виборі батька
	className?: string;
}

// Випадний список категорій з відступами за рівнем вкладеності; батьківські — жирним
export const CategorySelect = ({ id, categories, value, onChange, emptyLabel, noneLabel, exclude, className }: CategorySelectProps) => {
	const parents = new Set(categories.map(category => category.parentId));
	return (
		<select id={id} value={value} onChange={event => onChange(Number(event.target.value))} className={className ?? inputClass}>
			<option value={0}>{emptyLabel}</option>
			{noneLabel && (
				<option value={-1} className='text-red-600'>
					{noneLabel}
				</option>
			)}
			{categories
				.filter(category => !exclude?.has(category.id))
				.map(category => (
					<option key={category.id} value={category.id} className={parents.has(category.id) ? 'font-bold' : undefined}>
						{'  '.repeat(category.level * 2)}
						{category.name}
						{category.status ? '' : ' (вимкнена)'}
					</option>
				))}
		</select>
	);
};
