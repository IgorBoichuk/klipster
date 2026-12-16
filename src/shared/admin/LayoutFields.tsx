'use client';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { adminFetch, useAdminData } from './api';
import { Alert, Button, Field, inputClass, PageHeader, Spinner } from './ui';
import type { ColorScheme, Sizes } from '@/types/layout';

// Спільні поля сторінок «Хедер» і «Футер»

export const ColorField = ({
	id,
	label,
	hint,
	value,
	onChange,
}: {
	id: string;
	label: string;
	hint?: ReactNode;
	value: string;
	onChange: (value: string) => void;
}) => (
	<Field label={label} hint={hint} htmlFor={id}>
		<div className='flex items-center gap-2'>
			<input
				type='color'
				value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
				onChange={event => onChange(event.target.value)}
				className='h-10 w-14 shrink-0 cursor-pointer rounded border border-slate-300 bg-white p-1'
				aria-label={`${label}: вибрати`}
			/>
			<input
				id={id}
				value={value}
				onChange={event => onChange(event.target.value.trim())}
				className={`${inputClass} font-mono`}
				maxLength={7}
				placeholder='#rrggbb'
			/>
		</div>
	</Field>
);

export const SchemeField = ({ id, value, onChange }: { id: string; value: ColorScheme; onChange: (value: ColorScheme) => void }) => (
	<Field label='Текст та іконки' hint='Під колір фону: на темному — світлі, на світлому — темні' htmlFor={id}>
		<select id={id} value={value} onChange={event => onChange(event.target.value as ColorScheme)} className={inputClass}>
			<option value='dark'>Світлі (для темного фону)</option>
			<option value='light'>Темні (для світлого фону)</option>
		</select>
	</Field>
);

const SIZE_LABELS: Array<{ key: keyof Sizes; label: string }> = [
	{ key: 'mobile', label: 'Телефон' },
	{ key: 'desktop', label: 'Комп’ютер (від 1280 px)' },
	{ key: 'wide', label: '2K (від 2560 px)' },
];

/** Три числа в пікселях — для телефона, комп’ютера і 2K */
export const SizesField = ({
	id,
	label,
	hint,
	value,
	onChange,
	min,
	max,
}: {
	id: string;
	label: string;
	hint?: ReactNode;
	value: Sizes;
	onChange: (value: Sizes) => void;
	min: number;
	max: number;
}) => (
	<fieldset className='grid gap-1'>
		<legend className='pb-1 text-sm 3xl:text-lg font-medium text-slate-700'>{label}</legend>
		<div className='grid gap-3 sm:grid-cols-3'>
			{SIZE_LABELS.map(size => (
				<label key={size.key} htmlFor={`${id}-${size.key}`} className='grid gap-1 text-xs 3xl:text-base text-slate-500'>
					{size.label}
					<div className='flex items-center gap-2'>
						<input
							id={`${id}-${size.key}`}
							type='number'
							min={min}
							max={max}
							value={value[size.key]}
							onChange={event => onChange({ ...value, [size.key]: Number(event.target.value) })}
							className={inputClass}
						/>
						<span>px</span>
					</div>
				</label>
			))}
		</div>
		{hint && <p className='text-xs 3xl:text-base text-slate-500'>{hint}</p>}
	</fieldset>
);

/** Завантаження, форма, збереження й «Скинути до стандартних» для налаштувань хедера/футера */
export const useLayoutForm = <T extends object>(part: 'header' | 'footer', defaults: T) => {
	const { data, error } = useAdminData<T>(`/layout/${part}`);
	const [form, setForm] = useState<T | null>(null);
	const [saved, setSaved] = useState('');
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	useEffect(() => {
		if (data) {
			setForm(data);
			setSaved(JSON.stringify(data));
		}
	}, [data]);

	const isDirty = useMemo(() => form !== null && JSON.stringify(form) !== saved, [form, saved]);
	const set = <K extends keyof T>(key: K, value: T[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));

	const onSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setIsSaving(true);
		setMessage(null);
		try {
			const result = await adminFetch<T>('PUT', `/layout/${part}`, form);
			setForm(result);
			setSaved(JSON.stringify(result));
			setMessage({ kind: 'success', text: 'Збережено. Зміни вже на сайті' });
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const reset = () => {
		if (window.confirm('Повернути стандартні налаштування? Зміни застосуються після «Зберегти».')) setForm(defaults);
	};

	return { form, set, setForm, error, message, isSaving, isDirty, onSubmit, reset };
};

export const LayoutHeader = ({
	title,
	description,
	isSaving,
	isDirty,
	onReset,
}: {
	title: string;
	description: string;
	isSaving: boolean;
	isDirty: boolean;
	onReset: () => void;
}) => (
	<PageHeader
		title={title}
		actions={
			<>
				<a
					href='/'
					target='_blank'
					rel='noreferrer'
					className='inline-flex items-center rounded-lg px-4 py-2 text-sm 3xl:text-lg text-slate-700 hover:bg-slate-100'
				>
					Відкрити сайт ↗
				</a>
				<Button variant='ghost' onClick={onReset}>
					Стандартні
				</Button>
				<Button type='submit' variant='primary' disabled={isSaving || !isDirty}>
					{isSaving ? 'Збереження…' : 'Зберегти'}
				</Button>
			</>
		}
	>
		<Link href='/admin/pages' className='text-sm 3xl:text-lg text-slate-500 hover:underline'>
			← Усі сторінки
		</Link>
		<p className='text-sm 3xl:text-lg text-slate-500'>{description}</p>
	</PageHeader>
);

export { Alert, Spinner };
