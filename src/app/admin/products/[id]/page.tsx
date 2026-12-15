'use client';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { adminFetch, invalidateReference, useAdminData, useReference } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import { CategoryPicker } from '@/shared/admin/CategoryPicker';
import { AttributesEditor } from '@/shared/admin/AttributesEditor';
import { ImagesEditor } from '@/shared/admin/ImagesEditor';
import type { AdminProduct } from '@/types/admin';

const EMPTY: AdminProduct = {
	id: null,
	name: '',
	model: '',
	sku: '',
	price: 0,
	quantity: 0,
	minimum: 1,
	subtract: true,
	stockStatusId: 5,
	status: true,
	sortOrder: 0,
	manufacturerId: 0,
	description: '',
	metaTitle: '',
	metaDescription: '',
	metaH1: '',
	indexable: true,
	imageAlt: '',
	keyword: '',
	categoryIds: [],
	mainCategoryId: null,
	attributes: [],
	image: '',
	images: [],
};

const AdminProductEdit = () => {
	const params = useParams<{ id: string }>();
	const router = useRouter();
	const isNew = params?.id === 'new';
	const { reference, error: referenceError } = useReference();
	const { data, error: loadError } = useAdminData<AdminProduct>(isNew ? null : `/products/${params?.id}`);

	const [form, setForm] = useState<AdminProduct | null>(isNew ? EMPTY : null);
	const [saved, setSaved] = useState<string>(JSON.stringify(EMPTY));
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const [showPreview, setShowPreview] = useState(false);

	useEffect(() => {
		if (data) {
			setForm(data);
			setSaved(JSON.stringify(data));
		}
	}, [data]);

	const isDirty = useMemo(() => form !== null && JSON.stringify(form) !== saved, [form, saved]);

	// Попередження, якщо закрити вкладку з незбереженими змінами
	useEffect(() => {
		if (!isDirty) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener('beforeunload', warn);
		return () => window.removeEventListener('beforeunload', warn);
	}, [isDirty]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (referenceError) return <Alert>{referenceError}</Alert>;
	if (!form || !reference) return <Spinner />;

	const set = <K extends keyof AdminProduct>(key: K, value: AdminProduct[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));

	const save = async (event: FormEvent) => {
		event.preventDefault();
		setIsSaving(true);
		setMessage(null);
		try {
			const payload = { ...form, images: form.images.filter(path => path.trim()) };
			if (isNew) {
				const { id } = await adminFetch<{ id: number }>('POST', '/products', payload);
				setSaved(JSON.stringify(form)); // щоб не спрацювало попередження при переході
				invalidateReference();
				router.replace(`/admin/products/${id}`);
				return;
			}
			await adminFetch('PUT', `/products/${form.id}`, payload);
			const fresh = await adminFetch<AdminProduct>('GET', `/products/${form.id}`);
			setForm(fresh);
			setSaved(JSON.stringify(fresh));
			if (form.attributes.some(item => !item.attributeId)) invalidateReference();
			setMessage({ kind: 'success', text: 'Збережено' });
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const remove = async () => {
		if (!form.id || !window.confirm(`Видалити товар «${form.name}» назавжди?`)) return;
		try {
			await adminFetch('DELETE', `/products/${form.id}`);
			setSaved(JSON.stringify(form));
			router.push('/admin/products');
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		}
	};

	return (
		<form onSubmit={save} noValidate className='grid gap-4 3xl:gap-6 max-w-6xl 3xl:max-w-[1800px]'>
			<PageHeader
				title={isNew ? 'Новий товар' : form.name || 'Товар'}
				actions={
					<>
						{form.url && form.status && (
							<a href={form.url} target='_blank' rel='noreferrer' className='self-center text-sm 3xl:text-lg text-amber-700 underline'>
								Відкрити на сайті ↗
							</a>
						)}
						<Link href='/admin/products' className='self-center text-sm 3xl:text-lg text-slate-600 underline'>
							← До списку
						</Link>
					</>
				}
			>
				{!isNew && <p className='text-sm text-slate-500'>id {form.id}</p>}
			</PageHeader>

			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<div className='grid gap-4 3xl:gap-6 lg:grid-cols-[1fr_360px] 3xl:grid-cols-[1fr_520px] items-start'>
				<div className='grid gap-4 3xl:gap-6'>
					<Card title='Основне'>
						<div className='grid gap-3 md:grid-cols-2'>
							<Field label='Назва *' htmlFor='name' className='md:col-span-2'>
								<input id='name' value={form.name} onChange={e => set('name', e.target.value)} className={inputClass} maxLength={255} required />
							</Field>
							<Field label='Артикул' htmlFor='sku'>
								<input id='sku' value={form.sku} onChange={e => set('sku', e.target.value)} className={inputClass} maxLength={64} />
							</Field>
							<Field label='Модель / код' htmlFor='model'>
								<input id='model' value={form.model} onChange={e => set('model', e.target.value)} className={inputClass} maxLength={64} />
							</Field>
							<Field label='Виробник' htmlFor='manufacturer'>
								<select id='manufacturer' value={form.manufacturerId} onChange={e => set('manufacturerId', Number(e.target.value))} className={inputClass}>
									<option value={0}>—</option>
									{reference.manufacturers.map(item => (
										<option key={item.id} value={item.id}>{item.name}</option>
									))}
								</select>
							</Field>
							<Field label='Порядок сортування' htmlFor='sort'>
								<input id='sort' type='number' value={form.sortOrder} onChange={e => set('sortOrder', Number(e.target.value))} className={inputClass} />
							</Field>
						</div>
					</Card>

					<Card title='Характеристики'>
						<p className='pb-3 text-sm 3xl:text-lg text-slate-500'>
							Які з них показувати на сайті та які є фільтрами, налаштовується в категорії (Категорії → Характеристики).
						</p>
						<AttributesEditor attributes={reference.attributes} value={form.attributes} onChange={value => set('attributes', value)} />
					</Card>

					<Card
						title='Опис'
						actions={
							<Button variant='ghost' onClick={() => setShowPreview(prev => !prev)}>
								{showPreview ? 'Редагувати HTML' : 'Попередній перегляд'}
							</Button>
						}
					>
						{showPreview ? (
							<div className='product-description min-h-40 rounded-lg border border-slate-200 p-3' dangerouslySetInnerHTML={{ __html: form.description }} />
						) : (
							<textarea
								value={form.description}
								onChange={e => set('description', e.target.value)}
								rows={12}
								className={`${inputClass} font-mono`}
								aria-label='Опис (HTML)'
							/>
						)}
					</Card>

					<Card title='Фото'>
						<ImagesEditor
							baseUrl={reference.imageBaseUrl}
							image={form.image}
							images={form.images}
							onChange={(image, images) => setForm(prev => (prev ? { ...prev, image, images } : prev))}
							categoryId={form.mainCategoryId ?? form.categoryIds[0] ?? null}
						/>
					</Card>

					<Card title='SEO'>
						<div className='grid gap-3'>
							<Field label='SEO-адреса' hint='Латиницею через дефіс. Порожнє поле — згенерується з назви' htmlFor='keyword'>
								<input id='keyword' value={form.keyword} onChange={e => set('keyword', e.target.value.toLowerCase())} className={inputClass} placeholder='klipsa-bampera-123' />
							</Field>
							<Field label='Meta title' htmlFor='meta-title'>
								<input id='meta-title' value={form.metaTitle} onChange={e => set('metaTitle', e.target.value)} className={inputClass} maxLength={255} />
							</Field>
							<Field label='Meta description' htmlFor='meta-description'>
								<textarea id='meta-description' value={form.metaDescription} onChange={e => set('metaDescription', e.target.value)} className={inputClass} rows={3} maxLength={255} />
							</Field>
							<Field label='Заголовок H1' htmlFor='meta-h1'>
								<input id='meta-h1' value={form.metaH1} onChange={e => set('metaH1', e.target.value)} className={inputClass} maxLength={255} />
							</Field>
							<Field label='Alt фото' hint={`Порожнє — «${[form.name, reference.manufacturers.find(item => item.id === form.manufacturerId)?.name, form.sku].filter(Boolean).join(' ') || 'назва бренд артикул'}»`} htmlFor='image-alt'>
								<input id='image-alt' value={form.imageAlt} onChange={e => set('imageAlt', e.target.value)} className={inputClass} maxLength={255} />
							</Field>
							<Checkbox checked={form.indexable} onChange={value => set('indexable', value)} label='Індексувати пошуковими системами (без галки — noindex і немає в sitemap)' />
						</div>
					</Card>
				</div>

				<div className='grid gap-4 3xl:gap-6 lg:sticky lg:top-4'>
					<Card title='Ціна та наявність'>
						<div className='grid gap-3'>
							<Checkbox checked={form.status} onChange={value => set('status', value)} label='Товар увімкнено (показується на сайті)' />
							<div className='grid grid-cols-2 gap-3'>
								<Field label='Ціна, грн' htmlFor='price'>
									<input id='price' type='number' min={0} step='0.01' value={form.price} onChange={e => set('price', Number(e.target.value))} className={inputClass} />
								</Field>
								<Field label='Кількість' htmlFor='quantity'>
									<input id='quantity' type='number' value={form.quantity} onChange={e => set('quantity', Number(e.target.value))} className={inputClass} />
								</Field>
								<Field label='Мін. замовлення' htmlFor='minimum'>
									<input id='minimum' type='number' min={0} value={form.minimum} onChange={e => set('minimum', Number(e.target.value))} className={inputClass} />
								</Field>
								<Field label='Коли немає' htmlFor='stock-status'>
									<select id='stock-status' value={form.stockStatusId} onChange={e => set('stockStatusId', Number(e.target.value))} className={inputClass}>
										{reference.stockStatuses.map(item => (
											<option key={item.id} value={item.id}>{item.name}</option>
										))}
									</select>
								</Field>
							</div>
							<Checkbox checked={form.subtract} onChange={value => set('subtract', value)} label='Списувати зі складу при замовленні' />
						</div>
					</Card>

					<Card title='Категорії'>
						<CategoryPicker
							categories={reference.categories}
							selected={form.categoryIds}
							mainId={form.mainCategoryId}
							onChange={(categoryIds, mainCategoryId) => setForm(prev => (prev ? { ...prev, categoryIds, mainCategoryId } : prev))}
						/>
					</Card>
				</div>
			</div>

			<div className='sticky bottom-0 z-10 -mx-4 md:-mx-6 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white px-4 md:px-6 py-3'>
				<Button type='submit' variant='primary' disabled={isSaving}>
					{isSaving ? 'Збереження…' : isNew ? 'Створити товар' : 'Зберегти'}
				</Button>
				{isDirty && <span className='text-sm 3xl:text-lg text-amber-700'>Є незбережені зміни</span>}
				{!isNew && (
					<Button variant='danger' className='ml-auto' onClick={remove}>
						Видалити товар
					</Button>
				)}
			</div>
		</form>
	);
};

export default AdminProductEdit;
