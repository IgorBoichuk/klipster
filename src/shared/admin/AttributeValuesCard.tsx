'use client';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { adminFetch } from './api';
import { Alert, Button, Card, inputClass } from './ui';
import { cn } from '@/config';
import type { AdminAttributeValue } from '@/types/admin';

interface AttributeValuesCardProps {
	attributeId: number;
	values: AdminAttributeValue[];
	onChanged: () => void;
}

type Action = { kind: 'rename' | 'delete'; value: string };

// Значення характеристики з товарів: перегляд, пошук, перейменування і видалення з перенесенням товарів на інше значення
export const AttributeValuesCard = ({ attributeId, values, onChanged }: AttributeValuesCardProps) => {
	const [search, setSearch] = useState('');
	const [action, setAction] = useState<Action | null>(null);
	const [draft, setDraft] = useState(''); // нова назва або значення, куди переносимо товари
	const [isSaving, setIsSaving] = useState(false);
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

	const visible = useMemo(() => {
		const term = search.trim().toLowerCase();
		return term ? values.filter(item => item.value.toLowerCase().includes(term)) : values;
	}, [values, search]);

	const start = (kind: Action['kind'], value: string) => {
		setAction({ kind, value });
		setDraft(kind === 'rename' ? value : '');
		setMessage(null);
	};

	const cancel = () => setAction(null);

	// Обидві дії — заміна значення в усіх товарах; якщо нове вже є, значення зливаються
	const apply = async () => {
		if (!action) return;
		const from = action.value;
		const to = draft.trim();
		if (!to || to === from) {
			if (action.kind === 'rename') cancel();
			return;
		}
		if (action.kind === 'rename' && values.some(item => item.value === to)) {
			if (!window.confirm(`Значення «${to}» вже є. Об’єднати «${from}» з ним у всіх товарах?`)) return;
		}
		setIsSaving(true);
		setMessage(null);
		try {
			const result = await adminFetch<{ updated: number }>('PUT', `/attributes/${attributeId}/values`, { from, to });
			setMessage({
				kind: 'success',
				text:
					action.kind === 'delete'
						? `Значення «${from}» видалено, товари (${result.updated}) перенесено на «${to}»`
						: `«${from}» → «${to}»: оновлено товарів — ${result.updated}`,
			});
			cancel();
			onChanged();
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	// Форма характеристики навколо — Enter не має її відправляти
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key === 'Enter') {
			event.preventDefault();
			void apply();
		}
		if (event.key === 'Escape') cancel();
	};

	const actionButtons = (label: string) => (
		<span className='flex justify-end gap-2'>
			<Button variant={action?.kind === 'delete' ? 'danger' : 'primary'} onClick={apply} disabled={isSaving || !draft.trim()}>
				{isSaving ? 'Збереження…' : label}
			</Button>
			<Button variant='ghost' onClick={cancel} disabled={isSaving}>
				Скасувати
			</Button>
		</span>
	);

	return (
		<Card title={`Значення (${values.length})`}>
			<p className='pb-3 text-sm 3xl:text-lg text-slate-500'>
				Значення задаються в товарах і використовуються у фільтрах сайту. Перейменування змінює значення в усіх товарах; якщо таке значення вже є — вони
				об’єднуються. Під час видалення товари переносяться на інше значення цієї характеристики.
			</p>
			{message && (
				<div className='pb-3'>
					<Alert kind={message.kind}>{message.text}</Alert>
				</div>
			)}
			{values.length > 10 && (
				<input
					type='search'
					value={search}
					onChange={event => setSearch(event.target.value)}
					placeholder='Знайти значення'
					className={cn(inputClass, 'mb-3 max-w-md')}
					aria-label='Пошук значення'
				/>
			)}
			{values.length === 0 ? (
				<p className='text-sm 3xl:text-lg text-slate-500'>Жоден товар ще не має цієї характеристики</p>
			) : (
				<div className='max-h-[32rem] overflow-y-auto rounded-lg border border-slate-200'>
					<table className='w-full text-sm 3xl:text-lg'>
						<thead className='sticky top-0 bg-slate-50 text-left text-slate-600'>
							<tr>
								<th className='px-3 py-2'>Значення</th>
								<th className='px-2 py-2 text-right'>Товарів</th>
								<th className='px-2 py-2' />
							</tr>
						</thead>
						<tbody>
							{visible.map(item => {
								const isRenaming = action?.kind === 'rename' && action.value === item.value;
								const isDeleting = action?.kind === 'delete' && action.value === item.value;
								return (
									<tr key={item.value} className={cn('border-t border-slate-100', isDeleting && 'bg-red-50/60')}>
										<td className='px-3 py-1.5'>
											{isRenaming ? (
												<input
													value={draft}
													onChange={event => setDraft(event.target.value)}
													onKeyDown={onKeyDown}
													className={inputClass}
													maxLength={255}
													autoFocus
													aria-label='Нове значення'
												/>
											) : (
												<>
													{item.value}
													{isDeleting && (
														<label className='mt-1 grid gap-1 text-xs 3xl:text-base text-slate-600'>
															Перенести товари на значення:
															<select
																value={draft}
																onChange={event => setDraft(event.target.value)}
																className={inputClass}
																autoFocus
																aria-label='Значення, на яке перенести товари'
															>
																<option value=''>— Оберіть значення —</option>
																{values
																	.filter(other => other.value !== item.value)
																	.map(other => (
																		<option key={other.value} value={other.value}>
																			{other.value} ({other.productCount})
																		</option>
																	))}
															</select>
														</label>
													)}
												</>
											)}
										</td>
										<td className='px-2 py-1.5 text-right align-top text-slate-600'>{item.productCount}</td>
										<td className='px-2 py-1.5 whitespace-nowrap text-right align-top'>
											{isRenaming ? (
												actionButtons('Зберегти')
											) : isDeleting ? (
												actionButtons('Перенести й видалити')
											) : (
												<span className='flex justify-end gap-3'>
													<button type='button' onClick={() => start('rename', item.value)} className='text-amber-700 hover:underline'>
														Перейменувати
													</button>
													{values.length > 1 && (
														<button type='button' onClick={() => start('delete', item.value)} className='text-red-600 hover:underline'>
															Видалити
														</button>
													)}
												</span>
											)}
										</td>
									</tr>
								);
							})}
							{visible.length === 0 && (
								<tr>
									<td colSpan={3} className='px-3 py-6 text-center text-slate-500'>
										Нічого не знайдено
									</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			)}
		</Card>
	);
};
