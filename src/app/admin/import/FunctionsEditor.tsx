'use client';
import { useMemo, useState } from 'react';
import { Button, Field, Hint, inputClass } from '@/shared/admin/ui';
import { cn } from '@/config';
import { FN_GROUPS, FUNCTION_BY_KEY, IMPORT_FUNCTIONS, runFunction, type FnParam } from '@/shared/importFunctions';
import type { SourceColumn, TransformStep } from '@/types/importExport';

const newId = () => Math.random().toString(36).slice(2, 10);

/** Приклад результату на першому значенні колонки (без віддалених функцій) */
const sampleResult = (step: TransformStep, columns: SourceColumn[]) => {
	const definition = FUNCTION_BY_KEY.get(step.fn);
	if (!definition || definition.remote) return null;
	const column = columns.find(item => item.name === step.column);
	const input = column?.samples[0] ?? '';
	if (!column && !step.target) return null;
	try {
		const row = Object.fromEntries(columns.map(item => [item.name, item.samples[0] ?? '']));
		const result = runFunction(step.fn, step.params, input, { row, line: 2, uniqueId: () => 'k3x9' });
		if (result.skip) return { input, output: `рядок буде пропущено (${result.skip})`, kind: 'skip' as const };
		if (result.deleteAction) return { input, output: 'товар буде вимкнено / видалено', kind: 'skip' as const };
		return { input, output: result.value, kind: 'value' as const };
	} catch (error) {
		return { input, output: (error as Error).message, kind: 'error' as const };
	}
};

const ParamInput = ({ param, value, columns, onChange }: { param: FnParam; value: string; columns: string[]; onChange: (value: string) => void }) => {
	const id = useMemo(() => `fn-${newId()}`, []);
	if (param.type === 'select') {
		return (
			<Field label={param.label} help={param.help} htmlFor={id}>
				<select id={id} value={value} onChange={event => onChange(event.target.value)} className={inputClass}>
					{param.options!.map(option => (
						<option key={option.value} value={option.value}>
							{option.label}
						</option>
					))}
				</select>
			</Field>
		);
	}
	if (param.type === 'columns') {
		const selected = value.split('\n').filter(Boolean);
		return (
			<Field label={param.label} help='Колонки, значення яких додаються після поточної — у вибраному порядку'>
				<div className='flex flex-wrap gap-1.5'>
					{selected.map((column, index) => (
						<span key={`${column}-${index}`} className='inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs 3xl:text-base'>
							{column}
							<button
								type='button'
								aria-label={`Прибрати ${column}`}
								onClick={() => onChange(selected.filter((_, position) => position !== index).join('\n'))}
							>
								×
							</button>
						</span>
					))}
					<select
						value=''
						onChange={event => event.target.value && onChange([...selected, event.target.value].join('\n'))}
						className={cn(inputClass, 'w-auto')}
					>
						<option value=''>+ колонка</option>
						{columns.map(column => (
							<option key={column} value={column}>
								{column}
							</option>
						))}
					</select>
				</div>
			</Field>
		);
	}
	return (
		<Field label={param.label} help={param.help} htmlFor={id}>
			{param.type === 'textarea' ? (
				<textarea
					id={id}
					value={value}
					rows={4}
					onChange={event => onChange(event.target.value)}
					placeholder={param.placeholder}
					className={cn(inputClass, 'font-mono')}
				/>
			) : (
				<input
					id={id}
					value={value}
					inputMode={param.type === 'number' ? 'decimal' : undefined}
					onChange={event => onChange(event.target.value)}
					placeholder={param.placeholder}
					className={inputClass}
				/>
			)}
		</Field>
	);
};

const FunctionPicker = ({ onPick }: { onPick: (key: string) => void }) => (
	<select
		value=''
		onChange={event => event.target.value && onPick(event.target.value)}
		className={cn(inputClass, 'w-auto min-w-64')}
		aria-label='Додати функцію'
	>
		<option value=''>+ Додати функцію…</option>
		{FN_GROUPS.map(group => (
			<optgroup key={group} label={group}>
				{IMPORT_FUNCTIONS.filter(fn => fn.group === group).map(fn => (
					<option key={fn.key} value={fn.key}>
						{fn.label}
					</option>
				))}
			</optgroup>
		))}
	</select>
);

/** Список функцій перетворення: функція, колонка, параметри, куди писати результат */
export const FunctionsEditor = ({
	steps,
	columns,
	onChange,
}: {
	steps: TransformStep[];
	columns: SourceColumn[];
	onChange: (steps: TransformStep[]) => void;
}) => {
	const [expanded, setExpanded] = useState<string | null>(null);
	// Колонки файлу + додаткові поля, створені попередніми функціями
	const names = useMemo(
		() => [...new Set([...columns.map(column => column.name), ...steps.map(step => step.target).filter(Boolean)])],
		[columns, steps]
	);

	const add = (fn: string) => {
		const definition = FUNCTION_BY_KEY.get(fn)!;
		const step: TransformStep = {
			id: newId(),
			fn,
			column: columns.find(column => column.filled)?.name ?? names[0] ?? '',
			target: '',
			params: Object.fromEntries(definition.params.map(param => [param.key, param.default ?? ''])),
		};
		onChange([...steps, step]);
		setExpanded(step.id);
	};
	const update = (id: string, patch: Partial<TransformStep>) => onChange(steps.map(step => (step.id === id ? { ...step, ...patch } : step)));
	const move = (index: number, delta: number) => {
		const next = [...steps];
		const [item] = next.splice(index, 1);
		next.splice(index + delta, 0, item);
		onChange(next);
	};

	return (
		<div className='grid gap-2'>
			{steps.map((step, index) => {
				const definition = FUNCTION_BY_KEY.get(step.fn);
				if (!definition) return null;
				const isOpen = expanded === step.id;
				const sample = sampleResult(step, columns);
				const modifiesRows = definition.kind === 'skip' || definition.kind === 'delete';
				return (
					<div key={step.id} className={cn('rounded-lg border', isOpen ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200')}>
						<div className='flex flex-wrap items-center gap-2 px-3 py-2'>
							<span className='w-6 text-center text-xs text-slate-400'>{index + 1}</span>
							<button type='button' onClick={() => setExpanded(isOpen ? null : step.id)} className='flex-1 text-left text-sm 3xl:text-lg'>
								<span className='font-medium'>{definition.label}</span>
								<span className='text-slate-500'>
									{' '}
									· {step.column || '—'}
									{step.target ? ` → ${step.target}` : ''}
								</span>
							</button>
							<Hint>{definition.help}</Hint>
							<Button variant='ghost' className='px-2 py-1' onClick={() => move(index, -1)} disabled={index === 0} aria-label='Вгору'>
								↑
							</Button>
							<Button variant='ghost' className='px-2 py-1' onClick={() => move(index, 1)} disabled={index === steps.length - 1} aria-label='Вниз'>
								↓
							</Button>
							<Button
								variant='ghost'
								className='px-2 py-1 text-red-700'
								onClick={() => onChange(steps.filter(item => item.id !== step.id))}
								aria-label='Видалити'
							>
								✕
							</Button>
						</div>
						{sample && (
							<p className={cn('px-12 pb-2 text-xs 3xl:text-base', sample.kind === 'error' ? 'text-red-700' : 'text-slate-500')}>
								Приклад: «{sample.input.slice(0, 60) || 'порожньо'}» →{' '}
								{sample.kind === 'value' ? `«${sample.output.slice(0, 80) || 'порожньо'}»` : sample.output}
							</p>
						)}
						{isOpen && (
							<div className='grid gap-3 border-t border-amber-200 px-3 py-3 md:grid-cols-2'>
								<Field label='Колонка' help='Значення якої колонки обробляє функція'>
									<select value={step.column} onChange={event => update(step.id, { column: event.target.value })} className={inputClass}>
										{!names.includes(step.column) && <option value={step.column}>{step.column || '—'}</option>}
										{names.map(name => (
											<option key={name} value={name}>
												{name}
											</option>
										))}
									</select>
								</Field>
								{!modifiesRows && (
									<Field
										label='Результат записати в'
										help='Порожньо — у ту саму колонку. Нова назва — додаткове поле: з’явиться у співставленні як ще одна колонка файлу.'
									>
										<input
											value={step.target}
											onChange={event => update(step.id, { target: event.target.value })}
											placeholder='ту саму колонку'
											list='fn-targets'
											className={inputClass}
										/>
									</Field>
								)}
								{definition.params.map(param => (
									<ParamInput
										key={param.key}
										param={param}
										value={step.params[param.key] ?? ''}
										columns={names}
										onChange={value => update(step.id, { params: { ...step.params, [param.key]: value } })}
									/>
								))}
							</div>
						)}
					</div>
				);
			})}
			<datalist id='fn-targets'>
				{names.map(name => (
					<option key={name} value={name} />
				))}
			</datalist>
			<div className='flex flex-wrap items-center gap-2'>
				<FunctionPicker onPick={add} />
				{!steps.length && <span className='text-sm 3xl:text-lg text-slate-500'>Функцій немає — дані імпортуються як є.</span>}
			</div>
		</div>
	);
};
