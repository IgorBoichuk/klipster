'use client';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { adminFetch, invalidateReference, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import type { AdminAttributeGroup } from '@/types/admin';

const EMPTY: AdminAttributeGroup = { id: null, name: '', sortOrder: 0, showOnSite: true };

const AdminAttributeGroupEdit = () => {
	const params = useParams<{ id: string }>();
	const router = useRouter();
	const isNew = params?.id === 'new';
	const { data, error: loadError } = useAdminData<AdminAttributeGroup>(isNew ? null : `/attribute-groups/${params?.id}`);

	const [form, setForm] = useState<AdminAttributeGroup | null>(isNew ? EMPTY : null);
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

	const set = <K extends keyof AdminAttributeGroup>(key: K, value: AdminAttributeGroup[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));

	const onSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setIsSaving(true);
		setMessage(null);
		try {
			const result = await adminFetch<{ id: number }>(isNew ? 'POST' : 'PUT', isNew ? '/attribute-groups' : `/attribute-groups/${form.id}`, form);
			invalidateReference();
			if (isNew) {
				router.replace(`/admin/attributes/groups/${result.id}`);
				return;
			}
			setSaved(JSON.stringify(form));
			setMessage({ kind: 'success', text: 'Групу збережено' });
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const onDelete = async () => {
		if (!window.confirm(`Видалити групу «${form.name}»?`)) return;
		try {
			await adminFetch('DELETE', `/attribute-groups/${form.id}`);
			invalidateReference();
			router.push('/admin/attributes/groups');
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		}
	};

	const canDelete = !isNew && !form.isDefault && !form.attributeCount;

	return (
		<form onSubmit={onSubmit} className='grid gap-4 max-w-3xl 3xl:max-w-5xl'>
			<PageHeader
				title={isNew ? 'Нова група характеристик' : form.name || 'Група'}
				actions={
					<>
						{!isNew && (
							<Button
								variant='danger'
								onClick={onDelete}
								disabled={!canDelete}
								title={canDelete ? undefined : form.isDefault ? 'Службова група' : 'Спершу перенесіть або видаліть характеристики групи'}
							>
								Видалити
							</Button>
						)}
						<Button type='submit' variant='primary' disabled={isSaving || !isDirty}>
							{isSaving ? 'Збереження…' : 'Зберегти'}
						</Button>
					</>
				}
			>
				<Link href='/admin/attributes/groups' className='text-sm 3xl:text-lg text-slate-500 hover:underline'>
					← Усі групи
				</Link>
			</PageHeader>

			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field label='Назва групи' hint='Від 1 до 64 символів' htmlFor='name' className='md:col-span-2'>
						<input id='name' value={form.name} onChange={e => set('name', e.target.value)} className={inputClass} maxLength={64} required />
					</Field>
					<Field label='Порядок сортування' hint='Порядок груп у характеристиках товару' htmlFor='sort'>
						<input id='sort' type='number' value={form.sortOrder} onChange={e => set('sortOrder', Number(e.target.value))} className={inputClass} />
					</Field>
					<div className='md:col-span-2'>
						<Checkbox
							checked={form.showOnSite}
							onChange={value => set('showOnSite', value)}
							label='Показувати характеристики групи на сайті (без галки — службові, видно лише в адмінці)'
						/>
					</div>
				</div>
				{!isNew && (
					<p className='pt-3 text-sm 3xl:text-lg text-slate-500'>
						Характеристик у групі:{' '}
						<Link href={`/admin/attributes?group=${form.id}`} className='text-amber-700 hover:underline'>
							{form.attributeCount ?? 0}
						</Link>
					</p>
				)}
			</Card>
		</form>
	);
};

export default AdminAttributeGroupEdit;
