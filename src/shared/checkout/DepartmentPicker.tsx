'use client';
import { useMemo, useState } from 'react';
import { useRequest } from '@/app/hooks/useRequest';
import { fetchNpDepartments } from '@/helpers/api';
import { cn } from '@/config';
import type { NpDepartment } from '@/types';

interface DepartmentPickerProps {
	cityRef: string;
	value: NpDepartment | null;
	onChange: (department: NpDepartment | null) => void;
	inputClassName: string;
}

const MAX_VISIBLE = 60;

// Вибір відділення або поштомату з пошуком за номером чи адресою
export const DepartmentPicker = ({ cityRef, value, onChange, inputClassName }: DepartmentPickerProps) => {
	const [search, setSearch] = useState('');
	const [showPostomats, setShowPostomats] = useState(false);
	const { data: departments, isLoading, error } = useRequest(
		signal => fetchNpDepartments(cityRef, showPostomats, signal),
		[cityRef, showPostomats]
	);

	const visible = useMemo(() => {
		const term = search.trim().toLowerCase();
		const list = departments ?? [];
		if (!term) return list;
		// «12» знаходить відділення №12, «Хрещатик» — за адресою
		return list.filter(
			department => String(department.number) === term || department.name.toLowerCase().includes(term)
		);
	}, [departments, search]);

	if (value) {
		return (
			<div className='flex items-start justify-between gap-4 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2'>
				<span>{value.name}</span>
				<button type='button' onClick={() => onChange(null)} className='shrink-0 text-sm text-amber-700 underline'>
					Змінити
				</button>
			</div>
		);
	}

	if (isLoading && !departments) return <p className='text-slate-500'>Завантаження відділень…</p>;
	if (error) return <p className='text-red-600'>{error}</p>;

	return (
		<div className='grid gap-2'>
			<input
				id='department'
				type='search'
				value={search}
				onChange={event => setSearch(event.target.value)}
				placeholder='Номер відділення або вулиця'
				className={inputClassName}
			/>
			<label className='flex items-center gap-2 text-sm 3xl:text-lg'>
					<input
						type='checkbox'
						checked={showPostomats}
						onChange={event => setShowPostomats(event.target.checked)}
						className='accent-amber-500'
					/>
				Показати також поштомати
			</label>
			<ul role='listbox' aria-label='Відділення' className='max-h-72 overflow-y-auto rounded-lg border divide-y'>
				{visible.slice(0, MAX_VISIBLE).map(department => (
					<li key={department.ref}>
						<button
							type='button'
							role='option'
							aria-selected={false}
							onClick={() => onChange(department)}
							className={cn('w-full text-left px-3 py-2 hover:bg-amber-100', department.isPostomat && 'text-slate-600')}
						>
							{department.name}
						</button>
					</li>
				))}
				{visible.length === 0 && (
					<li className='px-3 py-2 text-slate-500'>
						{departments?.length ? 'Нічого не знайдено' : 'У цьому місті немає відділень — спробуйте поштомат або курʼєра'}
					</li>
				)}
				{visible.length > MAX_VISIBLE && (
					<li className='px-3 py-2 text-sm text-slate-500'>
						Показано {MAX_VISIBLE} з {visible.length}. Уточніть пошук номером або вулицею.
					</li>
				)}
			</ul>
		</div>
	);
};
