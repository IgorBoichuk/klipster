'use client';
import { useState, type FormEvent } from 'react';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner, StatusBadge } from '@/shared/admin/ui';
import type { AdminMe, AdminUser } from '@/types/admin';

interface UserForm {
	name: string;
	login: string;
	password: string;
	mustChangePassword: boolean;
}

const EMPTY: UserForm = { name: '', login: '', password: '', mustChangePassword: true };

const formatDate = (value: string | null) =>
	value ? new Date(value).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) : '—';

// Форма користувача: додавання (пароль обов'язковий) або редагування (пароль — лише якщо змінюємо)
const UserFormFields = ({ form, onChange, isNew }: { form: UserForm; onChange: (form: UserForm) => void; isNew: boolean }) => (
	<div className='grid gap-3 md:grid-cols-3'>
		<Field label="Ім'я *" htmlFor={isNew ? 'new-name' : undefined}>
			<input id={isNew ? 'new-name' : undefined} value={form.name} onChange={e => onChange({ ...form, name: e.target.value })} className={inputClass} maxLength={100} />
		</Field>
		<Field label='Логін *' htmlFor={isNew ? 'new-login' : undefined}>
			<input id={isNew ? 'new-login' : undefined} value={form.login} onChange={e => onChange({ ...form, login: e.target.value })} className={inputClass} maxLength={50} autoComplete='off' />
		</Field>
		<Field label={isNew ? 'Пароль *' : 'Новий пароль'} hint={isNew ? 'Не коротший за 8 символів' : 'Порожнє — не змінювати'} htmlFor={isNew ? 'new-password' : undefined}>
			<input
				id={isNew ? 'new-password' : undefined}
				type='password'
				value={form.password}
				onChange={e => onChange({ ...form, password: e.target.value })}
				className={inputClass}
				autoComplete='new-password'
			/>
		</Field>
		<div className='md:col-span-3'>
			<Checkbox
				checked={form.mustChangePassword}
				onChange={value => onChange({ ...form, mustChangePassword: value })}
				label='Вимагати зміну пароля при наступному вході'
			/>
		</div>
	</div>
);

const AdminUsers = () => {
	const { data: users, error, reload } = useAdminData<AdminUser[]>('/users');
	const { data: me } = useAdminData<AdminMe>('/me');
	const [newUser, setNewUser] = useState<UserForm>(EMPTY);
	const [editing, setEditing] = useState<{ id: number; form: UserForm } | null>(null);
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isBusy, setIsBusy] = useState(false);

	const run = async (action: () => Promise<unknown>, success: string) => {
		setIsBusy(true);
		setMessage(null);
		try {
			await action();
			setMessage({ kind: 'success', text: success });
			reload();
			return true;
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
			return false;
		} finally {
			setIsBusy(false);
		}
	};

	const create = async (event: FormEvent) => {
		event.preventDefault();
		if (await run(() => adminFetch('POST', '/users', newUser), `Користувача «${newUser.login}» додано`)) setNewUser(EMPTY);
	};

	const saveEdit = async () => {
		if (!editing) return;
		if (await run(() => adminFetch('PUT', `/users/${editing.id}`, editing.form), 'Збережено')) setEditing(null);
	};

	const remove = (user: AdminUser) => {
		if (window.confirm(`Видалити користувача «${user.name}» (${user.login})? Його сесії одразу завершаться.`)) {
			run(() => adminFetch('DELETE', `/users/${user.id}`), 'Користувача видалено');
		}
	};

	if (error) return <Alert>{error}</Alert>;
	if (!users) return <Spinner />;

	return (
		<div className='grid gap-4 3xl:gap-6 max-w-5xl 3xl:max-w-[1600px]'>
			<PageHeader title='Користувачі'>
				<p className='text-sm 3xl:text-lg text-slate-500'>Усі користувачі мають повний доступ до адмінки</p>
			</PageHeader>

			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<div className='overflow-x-auto rounded-xl border border-slate-200 bg-white'>
				<table className='w-full text-sm 3xl:text-lg'>
					<thead className='bg-slate-50 text-left text-slate-600'>
						<tr>
							<th className='px-3 py-2'>Ім&apos;я</th>
							<th className='px-2 py-2'>Логін</th>
							<th className='px-2 py-2'>Пароль</th>
							<th className='px-2 py-2'>Останній вхід</th>
							<th className='px-2 py-2' />
						</tr>
					</thead>
					<tbody>
						{users.map(user =>
							editing?.id === user.id ? (
								<tr key={user.id} className='border-t border-slate-100 bg-amber-50/50'>
									<td colSpan={5} className='px-3 py-3'>
										<UserFormFields form={editing.form} onChange={form => setEditing({ id: user.id, form })} isNew={false} />
										<div className='flex gap-2 pt-3'>
											<Button variant='primary' onClick={saveEdit} disabled={isBusy}>
												Зберегти
											</Button>
											<Button variant='ghost' onClick={() => setEditing(null)}>
												Скасувати
											</Button>
										</div>
									</td>
								</tr>
							) : (
								<tr key={user.id} className='border-t border-slate-100'>
									<td className='px-3 py-2 font-medium'>
										{user.name}
										{user.id === me?.id && <span className='pl-2 text-xs text-slate-500'>(це ви)</span>}
									</td>
									<td className='px-2 py-2'>{user.login}</td>
									<td className='px-2 py-2'>
										<StatusBadge on={!user.mustChangePassword} labels={['Задано', 'Треба змінити']} />
									</td>
									<td className='px-2 py-2 text-slate-600'>{formatDate(user.lastLoginAt)}</td>
									<td className='px-2 py-2 whitespace-nowrap text-right'>
										<Button
											variant='ghost'
											onClick={() =>
												setEditing({ id: user.id, form: { name: user.name, login: user.login, password: '', mustChangePassword: user.mustChangePassword } })
											}
										>
											Змінити
										</Button>
										{user.id !== me?.id && (
											<Button variant='ghost' className='text-red-700' onClick={() => remove(user)} disabled={isBusy}>
												Видалити
											</Button>
										)}
									</td>
								</tr>
							)
						)}
					</tbody>
				</table>
			</div>

			<form onSubmit={create} noValidate>
				<Card title='Додати користувача'>
					<UserFormFields form={newUser} onChange={setNewUser} isNew />
					<div className='pt-3'>
						<Button type='submit' variant='primary' disabled={isBusy || !newUser.name || !newUser.login || !newUser.password}>
							Додати
						</Button>
					</div>
				</Card>
			</form>
		</div>
	);
};

export default AdminUsers;
