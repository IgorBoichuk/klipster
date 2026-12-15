'use client';
import type { AdminCategory } from '@/types/admin';
import { inputClass } from './ui';

interface CategorySelectProps {
	id?: string;
	categories: AdminCategory[];
	value: number;
	onChange: (id: number) => void;
	emptyLabel: string;
	exclude?: Set<number>; // напр. сама категорія і її підкатегорії при виборі батька
	className?: string;
}

// Випадний список категорій з відступами за рівнем вкладеності
export const CategorySelect = ({ id, categories, value, onChange, emptyLabel, exclude, className }: CategorySelectProps) => (
	<select id={id} value={value} onChange={event => onChange(Number(event.target.value))} className={className ?? inputClass}>
		<option value={0}>{emptyLabel}</option>
		{categories
			.filter(category => !exclude?.has(category.id))
			.map(category => (
				<option key={category.id} value={category.id}>
					{'  '.repeat(category.level * 2)}
					{category.name}
					{category.status ? '' : ' (вимкнена)'}
				</option>
			))}
	</select>
);
