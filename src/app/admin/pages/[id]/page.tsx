'use client';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import type { SitePage } from '@/types/site';

const EMPTY: SitePage = {
	id: 0,
	slug: '',
	title: '',
	content: '',
	metaTitle: '',
	metaDescription: '',
	status: true,
	showInMenu: true,
	sortOrder: 0,
	updatedAt: null,
};

const SHORTCODES = [
	['[contacts]', 'блок контактів'],
	['[requisites]', 'реквізити з кнопкою «Копіювати»'],
	['{company_name}', 'назва компанії'],
	['{phone}', 'телефон'],
	['{email}', 'email'],
	['{address}', 'адреса'],
	['{work_hours}', 'графік роботи'],
	['{min_order_sum}', 'мінімальна сума замовлення'],
	['{free_shipping_from}', 'безкоштовна доставка від'],
];

const AdminPageEdit = () => {
	const params = useParams<{ id: string }>();
	const router = useRouter();
	const isNew = params?.id === 'new';
	const { data, error: loadError } = useAdminData<SitePage>(isNew ? null : `/pages/${params?.id}`);

	const [form, setForm] = useState<SitePage | null>(isNew ? EMPTY : null);
	const [saved, setSaved] = useState(JSON.stringify(EMPTY));
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	useEffect(() => {
		if (data) {
			setForm(data);
			setSaved(JSON.stringify(data));
		}
	}, [data]);

	const isDirty = useMemo(() => form !== null && JSON.stringify(form) !== saved, [form, saved]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (!form) return <Spinner />;

	const set = <K extends keyof SitePage>(key: K, value: SitePage[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));

	const onSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setIsSaving(true);
		setMessage(null);
		try {
			const result = await adminFetch<{ id: number }>(isNew ? 'POST' : 'PUT', isNew ? '/pages' : `/pages/${form.id}`, form);
			if (isNew) {
				router.replace(`/admin/pages/${result.id}`);
				return;
			}
			const fresh = await adminFetch<SitePage>('GET', `/pages/${result.id}`);
			setForm(fresh);
			setSaved(JSON.stringify(fresh));
			setMessage({ kind: 'success', text: 'Сторінку збережено' });
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const onDelete = async () => {
		if (!window.confirm(`Видалити сторінку «${form.title}»?`)) return;
		try {
			await adminFetch('DELETE', `/pages/${form.id}`);
			router.push('/admin/pages');
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		}
	};

	return (
		<form onSubmit={onSubmit} className='grid gap-4 3xl:gap-6 max-w-6xl 3xl:max-w-[1600px]'>
			<PageHeader
				title={isNew ? 'Нова сторінка' : form.title || 'Сторінка'}
				actions={
					<>
						{!isNew && (
							<>
								<a href={`/${form.slug}`} target='_blank' rel='noreferrer' className='self-center text-sm 3xl:text-lg text-amber-700 underline'>
									Відкрити на сайті
								</a>
								<Button variant='danger' onClick={onDelete}>
									Видалити
								</Button>
							</>
						)}
						<Button type='submit' variant='primary' disabled={isSaving || !isDirty}>
							{isSaving ? 'Збереження…' : 'Зберегти'}
						</Button>
					</>
				}
			>
				<Link href='/admin/pages' className='text-sm 3xl:text-lg text-slate-500 hover:underline'>
					← Усі сторінки
				</Link>
			</PageHeader>

			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<div className='grid gap-4 lg:grid-cols-[1fr_320px] 3xl:grid-cols-[1fr_420px] items-start'>
				<div className='grid gap-4'>
					<Card>
						<div className='grid gap-3'>
							<Field label='Заголовок (H1)' htmlFor='title'>
								<input id='title' value={form.title} onChange={e => set('title', e.target.value)} className={inputClass} maxLength={255} required />
							</Field>
							<Field label='Адреса' hint='Латиницею через дефіс. Порожнє — згенерується із заголовка' htmlFor='slug'>
								<div className='flex items-center gap-1'>
									<span className='text-slate-500'>/</span>
									<input id='slug' value={form.slug} onChange={e => set('slug', e.target.value.toLowerCase())} className={inputClass} maxLength={100} placeholder='about' />
								</div>
							</Field>
							<Field label='Текст сторінки (HTML)' htmlFor='content'>
								<textarea id='content' value={form.content} onChange={e => set('content', e.target.value)} rows={18} className={`${inputClass} font-mono`} />
							</Field>
						</div>
					</Card>
					<Card title='SEO'>
						<div className='grid gap-3'>
							<Field label='Meta title' hint='Порожнє — заголовок сторінки' htmlFor='meta-title'>
								<input id='meta-title' value={form.metaTitle} onChange={e => set('metaTitle', e.target.value)} className={inputClass} maxLength={255} />
							</Field>
							<Field label='Meta description' hint='Порожнє — початок тексту сторінки' htmlFor='meta-description'>
								<textarea id='meta-description' value={form.metaDescription} onChange={e => set('metaDescription', e.target.value)} rows={3} className={inputClass} maxLength={500} />
							</Field>
						</div>
					</Card>
				</div>

				<div className='grid gap-4 lg:sticky lg:top-4'>
					<Card title='Публікація'>
						<div className='grid gap-3'>
							<Checkbox checked={form.status} onChange={value => set('status', value)} label='Сторінка опублікована' />
							<Checkbox checked={form.showInMenu} onChange={value => set('showInMenu', value)} label='Показувати в меню сайту' />
							<Field label='Порядок у меню' htmlFor='sort'>
								<input id='sort' type='number' value={form.sortOrder} onChange={e => set('sortOrder', Number(e.target.value))} className={inputClass} />
							</Field>
						</div>
					</Card>
					<Card title='Вставки в текст'>
						<ul className='grid gap-1 text-sm 3xl:text-lg'>
							{SHORTCODES.map(([code, label]) => (
								<li key={code}>
									<code className='rounded bg-slate-100 px-1'>{code}</code> — {label}
								</li>
							))}
						</ul>
						<p className='pt-2 text-xs 3xl:text-base text-slate-500'>Значення беруться з «Налаштувань сайту».</p>
					</Card>
				</div>
			</div>
		</form>
	);
};

export default AdminPageEdit;
