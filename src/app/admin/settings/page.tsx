'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import type { SiteSettings } from '@/types/site';

const MAX_LOGO_BYTES = 2 * 1024 * 1024;

const readAsBase64 = (file: File) =>
	new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
		reader.onerror = () => reject(new Error('Не вдалося прочитати файл'));
		reader.readAsDataURL(file);
	});

type TextKey = { [K in keyof SiteSettings]: SiteSettings[K] extends string ? K : never }[keyof SiteSettings];

const AdminSettings = () => {
	const { data, error: loadError } = useAdminData<SiteSettings>('/settings');
	const [form, setForm] = useState<SiteSettings | null>(null);
	const [saved, setSaved] = useState('');
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const [uploading, setUploading] = useState<'logo' | 'favicon' | null>(null);

	useEffect(() => {
		if (data) {
			setForm(data);
			setSaved(JSON.stringify(data));
		}
	}, [data]);

	const isDirty = useMemo(() => form !== null && JSON.stringify(form) !== saved, [form, saved]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (!form) return <Spinner />;

	const set = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));

	const text = (key: TextKey, label: string, options: { hint?: string; placeholder?: string; maxLength?: number; className?: string } = {}) => (
		<Field label={label} hint={options.hint} htmlFor={key} className={options.className}>
			<input
				id={key}
				value={form[key] ?? ''}
				onChange={e => set(key, e.target.value)}
				className={inputClass}
				placeholder={options.placeholder}
				maxLength={options.maxLength ?? 255}
			/>
		</Field>
	);

	const upload = (key: 'logo' | 'favicon') => async (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = '';
		if (!file) return;
		if (file.size > MAX_LOGO_BYTES) {
			setMessage({ kind: 'error', text: 'Файл завеликий (максимум 2 МБ)' });
			return;
		}
		setUploading(key);
		setMessage(null);
		try {
			// .ico браузери інколи віддають без типу
			const type = file.type || (/\.ico$/i.test(file.name) ? 'image/x-icon' : '');
			const result = await adminFetch<{ url: string }>('POST', '/uploads', { name: file.name, type, data: await readAsBase64(file) });
			set(key, result.url);
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setUploading(null);
		}
	};

	const onSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setIsSaving(true);
		setMessage(null);
		try {
			const result = await adminFetch<SiteSettings>('PUT', '/settings', form);
			setForm(result);
			setSaved(JSON.stringify(result));
			setMessage({ kind: 'success', text: 'Налаштування збережено' });
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<form onSubmit={onSubmit} className='grid gap-4 3xl:gap-6 max-w-5xl 3xl:max-w-7xl'>
			<PageHeader
				title='Налаштування сайту'
				actions={
					<Button type='submit' variant='primary' disabled={isSaving || !isDirty}>
						{isSaving ? 'Збереження…' : 'Зберегти'}
					</Button>
				}
			>
				<p className='text-sm 3xl:text-lg text-slate-500'>Назва, логотип, контакти й реквізити, які показуються на сайті.</p>
			</PageHeader>

			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Компанія'>
				<div className='grid gap-3 md:grid-cols-2'>
					{text('companyName', 'Назва компанії', { maxLength: 100 })}
					{text('siteUrl', 'Адреса сайту', {
						placeholder: 'https://example.com',
						hint: 'Для canonical, sitemap.xml і Open Graph. Порожнє — визначається автоматично',
						maxLength: 200,
					})}
					<Field label='Логотип' hint='PNG, JPG, WEBP або SVG до 2 МБ. Без логотипу — стандартний' className='md:col-span-2'>
						<div className='flex flex-wrap items-center gap-3'>
							<div className='flex h-20 w-48 items-center justify-center rounded-lg bg-slate-800 p-2'>
								{/* eslint-disable-next-line @next/next/no-img-element */}
								<img src={form.logo ?? '/logo/logo.svg'} alt='Логотип' className='max-h-full max-w-full object-contain' />
							</div>
							<label className='inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm 3xl:text-lg hover:bg-slate-50'>
								{uploading === 'logo' ? 'Завантаження…' : 'Завантажити файл'}
								<input
									type='file'
									accept='image/png,image/jpeg,image/webp,image/avif,image/svg+xml,image/gif'
									className='sr-only'
									onChange={upload('logo')}
									disabled={uploading !== null}
								/>
							</label>
							{form.logo && (
								<Button variant='ghost' onClick={() => set('logo', null)}>
									Стандартний логотип
								</Button>
							)}
						</div>
					</Field>
					<Field
						label='Фавікон (іконка вкладки браузера)'
						hint='Квадратне зображення: SVG, PNG 512×512 або ICO, до 2 МБ. Без фавікона — стандартний'
						className='md:col-span-2'
					>
						<div className='flex flex-wrap items-center gap-3'>
							<div className='flex h-16 w-16 items-center justify-center rounded-lg border border-slate-200 bg-white p-2'>
								{/* eslint-disable-next-line @next/next/no-img-element */}
								<img src={form.favicon ?? '/favicon.svg'} alt='Фавікон' className='max-h-full max-w-full object-contain' />
							</div>
							<div className='flex h-8 items-center gap-2 rounded-t-lg border border-b-0 border-slate-200 bg-slate-100 px-3 text-xs 3xl:text-base text-slate-600'>
								{/* eslint-disable-next-line @next/next/no-img-element */}
								<img src={form.favicon ?? '/favicon.svg'} alt='' className='h-4 w-4 object-contain' />
								<span className='max-w-40 truncate'>{form.homeTitle || form.companyName}</span>
							</div>
							<label className='inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm 3xl:text-lg hover:bg-slate-50'>
								{uploading === 'favicon' ? 'Завантаження…' : 'Завантажити файл'}
								<input
									type='file'
									accept='image/svg+xml,image/png,image/x-icon,image/vnd.microsoft.icon,.ico,image/webp,image/gif'
									className='sr-only'
									onChange={upload('favicon')}
									disabled={uploading !== null}
								/>
							</label>
							{form.favicon && (
								<Button variant='ghost' onClick={() => set('favicon', null)}>
									Стандартний фавікон
								</Button>
							)}
						</div>
					</Field>
				</div>
			</Card>

			<Card
				title='Головна сторінка — SEO'
				actions={
					<Link href='/admin/pages/home' className='text-sm 3xl:text-lg text-amber-700 hover:underline'>
						Банер, розділи й опис компанії →
					</Link>
				}
			>
				<div className='grid gap-3'>
					{text('homeTitle', 'Meta title')}
					<Field label='Meta description' htmlFor='homeDescription'>
						<textarea
							id='homeDescription'
							value={form.homeDescription}
							onChange={e => set('homeDescription', e.target.value)}
							rows={3}
							className={inputClass}
							maxLength={500}
						/>
					</Field>
				</div>
			</Card>

			<Card title='Контакти'>
				<div className='grid gap-3 md:grid-cols-2'>
					{text('phone', 'Телефон', { placeholder: '+380…', maxLength: 32 })}
					{text('email', 'Email', { maxLength: 96 })}
					{text('viber', 'Viber (номер)', { placeholder: '+380…', maxLength: 64 })}
					{text('telegram', 'Telegram', { placeholder: '@username або https://t.me/…', maxLength: 200 })}
					{text('address', 'Адреса')}
					{text('workHours', 'Графік роботи', { placeholder: 'Пн–Пт 9:00–18:00' })}
				</div>
			</Card>

			<Card title='Оплата і замовлення'>
				<div className='grid gap-3 md:grid-cols-2'>
					{text('requisitesRecipient', 'Отримувач')}
					{text('requisitesIban', 'IBAN', { maxLength: 40 })}
					{text('requisitesTaxId', 'РНОКПП / ЄДРПОУ', { maxLength: 20 })}
					<div />
					<Field label='Мінімальна сума замовлення, грн' htmlFor='minOrderSum'>
						<input
							id='minOrderSum'
							type='number'
							min={0}
							value={form.minOrderSum}
							onChange={e => set('minOrderSum', Number(e.target.value))}
							className={inputClass}
						/>
					</Field>
					<Field label='Безкоштовна доставка від, грн' htmlFor='freeShippingFrom'>
						<input
							id='freeShippingFrom'
							type='number'
							min={0}
							value={form.freeShippingFrom}
							onChange={e => set('freeShippingFrom', Number(e.target.value))}
							className={inputClass}
						/>
					</Field>
				</div>
			</Card>

			<Card title='Перенесення зі старого магазину'>
				<div className='grid gap-3 md:grid-cols-2'>
					{text('imageBaseUrl', 'Папка фото старого магазину', {
						placeholder: 'https://old-shop.com/image/',
						hint: 'Звідки брати фото товарів, імпортованих зі старого OpenCart (шляхи на кшталт catalog/…). Порожньо — папка /image/ цього сайту',
						maxLength: 300,
					})}
					{text('oldShopDomains', 'Домени старого магазину', {
						placeholder: 'old-shop.com, www.old-shop.com',
						hint: 'Посилання на ці домени в описах товарів ведуть на відповідні сторінки цього сайту. Кілька — через кому',
						maxLength: 500,
					})}
				</div>
			</Card>
		</form>
	);
};

export default AdminSettings;
