'use client';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { adminFetch, useAdminData, useReference } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner, StatusBadge } from '@/shared/admin/ui';
import { HomeBanner } from '@/shared/HomeBanner';
import { cn } from '@/config';
import type { BannerAspect, BannerMobileAspect, HomeBanner as Banner, HomeBlock, HomeSettings, SectionColumns } from '@/types/home';

const BLOCK_NAMES: Record<HomeBlock, { name: string; hint: string }> = {
	banner: { name: 'Банер', hint: 'Карусель з фото над розділами' },
	sections: { name: 'Розділи каталогу', hint: 'Кореневі категорії плитками' },
	recommended: { name: 'Рекомендовані товари', hint: 'Популярні товари в наявності' },
	about: { name: 'Про компанію', hint: 'Опис магазину з фото' },
};

const ASPECTS: Array<{ value: BannerAspect; label: string }> = [
	{ value: '4:1', label: '4:1 — вузька смуга (1920×480)' },
	{ value: '3:1', label: '3:1 — стандарт (1920×640)' },
	{ value: '21:9', label: '21:9 — широкий (1920×823)' },
	{ value: '2:1', label: '2:1 — високий (1920×960)' },
	{ value: '16:9', label: '16:9 — як відео (1920×1080)' },
];

const MOBILE_ASPECTS: Array<{ value: BannerMobileAspect; label: string }> = [
	{ value: '1:1', label: '1:1 — квадрат (1080×1080)' },
	{ value: '4:5', label: '4:5 — вертикальний (1080×1350)' },
	{ value: '4:3', label: '4:3 (1080×810)' },
	{ value: '16:9', label: '16:9 (1080×608)' },
	{ value: '2:1', label: '2:1 — смуга (1080×540)' },
];

const COLUMN_FIELDS: Array<{ key: keyof SectionColumns; label: string }> = [
	{ key: 'mobile', label: 'Телефон' },
	{ key: 'tablet', label: 'Планшет (від 768 px)' },
	{ key: 'desktop', label: 'Комп’ютер (від 1024 px)' },
	{ key: 'wide', label: '2K (від 2560 px)' },
];

const IMAGE_ACCEPT = 'image/webp,image/jpeg,image/png,image/avif,image/gif';

const newBanner = (): Banner => ({
	id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()),
	enabled: true,
	image: '',
	imageMobile: '',
	alt: '',
	title: '',
	subtitle: '',
	buttonText: '',
	link: '',
	newTab: false,
	textPosition: 'left',
	textColor: 'light',
	overlay: 30,
	startsAt: '',
	endsAt: '',
});

const move = <T,>(list: T[], index: number, shift: number): T[] => {
	const target = index + shift;
	if (target < 0 || target >= list.length) return list;
	const next = [...list];
	const [item] = next.splice(index, 1);
	next.splice(target, 0, item);
	return next;
};

const uploadImage = async (file: File): Promise<string> => {
	const query = new URLSearchParams({ name: file.name, folder: 'banners' });
	const response = await fetch(`/api/admin/images?${query}`, {
		method: 'POST',
		headers: { 'content-type': 'application/octet-stream' },
		body: file,
		cache: 'no-store',
	});
	const data = await response.json().catch(() => null);
	if (!response.ok) throw new Error(data?.error ?? `Помилка ${response.status}`);
	return data.path as string;
};

const MoveButtons = ({ index, total, onMove, label }: { index: number; total: number; onMove: (shift: number) => void; label: string }) => (
	<div className='flex gap-1'>
		<Button variant='ghost' className='px-2' onClick={() => onMove(-1)} disabled={index === 0} aria-label={`${label}: вище`} title='Вище'>
			↑
		</Button>
		<Button variant='ghost' className='px-2' onClick={() => onMove(1)} disabled={index === total - 1} aria-label={`${label}: нижче`} title='Нижче'>
			↓
		</Button>
	</div>
);

/** Поле фото: прев’ю, завантаження з комп’ютера, ручне посилання */
const ImageField = ({
	id,
	label,
	hint,
	value,
	onChange,
	required,
	aspect,
}: {
	id: string;
	label: string;
	hint: ReactNode;
	value: string;
	onChange: (value: string) => void;
	required?: boolean;
	aspect: string;
}) => {
	const [isUploading, setIsUploading] = useState(false);
	const [error, setError] = useState('');
	const input = useRef<HTMLInputElement>(null);

	const onFile = async (file: File | undefined) => {
		if (!file) return;
		setIsUploading(true);
		setError('');
		try {
			onChange(await uploadImage(file));
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setIsUploading(false);
			if (input.current) input.current.value = '';
		}
	};

	return (
		<Field label={required ? `${label} *` : label} hint={hint} htmlFor={id}>
			<div className='grid gap-2'>
				<div
					className='relative w-full max-w-md overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50'
					style={{ aspectRatio: aspect.replace(':', '/') }}
				>
					{value ? (
						// eslint-disable-next-line @next/next/no-img-element
						<img src={value} alt='' className='absolute inset-0 h-full w-full object-cover' />
					) : (
						<span className='absolute inset-0 flex items-center justify-center text-sm text-slate-400'>Фото не вибрано</span>
					)}
				</div>
				<div className='flex flex-wrap items-center gap-2'>
					<label className='inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm 3xl:text-lg hover:bg-slate-50'>
						{isUploading ? 'Завантаження…' : value ? 'Замінити фото' : 'Завантажити фото'}
						<input
							ref={input}
							type='file'
							accept={IMAGE_ACCEPT}
							className='sr-only'
							disabled={isUploading}
							onChange={event => onFile(event.target.files?.[0])}
						/>
					</label>
					{value && (
						<Button variant='ghost' onClick={() => onChange('')}>
							Прибрати
						</Button>
					)}
				</div>
				<input
					id={id}
					value={value}
					onChange={event => onChange(event.target.value)}
					className={inputClass}
					placeholder='або посилання https://…'
					maxLength={500}
				/>
				{error && <p className='text-sm text-red-700'>{error}</p>}
			</div>
		</Field>
	);
};

const SlideEditor = ({
	banner,
	index,
	total,
	aspect,
	mobileAspect,
	onChange,
	onMove,
	onRemove,
}: {
	banner: Banner;
	index: number;
	total: number;
	aspect: BannerAspect;
	mobileAspect: BannerMobileAspect;
	onChange: (banner: Banner) => void;
	onMove: (shift: number) => void;
	onRemove: () => void;
}) => {
	const [open, setOpen] = useState(!banner.image);
	const set = <K extends keyof Banner>(key: K, value: Banner[K]) => onChange({ ...banner, [key]: value });
	const prefix = `banner-${banner.id}`;
	const schedule = [banner.startsAt && `з ${banner.startsAt}`, banner.endsAt && `до ${banner.endsAt}`].filter(Boolean).join(' ');

	return (
		<div className={cn('rounded-lg border', banner.enabled ? 'border-slate-200' : 'border-slate-200 bg-slate-50')}>
			<div className='flex flex-wrap items-center gap-3 p-3'>
				<div className='relative h-12 w-28 shrink-0 overflow-hidden rounded bg-slate-200'>
					{/* eslint-disable-next-line @next/next/no-img-element */}
					{banner.image && <img src={banner.image} alt='' className='absolute inset-0 h-full w-full object-cover' />}
				</div>
				<button type='button' onClick={() => setOpen(prev => !prev)} className='min-w-0 flex-1 text-left'>
					<p className='truncate text-sm 3xl:text-lg font-medium text-slate-800'>
						{index + 1}. {banner.title || banner.alt || 'Слайд без заголовка'}
					</p>
					<p className='truncate text-xs 3xl:text-base text-slate-500'>
						{banner.link || 'без посилання'}
						{schedule && ` · ${schedule}`}
					</p>
				</button>
				<StatusBadge on={banner.enabled} labels={['Показується', 'Вимкнено']} />
				<MoveButtons index={index} total={total} onMove={onMove} label={`Слайд ${index + 1}`} />
				<Button variant='ghost' onClick={() => setOpen(prev => !prev)}>
					{open ? 'Згорнути' : 'Змінити'}
				</Button>
				<Button variant='danger' onClick={onRemove}>
					Видалити
				</Button>
			</div>

			{open && (
				<div className='grid gap-4 border-t border-slate-200 p-3 3xl:p-5'>
					<Checkbox checked={banner.enabled} onChange={value => set('enabled', value)} label='Показувати цей слайд' />
					<div className='grid gap-4 md:grid-cols-2'>
						<ImageField
							id={`${prefix}-image`}
							label='Фото'
							required
							aspect={aspect}
							value={banner.image}
							onChange={value => set('image', value)}
							hint={`Обов’язкове. Пропорція ${aspect}, ширина від 1920 px; WebP або JPEG до 15 МБ. Головне — по центру: краї можуть обрізатись.`}
						/>
						<ImageField
							id={`${prefix}-mobile`}
							label='Фото для телефона'
							aspect={mobileAspect}
							value={banner.imageMobile}
							onChange={value => set('imageMobile', value)}
							hint={`Необов’язкове. Пропорція ${mobileAspect}, ширина від 1080 px. Без нього на телефоні — основне фото.`}
						/>
					</div>
					<Field label='Опис фото (alt)' hint='Для Google і незрячих: що на фото. Без нього — заголовок' htmlFor={`${prefix}-alt`}>
						<input id={`${prefix}-alt`} value={banner.alt} onChange={e => set('alt', e.target.value)} className={inputClass} maxLength={200} />
					</Field>
					<div className='grid gap-3 md:grid-cols-2'>
						<Field label='Заголовок на банері' hint='Необов’язковий. Порожньо — лише фото' htmlFor={`${prefix}-title`}>
							<input
								id={`${prefix}-title`}
								value={banner.title}
								onChange={e => set('title', e.target.value)}
								className={inputClass}
								maxLength={120}
							/>
						</Field>
						<Field label='Підзаголовок' htmlFor={`${prefix}-subtitle`}>
							<input
								id={`${prefix}-subtitle`}
								value={banner.subtitle}
								onChange={e => set('subtitle', e.target.value)}
								className={inputClass}
								maxLength={300}
							/>
						</Field>
						<Field label='Посилання' hint='Сторінка сайту (/categories?section=…, /product/…) або https://…' htmlFor={`${prefix}-link`}>
							<input
								id={`${prefix}-link`}
								value={banner.link}
								onChange={e => set('link', e.target.value)}
								className={inputClass}
								maxLength={500}
								placeholder='/categories'
							/>
						</Field>
						<Field label='Текст кнопки' hint='Без кнопки за посиланням веде весь банер' htmlFor={`${prefix}-button`}>
							<input
								id={`${prefix}-button`}
								value={banner.buttonText}
								onChange={e => set('buttonText', e.target.value)}
								className={inputClass}
								maxLength={40}
								placeholder='Перейти до каталогу'
							/>
						</Field>
					</div>
					<Checkbox checked={banner.newTab} onChange={value => set('newTab', value)} label='Відкривати посилання в новій вкладці' />
					<div className='grid gap-3 md:grid-cols-3'>
						<Field label='Розташування тексту' htmlFor={`${prefix}-position`}>
							<select
								id={`${prefix}-position`}
								value={banner.textPosition}
								onChange={e => set('textPosition', e.target.value as Banner['textPosition'])}
								className={inputClass}
							>
								<option value='left'>Ліворуч</option>
								<option value='center'>По центру</option>
								<option value='right'>Праворуч</option>
							</select>
						</Field>
						<Field label='Колір тексту' htmlFor={`${prefix}-color`}>
							<select
								id={`${prefix}-color`}
								value={banner.textColor}
								onChange={e => set('textColor', e.target.value as Banner['textColor'])}
								className={inputClass}
							>
								<option value='light'>Білий (для темного фото)</option>
								<option value='dark'>Темний (для світлого фото)</option>
							</select>
						</Field>
						<Field label={`Підкладка під текст: ${banner.overlay}%`} hint='Щоб текст читався на строкатому фото' htmlFor={`${prefix}-overlay`}>
							<input
								id={`${prefix}-overlay`}
								type='range'
								min={0}
								max={80}
								step={5}
								value={banner.overlay}
								onChange={e => set('overlay', Number(e.target.value))}
								className='w-full accent-amber-500'
							/>
						</Field>
						<Field label='Показувати з' hint='Порожньо — одразу' htmlFor={`${prefix}-starts`}>
							<input
								id={`${prefix}-starts`}
								type='date'
								value={banner.startsAt}
								onChange={e => set('startsAt', e.target.value)}
								className={inputClass}
							/>
						</Field>
						<Field label='Показувати до (включно)' hint='Порожньо — без обмеження. Для акцій' htmlFor={`${prefix}-ends`}>
							<input id={`${prefix}-ends`} type='date' value={banner.endsAt} onChange={e => set('endsAt', e.target.value)} className={inputClass} />
						</Field>
					</div>
				</div>
			)}
		</div>
	);
};

const AdminHome = () => {
	const { data, error: loadError } = useAdminData<HomeSettings>('/home');
	const { reference } = useReference();
	const [form, setForm] = useState<HomeSettings | null>(null);
	const [saved, setSaved] = useState('');
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const [aboutUploading, setAboutUploading] = useState(false);

	useEffect(() => {
		if (data) {
			setForm(data);
			setSaved(JSON.stringify(data));
		}
	}, [data]);

	const isDirty = useMemo(() => form !== null && JSON.stringify(form) !== saved, [form, saved]);

	// Кореневі розділи в порядку показу на головній: спершу збережений порядок, далі решта — як у каталозі
	const sections = useMemo(() => {
		const roots = (reference?.categories ?? []).filter(category => category.level === 0);
		const order = form?.sectionOrder ?? [];
		const position = new Map(order.map((id, index) => [id, index]));
		return roots
			.map((category, index) => ({ category, rank: position.get(category.id) ?? order.length + index }))
			.sort((a, b) => a.rank - b.rank)
			.map(item => item.category);
	}, [reference, form?.sectionOrder]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (!form) return <Spinner />;

	const set = <K extends keyof HomeSettings>(key: K, value: HomeSettings[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));
	const setBanners = (update: (banners: Banner[]) => Banner[]) => setForm(prev => (prev ? { ...prev, banners: update(prev.banners) } : prev));

	const onSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setIsSaving(true);
		setMessage(null);
		try {
			const result = await adminFetch<HomeSettings>('PUT', '/home', form);
			setForm(result);
			setSaved(JSON.stringify(result));
			setMessage({ kind: 'success', text: 'Головну сторінку збережено' });
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const uploadAbout = async (file: File | undefined) => {
		if (!file) return;
		setAboutUploading(true);
		setMessage(null);
		try {
			set('aboutImage', await uploadImage(file));
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setAboutUploading(false);
		}
	};

	const previewBanners = form.banners.filter(banner => banner.enabled && banner.image);
	const bannerBlockOff = !form.blocks.find(block => block.key === 'banner')?.enabled;

	return (
		<form onSubmit={onSubmit} className='grid gap-4 3xl:gap-6 max-w-5xl 3xl:max-w-7xl'>
			<PageHeader
				title='Головна сторінка'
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
						<Button type='submit' variant='primary' disabled={isSaving || !isDirty}>
							{isSaving ? 'Збереження…' : 'Зберегти'}
						</Button>
					</>
				}
			>
				<Link href='/admin/pages' className='text-sm 3xl:text-lg text-slate-500 hover:underline'>
					← Усі сторінки
				</Link>
				<p className='text-sm 3xl:text-lg text-slate-500'>
					Блоки головної, банер-карусель, розділи каталогу й опис компанії. Title і description — у «Налаштування → Загальні».
				</p>
			</PageHeader>

			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Блоки сторінки'>
				<p className='pb-3 text-sm 3xl:text-lg text-slate-500'>Порядок зверху вниз; вимкнений блок на сайті не показується.</p>
				<ul className='divide-y divide-slate-100 rounded-lg border border-slate-200'>
					{form.blocks.map((block, index) => (
						<li key={block.key} className='flex flex-wrap items-center gap-3 px-3 py-2'>
							<Checkbox
								checked={block.enabled}
								onChange={enabled =>
									set(
										'blocks',
										form.blocks.map(item => (item.key === block.key ? { ...item, enabled } : item))
									)
								}
								label={<span className='font-medium'>{BLOCK_NAMES[block.key].name}</span>}
							/>
							<span className='flex-1 text-xs 3xl:text-base text-slate-500'>{BLOCK_NAMES[block.key].hint}</span>
							<MoveButtons
								index={index}
								total={form.blocks.length}
								onMove={shift => set('blocks', move(form.blocks, index, shift))}
								label={BLOCK_NAMES[block.key].name}
							/>
						</li>
					))}
				</ul>
			</Card>

			<Card
				title='Банер'
				actions={
					<Button variant='primary' onClick={() => setBanners(banners => [...banners, newBanner()])} disabled={form.banners.length >= 20}>
						+ Додати слайд
					</Button>
				}
			>
				<div className='grid gap-4'>
					{bannerBlockOff && <Alert kind='info'>Блок «Банер» вимкнений у «Блоках сторінки» — на сайті його не видно.</Alert>}
					<div className='grid gap-3 md:grid-cols-2 lg:grid-cols-4'>
						<Field label='Пропорція на комп’ютері' htmlFor='bannerAspect'>
							<select
								id='bannerAspect'
								value={form.bannerAspect}
								onChange={e => set('bannerAspect', e.target.value as BannerAspect)}
								className={inputClass}
							>
								{ASPECTS.map(item => (
									<option key={item.value} value={item.value}>
										{item.label}
									</option>
								))}
							</select>
						</Field>
						<Field label='Пропорція на телефоні' htmlFor='bannerMobileAspect'>
							<select
								id='bannerMobileAspect'
								value={form.bannerMobileAspect}
								onChange={e => set('bannerMobileAspect', e.target.value as BannerMobileAspect)}
								className={inputClass}
							>
								{MOBILE_ASPECTS.map(item => (
									<option key={item.value} value={item.value}>
										{item.label}
									</option>
								))}
							</select>
						</Field>
						<Field label='Зміна слайдів, секунд' hint='Від 2 до 30' htmlFor='bannerInterval'>
							<input
								id='bannerInterval'
								type='number'
								min={2}
								max={30}
								value={form.bannerInterval}
								onChange={e => set('bannerInterval', Number(e.target.value))}
								className={inputClass}
								disabled={!form.bannerAutoplay}
							/>
						</Field>
						<div className='flex items-end pb-2'>
							<Checkbox checked={form.bannerAutoplay} onChange={value => set('bannerAutoplay', value)} label='Автопрокрутка' />
						</div>
					</div>
					<p className='text-xs 3xl:text-base text-slate-500'>
						Під курсором і для відвідувачів із вимкненою анімацією автопрокрутка зупиняється. Гортати можна стрілками, крапками, свайпом і клавішами ←
						→.
					</p>

					{form.banners.length === 0 ? (
						<p className='rounded-lg border border-dashed border-slate-300 py-8 text-center text-sm 3xl:text-lg text-slate-500'>
							Слайдів ще немає. Натисніть «Додати слайд» і завантажте фото — без слайдів банер не показується.
						</p>
					) : (
						<div className='grid gap-3'>
							{form.banners.map((banner, index) => (
								<SlideEditor
									key={banner.id}
									banner={banner}
									index={index}
									total={form.banners.length}
									aspect={form.bannerAspect}
									mobileAspect={form.bannerMobileAspect}
									onChange={next => setBanners(banners => banners.map(item => (item.id === banner.id ? next : item)))}
									onMove={shift => setBanners(banners => move(banners, index, shift))}
									onRemove={() => {
										if (window.confirm(`Видалити слайд ${index + 1}?`)) setBanners(banners => banners.filter(item => item.id !== banner.id));
									}}
								/>
							))}
						</div>
					)}

					{previewBanners.length > 0 && (
						<div className='grid gap-1'>
							<p className='text-sm 3xl:text-lg font-medium text-slate-700'>Попередній перегляд</p>
							<p className='text-xs 3xl:text-base text-slate-500'>
								Приблизно: розмір тексту на сайті залежить від ширини екрана. Розклад показу тут не враховується.
							</p>
							<HomeBanner
								banners={previewBanners}
								autoplay={form.bannerAutoplay}
								interval={Math.min(30, Math.max(2, form.bannerInterval || 6))}
								aspect={form.bannerAspect}
								mobileAspect={form.bannerMobileAspect}
							/>
						</div>
					)}
				</div>
			</Card>

			<Card title='Розділи каталогу'>
				<div className='grid gap-4'>
					<div className='grid gap-3 md:grid-cols-2'>
						<Field label='Заголовок блоку' hint='Порожньо — без заголовка' htmlFor='sectionsTitle'>
							<input
								id='sectionsTitle'
								value={form.sectionsTitle}
								onChange={e => set('sectionsTitle', e.target.value)}
								className={inputClass}
								maxLength={100}
							/>
						</Field>
						<div className='flex items-end pb-2'>
							<Checkbox checked={form.sectionsShowCount} onChange={value => set('sectionsShowCount', value)} label='Показувати кількість товарів' />
						</div>
					</div>
					<div>
						<p className='pb-2 text-sm 3xl:text-lg font-medium text-slate-700'>Розділів у ряд</p>
						<div className='grid gap-3 grid-cols-2 lg:grid-cols-4'>
							{COLUMN_FIELDS.map(field => (
								<Field key={field.key} label={field.label} htmlFor={`cols-${field.key}`}>
									<select
										id={`cols-${field.key}`}
										value={form.sectionsColumns[field.key]}
										onChange={e => set('sectionsColumns', { ...form.sectionsColumns, [field.key]: Number(e.target.value) })}
										className={inputClass}
									>
										{[1, 2, 3, 4, 5, 6, 7, 8].map(count => (
											<option key={count} value={count}>
												{count}
											</option>
										))}
									</select>
								</Field>
							))}
						</div>
					</div>
					<div>
						<p className='pb-2 text-sm 3xl:text-lg font-medium text-slate-700'>Які розділи показувати і в якому порядку</p>
						{!reference ? (
							<Spinner text='Завантаження розділів…' />
						) : (
							<ul className='divide-y divide-slate-100 rounded-lg border border-slate-200'>
								{sections.map((category, index) => {
									const shown = !form.hiddenSections.includes(category.id);
									return (
										<li key={category.id} className='flex flex-wrap items-center gap-3 px-3 py-2'>
											<Checkbox
												checked={shown}
												onChange={value =>
													set('hiddenSections', value ? form.hiddenSections.filter(id => id !== category.id) : [...form.hiddenSections, category.id])
												}
												label={<span className={cn(!shown && 'text-slate-400 line-through')}>{category.name}</span>}
											/>
											<span className='flex-1 text-xs 3xl:text-base text-slate-500'>
												{category.productCount} товарів{!category.status && ' · вимкнений у каталозі'}
											</span>
											<MoveButtons
												index={index}
												total={sections.length}
												onMove={shift =>
													set(
														'sectionOrder',
														move(
															sections.map(item => item.id),
															index,
															shift
														)
													)
												}
												label={category.name}
											/>
										</li>
									);
								})}
							</ul>
						)}
						<p className='pt-2 text-xs 3xl:text-base text-slate-500'>
							Нові розділи з’являються в кінці списку. Вимкнені в каталозі на сайті не показуються в будь-якому разі.
						</p>
					</div>
				</div>
			</Card>

			<Card title='Рекомендовані товари'>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field label='Заголовок блоку' hint='Порожньо — без заголовка' htmlFor='recommendedTitle'>
						<input
							id='recommendedTitle'
							value={form.recommendedTitle}
							onChange={e => set('recommendedTitle', e.target.value)}
							className={inputClass}
							maxLength={100}
						/>
					</Field>
					<Field label='Кількість товарів' hint='Від 1 до 24' htmlFor='recommendedCount'>
						<input
							id='recommendedCount'
							type='number'
							min={1}
							max={24}
							value={form.recommendedCount}
							onChange={e => set('recommendedCount', Number(e.target.value))}
							className={inputClass}
						/>
					</Field>
				</div>
			</Card>

			<Card title='Про компанію'>
				<div className='grid gap-4'>
					<Field label='Заголовок блоку' hint='Необов’язковий' htmlFor='aboutTitle'>
						<input
							id='aboutTitle'
							value={form.aboutTitle}
							onChange={e => set('aboutTitle', e.target.value)}
							className={inputClass}
							maxLength={100}
							placeholder='Про нас'
						/>
					</Field>
					<Field label='Опис (HTML)' hint='Абзаци — у <p>…</p>; можна <strong>, <a>, списки. Порожньо — блок не показується' htmlFor='aboutHtml'>
						<textarea
							id='aboutHtml'
							value={form.aboutHtml}
							onChange={e => set('aboutHtml', e.target.value)}
							rows={10}
							className={`${inputClass} font-mono`}
						/>
					</Field>
					<Field label='Фото біля опису' hint='Без фото — стандартне зображення. Горизонтальне, ширина від 1200 px' htmlFor='aboutImage'>
						<div className='flex flex-wrap items-center gap-3'>
							<div className='relative h-24 w-40 overflow-hidden rounded-lg bg-slate-100'>
								{/* eslint-disable-next-line @next/next/no-img-element */}
								<img src={form.aboutImage || '/images/car.jpg'} alt='' className='absolute inset-0 h-full w-full object-cover' />
							</div>
							<label className='inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm 3xl:text-lg hover:bg-slate-50'>
								{aboutUploading ? 'Завантаження…' : 'Завантажити фото'}
								<input
									type='file'
									accept={IMAGE_ACCEPT}
									className='sr-only'
									disabled={aboutUploading}
									onChange={event => {
										uploadAbout(event.target.files?.[0]);
										event.target.value = '';
									}}
								/>
							</label>
							{form.aboutImage && (
								<Button variant='ghost' onClick={() => set('aboutImage', '')}>
									Стандартне фото
								</Button>
							)}
						</div>
					</Field>
				</div>
			</Card>
		</form>
	);
};

export default AdminHome;
