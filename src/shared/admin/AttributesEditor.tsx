'use client';
import { useMemo } from 'react';
import type { AdminAttribute, AdminProductAttributeValue } from '@/types/admin';
import { Button, inputClass } from './ui';

interface AttributesEditorProps {
	attributes: AdminAttribute[];
	value: AdminProductAttributeValue[];
	onChange: (value: AdminProductAttributeValue[]) => void;
}

// Характеристики товару: назва (з підказками з існуючих) і значення.
// Кілька значень пишуться через кому: «Audi, BMW» — на сайті кожне стане окремим значенням фільтра
export const AttributesEditor = ({ attributes, value, onChange }: AttributesEditorProps) => {
	const byName = useMemo(() => new Map(attributes.map(attribute => [attribute.name.toLowerCase(), attribute])), [attributes]);

	const update = (index: number, changes: Partial<AdminProductAttributeValue>) =>
		onChange(value.map((item, i) => (i === index ? { ...item, ...changes } : item)));

	const rename = (index: number, name: string) => {
		const existing = byName.get(name.trim().toLowerCase());
		update(index, { name, attributeId: existing?.id ?? null });
	};

	const duplicates = new Set(
		value.map(item => item.attributeId ?? item.name.trim().toLowerCase()).filter((key, index, list) => key && list.indexOf(key) !== index)
	);

	return (
		<div className='grid gap-2'>
			<datalist id='attribute-names'>
				{attributes.map(attribute => (
					<option key={attribute.id} value={attribute.name}>
						{attribute.groupName}
					</option>
				))}
			</datalist>
			{value.length > 0 && (
				<div className='hidden md:grid grid-cols-[minmax(180px,1fr)_2fr_auto] gap-2 text-xs 3xl:text-base font-medium text-slate-500'>
					<span>Характеристика</span>
					<span>Значення</span>
					<span className='w-9' />
				</div>
			)}
			{value.map((item, index) => {
				const key = item.attributeId ?? item.name.trim().toLowerCase();
				const isNew = !item.attributeId && item.name.trim();
				return (
					<div key={index} className='grid gap-2 md:grid-cols-[minmax(180px,1fr)_2fr_auto] items-start rounded-lg md:rounded-none bg-slate-50 md:bg-transparent p-2 md:p-0'>
						<div>
							<input
								list='attribute-names'
								value={item.name}
								onChange={event => rename(index, event.target.value)}
								placeholder='Назва, напр. Колір'
								aria-label='Назва характеристики'
								className={inputClass}
							/>
							{isNew && <p className='pt-1 text-xs text-sky-700'>Нова характеристика — буде створена</p>}
							{duplicates.has(key) && <p className='pt-1 text-xs text-red-600'>Ця характеристика вже є вище</p>}
						</div>
						<input
							value={item.value}
							onChange={event => update(index, { value: event.target.value })}
							placeholder='Значення; кілька — через кому'
							aria-label='Значення характеристики'
							className={inputClass}
						/>
						<Button variant='ghost' onClick={() => onChange(value.filter((_, i) => i !== index))} aria-label='Видалити характеристику' className='px-3'>
							✕
						</Button>
					</div>
				);
			})}
			<div>
				<Button onClick={() => onChange([...value, { attributeId: null, name: '', value: '' }])}>+ Додати характеристику</Button>
			</div>
		</div>
	);
};
