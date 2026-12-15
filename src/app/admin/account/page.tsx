'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import type { AdminMe } from '@/types/admin';

// Мій профіль: ім'я, логін, пароль. При першому вході зміна пароля обов'язкова
const AdminAccount = () => {
	const { data: me, error: loadError } = useAdminData<AdminMe>('/me');
	const [name, setName] = useState('');
	const [login, setLogin] = useState('');
	const [currentPassword, setCurrentPassword] = useState('');
	const [newPassword, setNewPassword] = useState('');
	const [repeatPassword, setRepeatPassword] = useState('');
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	useEffect(() => {
		if (me) {
			setName(me.name);
			setLogin(me.login);
		}
	}, [me]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (!me) return <Spinner />;

	const forced = me.mustChangePassword;

	const save = async (event: FormEvent) => {
		event.preventDefault();
		setMessage(null);
		if (newPassword !== repeatPassword) {
			setMessage({ kind: 'error', text: 'Новий пароль і повтор не збігаються' });
			return;
		}
		setIsSaving(true);
		try {
			await adminFetch('PUT', '/me', { name, login, currentPassword, newPassword });
			if (forced) {
				// Пароль змінено — відкриваємо адмінку повністю
				window.location.href = '/admin/products';
				return;
			}
			setCurrentPassword('');
			setNewPassword('');
			setRepeatPassword('');
			setMessage({ kind: 'success', text: newPassword ? 'Збережено. Інші сесії цього користувача завершено.' : 'Збережено' });
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<form onSubmit={save} noValidate className='grid gap-4 max-w-xl 3xl:max-w-3xl'>
			<PageHeader title={forced ? 'Зміна пароля' : 'Мій профіль'} />
			{forced && (
				<Alert kind='info'>
					Це перший вхід. Задайте новий пароль (за бажанням — і свій логін та ім&apos;я). Після збереження вхід зі старим паролем
					перестане діяти, а решта адмінки стане доступною.
				</Alert>
			)}
			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Дані'>
				<div className='grid gap-3'>
					<Field label="Ім'я" htmlFor='name'>
						<input id='name' value={name} onChange={e => setName(e.target.value)} className={inputClass} maxLength={100} required />
					</Field>
					<Field label='Логін' hint='Латинські літери, цифри, крапка, дефіс, _ або @' htmlFor='login'>
						<input id='login' value={login} onChange={e => setLogin(e.target.value)} className={inputClass} maxLength={50} autoComplete='username' required />
					</Field>
				</div>
			</Card>

			<Card title='Пароль'>
				<div className='grid gap-3'>
					<Field label='Поточний пароль *' htmlFor='current-password'>
						<input
							id='current-password'
							type='password'
							value={currentPassword}
							onChange={e => setCurrentPassword(e.target.value)}
							className={inputClass}
							autoComplete='current-password'
							required
						/>
					</Field>
					<Field label={forced ? 'Новий пароль *' : 'Новий пароль'} hint={forced ? 'Не коротший за 8 символів' : 'Залиште порожнім, щоб не змінювати. Не коротший за 8 символів'} htmlFor='new-password'>
						<input id='new-password' type='password' value={newPassword} onChange={e => setNewPassword(e.target.value)} className={inputClass} autoComplete='new-password' />
					</Field>
					<Field label='Повторіть новий пароль' htmlFor='repeat-password'>
						<input id='repeat-password' type='password' value={repeatPassword} onChange={e => setRepeatPassword(e.target.value)} className={inputClass} autoComplete='new-password' />
					</Field>
				</div>
			</Card>

			<div>
				<Button type='submit' variant='primary' disabled={isSaving || !currentPassword || (forced && !newPassword)}>
					{isSaving ? 'Збереження…' : forced ? 'Змінити пароль і продовжити' : 'Зберегти'}
				</Button>
			</div>
		</form>
	);
};

export default AdminAccount;
