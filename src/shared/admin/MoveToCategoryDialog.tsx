'use client';
import { useEffect, useMemo, useState } from 'react';
import { adminFetch, invalidateReference } from './api';
import { Alert, Button } from './ui';
import { SearchSelect } from './SearchSelect';
import type { AdminCategory } from '@/types/admin';

interface MoveToCategoryDialogProps {
	ids: number[];
	categories: AdminCategory[];
	onClose: () => void;
	onDone: (text: string) => void;
}

/** Повні шляхи категорій («Техніка > Пилососи»): пошук знаходить і за назвою розділу */
const categoryPaths = (categories: AdminCategory[]) => {
	const byId = new Map(categories.map(category => [category.id, category]));
	const pathOf = (category: AdminCategory): string => {
		const names = [category.name];
		const seen = new Set([category.id]);
		for (let parent = byId.get(category.parentId); parent && !seen.has(parent.id); parent = byId.get(parent.parentId)) {
			names.unshift(parent.name);
			seen.add(parent.id);
		}
		return names.join(' > ');
	};
	return categories.map(category => ({
		value: String(category.id),
		label: pathOf(category),
		suffix: category.status ? '' : ' (вимкнена)',
	}));
};

// Масове перенесення вибраних товарів у категорію
export const MoveToCategoryDialog = ({ ids, categories, onClose, onDone }: MoveToCategoryDialogProps) => {
	const [categoryId, setCategoryId] = useState('');
	const [mode, setMode] = useState<'move' | 'add'>('move');
	const [isBusy, setIsBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const options = useMemo(() => categoryPaths(categories), [categories]);
	const target = options.find(option => option.value === categoryId);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			// Esc у відкритому списку категорій закриває лише список
			if (event.key === 'Escape' && !document.querySelector('[role=listbox]') && !isBusy) onClose();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [onClose, isBusy]);

	const apply = async () => {
		if (!target) return;
		setIsBusy(true);
		setError(null);
		try {
			await adminFetch('POST', '/products/bulk', { action: 'category', ids, categoryId: Number(categoryId), mode });
			invalidateReference();
			onDone(mode === 'move' ? `Товарів перенесено в «${target.label}»: ${ids.length}` : `Категорію «${target.label}» додано товарам: ${ids.length}`);
		} catch (err) {
			setError((err as Error).message);
			setIsBusy(false);
		}
	};

	return (
		<div className='fixed inset-0 z-50 grid place-items-center bg-black/40 p-4' role='dialog' aria-modal='true' aria-labelledby='move-category-title'>
			<div className='grid w-full max-w-lg gap-4 rounded-xl bg-white p-5 shadow-xl'>
				<h2 id='move-category-title' className='text-lg 3xl:text-2xl font-semibold'>
					Вибрані товари ({ids.length}) — у категорію
				</h2>
				{error && <Alert>{error}</Alert>}
				<SearchSelect value={categoryId} options={options} onChange={setCategoryId} placeholder='Оберіть категорію…' ariaLabel='Категорія' />
				<fieldset className='grid gap-2 text-sm 3xl:text-lg'>
					<legend className='sr-only'>Як перенести</legend>
					<label className='flex items-start gap-2'>
						<input type='radio' name='move-mode' checked={mode === 'move'} onChange={() => setMode('move')} className='mt-1' />
						<span>
							<b>Перемістити</b> — товари будуть лише в цій категорії, з усіх інших їх прибрано
						</span>
					</label>
					<label className='flex items-start gap-2'>
						<input type='radio' name='move-mode' checked={mode === 'add'} onChange={() => setMode('add')} className='mt-1' />
						<span>
							<b>Додати</b> — товари залишаться у своїх категоріях і з’являться ще й у цій
						</span>
					</label>
				</fieldset>
				<p className='text-xs 3xl:text-base text-slate-500'>
					Посилання на товари не зламаються: старі адреси відкриваються й далі, пошуковикам сайт вкаже нову.
				</p>
				<div className='flex flex-wrap justify-end gap-2'>
					<Button onClick={onClose} disabled={isBusy}>
						Скасувати
					</Button>
					<Button variant='primary' onClick={apply} disabled={!target || isBusy}>
						{isBusy ? 'Зберігаю…' : mode === 'move' ? 'Перемістити' : 'Додати'}
					</Button>
				</div>
			</div>
		</div>
	);
};
