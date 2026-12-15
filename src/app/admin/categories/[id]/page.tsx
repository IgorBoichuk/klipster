'use client';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { adminFetch, invalidateReference, useAdminData, useReference } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import { CategorySelect } from '@/shared/admin/CategorySelect';
import { CategoryAttributesPanel } from '@/shared/admin/CategoryAttributesPanel';
import { cn } from '@/config';
import type { AdminCategoryForm } from '@/types/admin';

const EMPTY: AdminCategoryForm = {
	id: null,
	parentId: 0,
	name: '',
	status: true,
	sortOrder: 0,
	image: '',
	description: '',
	metaTitle: '',
	metaDescription: '',
	metaH1: '',
	indexable: true,
	keyword: '',
};

const AdminCategoryEdit = () => {
	const params = useParams<{ id: string }>();
	const searchParams = useSearchParams();
	const router = useRouter();
	const isNew = params?.id === 'new';
	const tab = !isNew && searchParams?.get('tab') === 'attributes' ? 'attributes' : 'main';

	const { reference, error: referenceError } = useReference();
	const { data, error: loadError } = useAdminData<AdminCategoryForm>(isNew ? null : `/categories/${params?.id}`);
	const [form, setForm] = useState<AdminCategoryForm | null>(isNew ? { ...EMPTY, parentId: Number(searchParams?.get('parent')) || 0 } : null);
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	useEffect(() => {
		if (data) setForm(data);
	}, [data]);

	// Категорію не можна вкласти в саму себе чи свою підкатегорію
	const excluded = useMemo(() => {
		const result = new Set<number>();
		if (!form?.id || !reference) return result;
		result.add(form.id);
		for (const category of reference.categories) if (result.has(category.parentId)) result.add(category.id);
		return result;
	}, [form?.id, reference]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (referenceError) return <Alert>{referenceError}</Alert>;
	if (!form || !reference) return <Spinner />;

	const set = <K extends keyof AdminCategoryForm>(key: K, value: AdminCategoryForm[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));
	const children = reference.categories.filter(category => category.parentId === form.id);

	const save = async (event: FormEvent) => {
		event.preventDefault();
		setIsSaving(true);
		setMessage(null);
		try {
			if (isNew) {
				const { id } = await adminFetch<{ id: number }>('POST', '/categories', form);
				invalidateReference();
				router.replace(`/admin/categories/${id}`);
				return;
			}
			await adminFetch('PUT', `/categories/${form.id}`, form);
			setForm(await adminFetch<AdminCategoryForm>('GET', `/categories/${form.id}`));
			invalidateReference();
			setMessage({ kind: 'success', text: 'Збережено' });
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const remove = async () => {
		if (!form.id || !window.confirm(`Видалити категорію «${form.name}»? Товари лишаться, але без цієї категорії.`)) return;
		try {
			await adminFetch('DELETE', `/categories/${form.id}`);
			invalidateReference();
			router.push('/admin/categories');
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		}
	};

	const tabClass = (active: boolean) =>
		cn('rounded-t-lg border-b-2 px-4 py-2 text-sm 3xl:text-lg font-medium', active ? 'border-amber-500 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800');

	return (
		<div className='grid gap-4 3xl:gap-6 max-w-6xl 3xl:max-w-[1800px]'>
			<PageHeader
				title={isNew ? 'Нова категорія' : form.name || 'Категорія'}
				actions={
					<Link href='/admin/categories' className='self-center text-sm 3xl:text-lg text-slate-600 underline'>
						← До списку
					</Link>
				}
			>
				{!isNew && <p className='text-sm text-slate-500'>id {form.id}</p>}
			</PageHeader>

			{!isNew && (
				<nav className='flex gap-1 border-b border-slate-200'>
					<Link href={`/admin/categories/${form.id}`} replace className={tabClass(tab === 'main')}>
						Основне
					</Link>
					<Link href={`/admin/categories/${form.id}?tab=attributes`} replace className={tabClass(tab === 'attributes')}>
						Характеристики
					</Link>
				</nav>
			)}

			{tab === 'attributes' && form.id ? (
				<CategoryAttributesPanel categoryId={form.id} />
			) : (
				<form onSubmit={save} noValidate className='grid gap-4 3xl:gap-6'>
					{message && <Alert kind={message.kind}>{message.text}</Alert>}
					<Card title='Основне'>
						<div className='grid gap-3 md:grid-cols-2'>
							<Field label='Назва *' htmlFor='name'>
								<input id='name' value={form.name} onChange={e => set('name', e.target.value)} className={inputClass} maxLength={255} required />
							</Field>
							<Field label='Батьківська категорія' htmlFor='parent'>
								<CategorySelect id='parent' categories={reference.categories} value={form.parentId} onChange={id => set('parentId', id)} emptyLabel='— Верхній рівень —' exclude={excluded} />
							</Field>
							<Field label='Порядок сортування' htmlFor='sort'>
								<input id='sort' type='number' value={form.sortOrder} onChange={e => set('sortOrder', Number(e.target.value))} className={inputClass} />
							</Field>
							<Field label='Зображення' hint={`Шлях від ${reference.imageBaseUrl}`} htmlFor='image'>
								<input id='image' value={form.image} onChange={e => set('image', e.target.value)} className={inputClass} placeholder='catalog/categories/clips.jpg' />
							</Field>
							<div className='md:col-span-2'>
								<Checkbox checked={form.status} onChange={value => set('status', value)} label='Категорію увімкнено (показується на сайті)' />
							</div>
						</div>
					</Card>

					<Card title='Опис'>
						<textarea value={form.description} onChange={e => set('description', e.target.value)} rows={6} className={`${inputClass} font-mono`} aria-label='Опис (HTML)' />
					</Card>

					<Card title='SEO'>
						<div className='grid gap-3 md:grid-cols-2'>
							<Field label='SEO-адреса' hint='Латиницею через дефіс. Порожнє поле — згенерується з назви' htmlFor='keyword'>
								<input id='keyword' value={form.keyword} onChange={e => set('keyword', e.target.value.toLowerCase())} className={inputClass} />
							</Field>
							<Field label='Заголовок H1' htmlFor='meta-h1'>
								<input id='meta-h1' value={form.metaH1} onChange={e => set('metaH1', e.target.value)} className={inputClass} maxLength={255} />
							</Field>
							<Field label='Meta title' htmlFor='meta-title'>
								<input id='meta-title' value={form.metaTitle} onChange={e => set('metaTitle', e.target.value)} className={inputClass} maxLength={255} />
							</Field>
							<Field label='Meta description' htmlFor='meta-description'>
								<input id='meta-description' value={form.metaDescription} onChange={e => set('metaDescription', e.target.value)} className={inputClass} maxLength={255} />
							</Field>
							<div className='md:col-span-2'>
								<Checkbox checked={form.indexable} onChange={value => set('indexable', value)} label='Індексувати пошуковими системами (без галки — noindex і немає в sitemap)' />
							</div>
						</div>
					</Card>

					{!isNew && (
						<Card title={`Підкатегорії (${children.length})`} actions={<Link href={`/admin/categories/new?parent=${form.id}`} className='text-sm 3xl:text-lg text-amber-700 underline'>+ Додати підкатегорію</Link>}>
							{children.length ? (
								<ul className='flex flex-wrap gap-2'>
									{children.map(child => (
										<li key={child.id}>
											<Link href={`/admin/categories/${child.id}`} className='inline-block rounded-full bg-slate-100 px-3 py-1 text-sm 3xl:text-lg hover:bg-amber-100'>
												{child.name} <span className='text-slate-400'>{child.branchCount}</span>
											</Link>
										</li>
									))}
								</ul>
							) : (
								<p className='text-sm text-slate-500'>Підкатегорій немає</p>
							)}
						</Card>
					)}

					<div className='sticky bottom-0 z-10 -mx-4 md:-mx-6 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white px-4 md:px-6 py-3'>
						<Button type='submit' variant='primary' disabled={isSaving}>
							{isSaving ? 'Збереження…' : isNew ? 'Створити категорію' : 'Зберегти'}
						</Button>
						{!isNew && (
							<Button variant='danger' className='ml-auto' onClick={remove} disabled={children.length > 0} title={children.length ? 'Спершу видаліть або перенесіть підкатегорії' : undefined}>
								Видалити категорію
							</Button>
						)}
					</div>
				</form>
			)}
		</div>
	);
};

export default AdminCategoryEdit;
