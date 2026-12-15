'use client';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, Field, inputClass } from '@/shared/admin/ui';

const AdminLogin = () => {
	const searchParams = useSearchParams();
	const [login, setLogin] = useState('');
	const [password, setPassword] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setIsSubmitting(true);
		setError(null);
		try {
			const response = await fetch('/api/admin/login', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ login, password }),
			});
			const data = await response.json().catch(() => null);
			if (!response.ok) throw new Error(data?.error ?? 'Не вдалося увійти');
			if (data?.mustChangePassword) {
				window.location.href = '/admin/account';
				return;
			}
			// Повертаємось лише на сторінки адмінки, щоб посилання не могло перекинути на чужий сайт
			const next = searchParams?.get('next') ?? '';
			window.location.href = next.startsWith('/admin') && !next.startsWith('//') ? next : '/admin/products';
		} catch (err) {
			setError((err as Error).message);
			setIsSubmitting(false);
		}
	};

	return (
		<form onSubmit={submit} className='w-full max-w-sm 3xl:max-w-lg grid gap-4 rounded-2xl bg-white p-6 3xl:p-10 shadow font-[system-ui,sans-serif]'>
			<h1 className='text-xl 3xl:text-3xl font-semibold'>Вхід в адмінку</h1>
			{error && <Alert>{error}</Alert>}
			<Field label='Логін' htmlFor='login'>
				<input id='login' autoComplete='username' value={login} onChange={e => setLogin(e.target.value)} className={inputClass} required autoFocus />
			</Field>
			<Field label='Пароль' htmlFor='password'>
				<input
					id='password'
					type='password'
					autoComplete='current-password'
					value={password}
					onChange={e => setPassword(e.target.value)}
					className={inputClass}
					required
				/>
			</Field>
			<Button type='submit' variant='primary' disabled={isSubmitting}>
				{isSubmitting ? 'Вхід…' : 'Увійти'}
			</Button>
		</form>
	);
};

export default AdminLogin;
