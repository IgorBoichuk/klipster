'use client';
import { useMemo, useState } from 'react';
import { adminFetch, useReference } from './api';
import { Alert, Button, inputClass } from './ui';
import { cn } from '@/config';

interface AttributeMergeDialogProps {
	attributeId: number;
	name: string;
	productCount: number;
	onClose: () => void;
	onMerged: (targetId: number, text: string) => void;
}

// Видалення характеристики, яка є в товарах: її значення переносяться в іншу характеристику разом із прив'язкою до товарів
export const AttributeMergeDialog = ({ attributeId, name, productCount, onClose, onMerged }: AttributeMergeDialogProps) => {
	const { reference, error: referenceError } = useReference();
	const [search, setSearch] = useState('');
	const [targetId, setTargetId] = useState(0);
	const [isBusy, setIsBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const options = useMemo(() => {
		const term = search.trim().toLowerCase();
		return (reference?.attributes ?? [])
			.filter(item => item.id !== attributeId && (!term || item.name.toLowerCase().includes(term) || item.id === targetId))
			.sort((a, b) => a.name.localeCompare(b.name, 'uk'));
	}, [reference, attributeId, search, targetId]);
	const target = reference?.attributes.find(item => item.id === targetId);

	const merge = async () => {
		if (!target) return;
		setIsBusy(true);
		setError(null);
		try {
			const result = await adminFetch<{ targetId: number; moved: number; merged: number }>('POST', `/attributes/${attributeId}/merge`, { targetId });
			const text =
				`Характеристику «${name}» видалено. Значення перенесено в «${target.name}»: товарів — ${result.moved + result.merged}` +
				(result.merged ? `, з них у ${result.merged} значення об’єднано з наявними` : '');
			onMerged(result.targetId, text);
		} catch (err) {
			setError((err as Error).message);
			setIsBusy(false);
		}
	};

	return (
		<div className='fixed inset-0 z-50 grid place-items-center bg-black/40 p-4' role='dialog' aria-modal='true' aria-labelledby='merge-title'>
			<div className='grid w-full max-w-lg gap-3 rounded-xl bg-white p-5 shadow-xl'>
				<h2 id='merge-title' className='text-lg 3xl:text-2xl font-semibold'>
					Видалити характеристику «{name}»?
				</h2>
				<p className='text-sm 3xl:text-lg text-slate-600'>
					Вона є в товарах ({productCount}). Оберіть характеристику, куди перенести її значення: товари залишаться з тими самими значеннями, але вже в обраній
					характеристиці. Якщо товар уже має обрану характеристику, значення об’єднаються через кому.
				</p>
				{(error || referenceError) && <Alert>{error ?? referenceError}</Alert>}
				<input
					type='search'
					value={search}
					onChange={event => setSearch(event.target.value)}
					onKeyDown={event => event.key === 'Enter' && event.preventDefault()}
					placeholder='Знайти характеристику'
					className={inputClass}
					aria-label='Пошук характеристики'
					autoFocus
				/>
				<select
					value={targetId}
					onChange={event => setTargetId(Number(event.target.value))}
					className={cn(inputClass, 'h-auto')}
					size={8}
					aria-label='Характеристика, куди перенести значення'
				>
					{!reference && <option disabled>Завантаження…</option>}
					{options.map(item => (
						<option key={item.id} value={item.id}>
							{item.name}
							{item.groupName ? ` — ${item.groupName}` : ''}
						</option>
					))}
				</select>
				<p className='text-xs 3xl:text-base text-slate-500'>
					Налаштування показу й фільтрів у категоріях теж перейдуть до обраної характеристики, якщо для неї там ще нічого не налаштовано.
				</p>
				<div className='flex justify-end gap-2'>
					<Button onClick={onClose} disabled={isBusy}>
						Назад
					</Button>
					<Button variant='danger' onClick={merge} disabled={isBusy || !target}>
						{isBusy ? 'Перенесення…' : target ? `Перенести в «${target.name}» і видалити` : 'Перенести й видалити'}
					</Button>
				</div>
			</div>
		</div>
	);
};
