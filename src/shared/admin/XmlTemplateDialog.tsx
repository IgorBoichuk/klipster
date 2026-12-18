'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { adminFetch } from './api';
import { Alert, Button, inputClass } from './ui';
import { cn } from '@/config';
import { DEFAULT_YML_TEMPLATE, YML_PRESETS, YML_TEMPLATE_VARIABLES } from '@/shared/ymlTemplate';
import type { ExportProfileSettings } from '@/types/importExport';

interface XmlTemplateDialogProps {
	settings: ExportProfileSettings;
	profileName: string | null; // обраний профіль — структура зберігається в ньому
	onSave: (template: string) => Promise<void>;
	onClose: () => void;
}

interface Preview {
	text: string;
	missing: string[];
	rows: number;
}

const PREVIEW_ITEMS = 3;

// Редактор структури XML-прайсу: кожен маркетплейс вимагає свої теги, тож у кожного профілю — свій шаблон
export const XmlTemplateDialog = ({ settings, profileName, onSave, onClose }: XmlTemplateDialogProps) => {
	const initial = settings.xmlTemplate || DEFAULT_YML_TEMPLATE;
	const [text, setText] = useState(initial);
	const [tab, setTab] = useState<'help' | 'preview'>('help');
	const [preview, setPreview] = useState<Preview | null>(null);
	const [busy, setBusy] = useState<'preview' | 'save' | null>(null);
	const [error, setError] = useState<string | null>(null);
	const editor = useRef<HTMLTextAreaElement>(null);
	const gutter = useRef<HTMLDivElement>(null);
	const dirty = text !== initial;
	const isDefault = text.trim() === DEFAULT_YML_TEMPLATE.trim();
	// Обраний готовий варіант — поки текст не змінено; після правок це вже «своя» структура
	const preset = YML_PRESETS.find(item => item.template.trim() === text.trim());

	const choosePreset = (key: string) => {
		const next = YML_PRESETS.find(item => item.key === key);
		if (!next) return;
		if (!preset && text.trim() !== initial.trim() && !window.confirm('Замінити ваші зміни в структурі готовим варіантом?')) return;
		setText(next.template);
		setPreview(null);
	};
	const lineCount = text.split('\n').length;

	const close = () => {
		if (dirty && !window.confirm('Закрити без збереження? Зміни в структурі буде втрачено.')) return;
		onClose();
	};

	useEffect(() => {
		const onKey = (event: globalThis.KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				close();
			}
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});

	// Tab вставляє табуляцію, а не переходить на кнопку; Shift+Tab — прибирає відступ рядка
	const onEditorKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key !== 'Tab') return;
		event.preventDefault();
		const area = event.currentTarget;
		const { selectionStart: start, selectionEnd: end, value } = area;
		if (event.shiftKey) {
			const lineStart = value.lastIndexOf('\n', start - 1) + 1;
			if (value[lineStart] !== '\t') return;
			setText(value.slice(0, lineStart) + value.slice(lineStart + 1));
			requestAnimationFrame(() => area.setSelectionRange(Math.max(lineStart, start - 1), Math.max(lineStart, end - 1)));
			return;
		}
		setText(value.slice(0, start) + '\t' + value.slice(end));
		requestAnimationFrame(() => area.setSelectionRange(start + 1, start + 1));
	};

	const runPreview = async () => {
		setBusy('preview');
		setError(null);
		setTab('preview');
		try {
			setPreview(await adminFetch<Preview>('POST', '/export', { settings: { ...settings, format: 'yml', xmlTemplate: text }, preview: true }));
		} catch (err) {
			setPreview(null);
			setError((err as Error).message);
		} finally {
			setBusy(null);
		}
	};

	const save = async () => {
		setBusy('save');
		setError(null);
		try {
			await onSave(isDefault ? '' : text);
		} catch (err) {
			setError((err as Error).message);
			setBusy(null);
		}
	};

	return (
		<div className='fixed inset-0 z-50 overflow-y-auto bg-black/40 p-2 sm:p-4' role='dialog' aria-modal='true' aria-labelledby='xml-template-title'>
			{/* Вікно вище за екран — прокручується вся підкладка (смуга прокрутки праворуч) */}
			<div className='flex min-h-full items-center justify-center'>
				<div className='flex w-full max-w-7xl flex-col gap-3 rounded-xl bg-white p-4 sm:p-5 shadow-xl'>
					<div className='flex flex-wrap items-start justify-between gap-2'>
						<div>
							<h2 id='xml-template-title' className='text-lg 3xl:text-2xl font-semibold'>
								Структура XML{profileName ? ` — профіль «${profileName}»` : ''}
							</h2>
							<p className='text-sm 3xl:text-lg text-slate-600'>
								Шаблон, за яким формується файл. Змініть теги під вимоги маркетплейсу, натисніть «Перевірити» і збережіть.
								{preset ? ` Зараз — готовий варіант «${preset.label}».` : ' Зараз — своя структура.'}
							</p>
						</div>
						<button
							type='button'
							onClick={close}
							className='rounded p-1 text-2xl leading-none text-slate-500 hover:bg-slate-100'
							aria-label='Закрити'
						>
							×
						</button>
					</div>

					{!profileName && (
						<Alert kind='info'>
							Профіль не обрано: структура застосується до поточних налаштувань сторінки. Щоб вона запам’яталась, збережіть профіль.
						</Alert>
					)}
					{error && <Alert>{error}</Alert>}

					<div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
						<label htmlFor='xml-template-preset' className='text-sm 3xl:text-lg font-medium text-slate-700'>
							Готовий варіант
						</label>
						<select
							id='xml-template-preset'
							value={preset?.key ?? ''}
							onChange={event => choosePreset(event.target.value)}
							disabled={busy !== null}
							className={cn(inputClass, 'w-auto min-w-56')}
						>
							{!preset && <option value=''>Своя структура</option>}
							{YML_PRESETS.map(item => (
								<option key={item.key} value={item.key}>
									{item.label}
								</option>
							))}
						</select>
						<p className='basis-full text-xs 3xl:text-base text-slate-500'>
							{preset ? preset.note : 'Структуру змінено вручну. Оберіть готовий варіант, щоб почати з нього, — його теж можна редагувати.'}
						</p>
					</div>

					<div className='grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'>
						<div className='flex h-[55vh] min-h-72 overflow-hidden rounded-lg border border-slate-300 bg-slate-50 focus-within:ring-2 focus-within:ring-amber-400'>
							<div
								ref={gutter}
								aria-hidden
								className='select-none overflow-hidden border-r border-slate-200 bg-slate-100 px-2 py-2 text-right font-mono text-xs 3xl:text-base leading-5 3xl:leading-7 text-slate-400'
							>
								{Array.from({ length: lineCount }, (_, index) => (
									<div key={index}>{index + 1}</div>
								))}
							</div>
							<textarea
								ref={editor}
								value={text}
								onChange={event => setText(event.target.value)}
								onKeyDown={onEditorKey}
								onScroll={event => {
									if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop;
								}}
								spellCheck={false}
								wrap='off'
								aria-label='Шаблон структури XML'
								className='h-full flex-1 resize-none bg-transparent px-3 py-2 font-mono text-xs 3xl:text-base leading-5 3xl:leading-7 text-slate-800 outline-none [tab-size:4]'
							/>
						</div>

						<div className='flex min-h-0 flex-col gap-2'>
							<div className='flex gap-1 border-b border-slate-200' role='tablist'>
								{(
									[
										['help', 'Змінні й синтаксис'],
										['preview', 'Перевірка'],
									] as const
								).map(([key, label]) => (
									<button
										key={key}
										type='button'
										role='tab'
										aria-selected={tab === key}
										onClick={() => setTab(key)}
										className={cn(
											'-mb-px border-b-2 px-3 py-1.5 text-sm 3xl:text-lg',
											tab === key ? 'border-amber-500 font-medium text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
										)}
									>
										{label}
									</button>
								))}
							</div>
							<div className='max-h-[50vh] min-h-0 flex-1 overflow-auto lg:h-[calc(55vh-2.5rem)] lg:max-h-none lg:min-h-[15.5rem]'>
								{tab === 'help' ? (
									<div className='grid gap-3 text-sm 3xl:text-lg'>
										{YML_TEMPLATE_VARIABLES.map(group => (
											<div key={group.title}>
												<h3 className='pb-1 font-semibold text-slate-800'>{group.title}</h3>
												<ul className='grid gap-0.5'>
													{group.items.map(item => (
														<li key={item.name}>
															<code className='rounded bg-slate-100 px-1 font-mono text-xs 3xl:text-base text-amber-800'>{item.name}</code>{' '}
															<span className='text-slate-600'>— {item.description}</span>
														</li>
													))}
												</ul>
											</div>
										))}
									</div>
								) : busy === 'preview' ? (
									<p className='text-sm 3xl:text-lg text-slate-500'>Формую файл…</p>
								) : preview ? (
									<div className='grid gap-2'>
										<p className='text-sm 3xl:text-lg text-slate-600'>
											Перші {Math.min(PREVIEW_ITEMS, preview.rows)} товари за фільтрами профілю. Шаблон без помилок.
										</p>
										{preview.missing.length > 0 && (
											<Alert kind='info'>
												Немає таких даних (у файлі буде порожньо): {preview.missing.map(name => `{{${name}}}`).join(', ')}. Перевірте назви в
												«Змінних».
											</Alert>
										)}
										<pre className='overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs 3xl:text-base text-slate-800'>
											{preview.text}
										</pre>
									</div>
								) : (
									<p className='text-sm 3xl:text-lg text-slate-500'>Натисніть «Перевірити», щоб побачити, який вигляд матиме файл.</p>
								)}
							</div>
						</div>
					</div>

					<div className='flex flex-wrap items-center justify-between gap-2'>
						<span />
						<div className='flex flex-wrap gap-2'>
							<Button onClick={runPreview} disabled={busy !== null}>
								{busy === 'preview' ? 'Перевіряю…' : 'Перевірити'}
							</Button>
							<Button onClick={close} disabled={busy === 'save'}>
								Скасувати
							</Button>
							<Button variant='primary' onClick={save} disabled={busy !== null}>
								{busy === 'save' ? 'Зберігаю…' : profileName ? 'Зберегти в профіль' : 'Застосувати'}
							</Button>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};
