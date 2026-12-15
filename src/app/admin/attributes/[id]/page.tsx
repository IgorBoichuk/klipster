'use client';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { adminFetch, invalidateReference, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import { AttributeValuesCard } from '@/shared/admin/AttributeValuesCard';
import { AttributeMergeDialog } from '@/shared/admin/AttributeMergeDialog';
import type { AdminAttributeForm, AdminAttributeGroup } from '@/types/admin';

const EMPTY: AdminAttributeForm = { id: null, name: '', groupId: 0, sortOrder: 0 };

const AdminAttributeEdit = () => {
	const params = useParams<{ id: string }>();
	const router = useRouter();
	// Повідомлення після перенесення іншої характеристики в цю
	const notice = useSearchParams()?.get('notice') ?? null;
	const isNew = params?.id === 'new';
	const { data, error: loadError, reload } = useAdminData<AdminAttributeForm>(isNew ? null : `/attributes/${params?.id}`);
	const { data: groups } = useAdminData<AdminAttributeGroup[]>('/attribute-groups');

	const [form, setForm] = useState<AdminAttributeForm | null>(isNew ? EMPTY : null);
	const [saved, setSaved] = useState(JSON.stringify(EMPTY));
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const [isMerging, setIsMerging] = useState(false);

	useEffect(() => {
		if (data) {
			setForm(data);
			setSaved(JSON.stringify(data));
		}
	}, [data]);

	const isDirty = useMemo(() => form !== null && JSON.stringify(form) !== saved, [form, saved]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (!form) return <Spinner />;

	const set = <K extends keyof AdminAttributeForm>(key: K, value: AdminAttributeForm[K]) =>
		setForm(prev => (prev ? { ...prev, [key]: value } : prev));

	const onSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setIsSaving(true);
		setMessage(null);
		try {
			const result = await adminFetch<{ id: number }>(isNew ? 'POST' : 'PUT', isNew ? '/attributes' : `/attributes/${form.id}`, form);
			invalidateReference();
			if (isNew) {
				router.replace(`/admin/attributes/${result.id}`);
				return;
			}
			setSaved(JSON.stringify(form));
			setMessage({ kind: 'success', text: 'Характеристику збережено' });
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const onDelete = async () => {
		// Характеристику з товарів видаляємо лише з перенесенням значень в іншу
		if (form.productCount) {
			setIsMerging(true);
			return;
		}
		if (!window.confirm(`Видалити характеристику «${form.name}»?`)) return;
		try {
			await adminFetch('DELETE', `/attributes/${form.id}`);
			invalidateReference();
			router.push('/admin/attributes');
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		}
	};

	return (
		<>
			<form onSubmit={onSubmit} className='grid gap-4 max-w-3xl 3xl:max-w-5xl'>
				<PageHeader
					title={isNew ? 'Нова характеристика' : form.name || 'Характеристика'}
					actions={
						<>
							{!isNew && (
								<Button variant='danger' onClick={onDelete}>
									Видалити
								</Button>
							)}
							<Button type='submit' variant='primary' disabled={isSaving || !isDirty}>
								{isSaving ? 'Збереження…' : 'Зберегти'}
							</Button>
						</>
					}
				>
					<Link href='/admin/attributes' className='text-sm 3xl:text-lg text-slate-500 hover:underline'>
						← Усі характеристики
					</Link>
				</PageHeader>

				{notice && !message && <Alert kind='success'>{notice}</Alert>}
				{message && <Alert kind={message.kind}>{message.text}</Alert>}

				<Card>
					<div className='grid gap-3 md:grid-cols-2'>
						<Field label='Назва' hint='Від 1 до 64 символів' htmlFor='name' className='md:col-span-2'>
							<input id='name' value={form.name} onChange={e => set('name', e.target.value)} className={inputClass} maxLength={64} required />
						</Field>
						<Field label='Група' htmlFor='group'>
							<select id='group' value={form.groupId} onChange={e => set('groupId', Number(e.target.value))} className={inputClass} required>
								<option value={0} disabled>
									— Оберіть групу —
								</option>
								{groups?.map(item => (
									<option key={item.id} value={item.id ?? 0}>
										{item.name}
										{!item.showOnSite && ' (не показується на сайті)'}
									</option>
								))}
							</select>
						</Field>
						<Field label='Порядок сортування' htmlFor='sort'>
							<input id='sort' type='number' value={form.sortOrder} onChange={e => set('sortOrder', Number(e.target.value))} className={inputClass} />
						</Field>
					</div>
					{!isNew && (
						<p className='pt-3 text-sm 3xl:text-lg text-slate-500'>
							Використовується в товарах: {form.productCount ?? 0}.
							{Boolean(form.productCount) && ' Під час видалення її значення можна перенести в іншу характеристику.'}
						</p>
					)}
				</Card>

				{!isNew && form.id && <AttributeValuesCard attributeId={form.id} values={data?.values ?? []} onChanged={reload} />}
			</form>
			{isMerging && form.id && (
				<AttributeMergeDialog
					attributeId={form.id}
					name={form.name}
					productCount={form.productCount ?? 0}
					onClose={() => setIsMerging(false)}
					onMerged={(targetId, text) => {
						invalidateReference();
						router.replace(`/admin/attributes/${targetId}?notice=${encodeURIComponent(text)}`);
					}}
				/>
			)}
		</>
	);
};

export default AdminAttributeEdit;
