'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card, Field, inputClass } from '@/shared/admin/ui';

// Майстер установки магазину: перевірка сервера → база даних → магазин і адміністратор

interface ServerCheck {
	node: { version: string; ok: boolean; required: string };
	storage: { path: string; ok: boolean };
}

interface DbCheck {
	version: string;
	prefix: string;
	appPrefix: string;
	tables: string[];
	hasShop: boolean;
	adminUsers: number;
}

const EMPTY_DB = { host: 'localhost', port: '3306', database: '', user: '', password: '', prefix: 'ls_' };

const post = async <T,>(body: unknown): Promise<T> => {
	const response = await fetch('/api/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const data = await response.json().catch(() => ({}));
	if (!response.ok) throw new Error(data.error || `Помилка ${response.status}`);
	return data as T;
};

const Status = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
	<li className='flex items-start gap-2'>
		<span className={ok ? 'text-green-600' : 'text-red-600'}>{ok ? '✔' : '✖'}</span>
		<span>{children}</span>
	</li>
);

const InstallPage = () => {
	const [state, setState] = useState<{ installed: boolean; server: ServerCheck | null } | null>(null);
	const [db, setDb] = useState(EMPTY_DB);
	const [check, setCheck] = useState<DbCheck | null>(null);
	const [mode, setMode] = useState<'new' | 'existing'>('new');
	const [confirmWipe, setConfirmWipe] = useState(false);
	const [store, setStore] = useState({ storeName: '', email: '' });
	const [demo, setDemo] = useState(true);
	const [result, setResult] = useState<{ demo: { categories: number; products: number } | null; warning: string } | null>(null);
	const [admin, setAdmin] = useState({ name: 'Адміністратор', login: '', password: '', repeat: '' });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [done, setDone] = useState(false);

	useEffect(() => {
		fetch('/api/install')
			.then(response => response.json())
			.then(setState)
			.catch(() => setError('Не вдалося перевірити сервер'));
	}, []);

	const setDbField = (key: keyof typeof EMPTY_DB, value: string) => {
		setDb(current => ({ ...current, [key]: value }));
		setCheck(null); // інші доступи — перевіряємо заново
		setConfirmWipe(false);
	};

	const dbBody = { ...db, port: Number(db.port) || 3306 };

	const testConnection = async () => {
		setBusy(true);
		setError('');
		try {
			const result = await post<DbCheck>({ action: 'check', db: dbBody });
			setCheck(result);
			setMode(result.hasShop ? 'existing' : 'new');
			setConfirmWipe(false);
		} catch (cause) {
			setCheck(null);
			setError((cause as Error).message);
		} finally {
			setBusy(false);
		}
	};

	const existingAdmins = mode === 'existing' && (check?.adminUsers ?? 0) > 0;

	const install = async (event: FormEvent) => {
		event.preventDefault();
		setError('');
		if (!check) return setError('Спершу перевірте підключення до бази');
		if (mode === 'new' && check.tables.length && !confirmWipe) return setError('Підтвердьте видалення наявних таблиць');
		const adminFilled = Boolean(admin.login || admin.password);
		if ((!existingAdmins || adminFilled) && admin.password !== admin.repeat) return setError('Паролі адміністратора не збігаються');
		setBusy(true);
		try {
			const installed = await post<{ demo: { categories: number; products: number } | null; warning: string }>({
				action: 'install',
				db: dbBody,
				mode,
				confirmWipe,
				...store,
				demo: mode === 'new' && demo,
				admin: !existingAdmins || adminFilled ? { name: admin.name, login: admin.login, password: admin.password } : null,
			});
			setResult(installed);
			setDone(true);
		} catch (cause) {
			setError((cause as Error).message);
		} finally {
			setBusy(false);
		}
	};

	const serverOk = Boolean(state?.server?.node.ok && state.server.storage.ok);

	return (
		<main className='mx-auto grid max-w-2xl gap-4 px-4 py-10 text-slate-800'>
			<header className='flex flex-col items-center gap-3 pb-2 text-center'>
				{/* eslint-disable-next-line @next/next/no-img-element */}
				<img src='/logo/logo.svg' alt='' className='h-14 w-auto' />
				<h1 className='text-2xl font-semibold'>Установка магазину</h1>
			</header>

			{!state && !error && <p className='text-center text-slate-500'>Перевірка сервера…</p>}

			{(state?.installed || done) && (
				<Card title={done ? 'Магазин встановлено' : 'Магазин уже встановлено'}>
					<div className='grid gap-3 text-sm'>
						{done && <p>Таблиці створено, налаштування збережено. Увійдіть в адмінку, щоб додати товари, контакти й способи доставки.</p>}
						{result?.demo && (
							<p>
								Додано демонстраційний каталог: категорій — {result.demo.categories}, товарів — {result.demo.products}. Їх можна змінити або видалити
								в адмінці.
							</p>
						)}
						{result?.warning && <p className='rounded-lg bg-amber-50 p-3 text-amber-800'>{result.warning}</p>}
						{!done && <p>Щоб встановити заново, видаліть файл storage/config.json на сервері й перезапустіть сайт.</p>}
						<div className='flex flex-wrap gap-2'>
							{/* Повне перезавантаження: після установки сайт відкривається з іншим макетом */}
							{/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
							<a href='/admin/login' className='inline-flex rounded-lg bg-amber-400 px-4 py-2 font-medium hover:bg-amber-500'>
								Увійти в адмінку
							</a>
							{/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
							<a href='/' className='inline-flex rounded-lg border border-slate-300 bg-white px-4 py-2 hover:bg-slate-50'>
								Відкрити сайт
							</a>
						</div>
					</div>
				</Card>
			)}

			{state && !state.installed && !done && state.server && (
				<form onSubmit={install} className='grid gap-4'>
					<Card title='1. Сервер'>
						<ul className='grid gap-1 text-sm'>
							<Status ok={state.server.node.ok}>
								Node.js {state.server.node.version} (потрібно {state.server.node.required})
							</Status>
							<Status ok={state.server.storage.ok}>
								Запис у папку <code className='break-all'>{state.server.storage.path}</code>
								{!state.server.storage.ok && ' — надайте права на запис і оновіть сторінку'}
							</Status>
						</ul>
					</Card>

					<Card title='2. База даних'>
						<div className='grid gap-3 sm:grid-cols-2'>
							<Field label='Сервер бази' htmlFor='db-host' hint='Зазвичай localhost'>
								<input id='db-host' value={db.host} onChange={e => setDbField('host', e.target.value)} className={inputClass} required />
							</Field>
							<Field label='Порт' htmlFor='db-port'>
								<input id='db-port' value={db.port} onChange={e => setDbField('port', e.target.value)} className={inputClass} inputMode='numeric' />
							</Field>
							<Field label='Назва бази' htmlFor='db-name' hint='Базу створюють у панелі хостингу'>
								<input id='db-name' value={db.database} onChange={e => setDbField('database', e.target.value)} className={inputClass} required />
							</Field>
							<Field label='Приставка таблиць' htmlFor='db-prefix' hint='Типово ls_'>
								<input id='db-prefix' value={db.prefix} onChange={e => setDbField('prefix', e.target.value)} className={inputClass} />
							</Field>
							<Field label='Користувач бази' htmlFor='db-user'>
								<input
									id='db-user'
									value={db.user}
									onChange={e => setDbField('user', e.target.value)}
									className={inputClass}
									autoComplete='off'
									required
								/>
							</Field>
							<Field label='Пароль бази' htmlFor='db-password'>
								<input
									id='db-password'
									type='password'
									value={db.password}
									onChange={e => setDbField('password', e.target.value)}
									className={inputClass}
									autoComplete='new-password'
								/>
							</Field>
						</div>
						<div className='flex flex-wrap items-center gap-3 pt-3'>
							<Button onClick={testConnection} disabled={busy || !db.database || !db.user}>
								{busy && !check ? 'Перевірка…' : 'Перевірити підключення'}
							</Button>
							{check && <span className='text-sm text-green-700'>✔ Підключено ({check.version})</span>}
						</div>

						{check && !check.tables.length && (
							<p className='mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-800'>
								Таблиць з приставкою «{check.prefix}» у базі немає — буде створено нову базу магазину.
							</p>
						)}

						{check && check.tables.length > 0 && (
							<div className='mt-3 grid gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm'>
								<p>
									У базі вже є <b>{check.tables.length}</b> таблиць з приставкою «{check.prefix}»
									{check.hasShop ? ' — схоже, це встановлений магазин.' : '.'} Що зробити?
								</p>
								<label className={`flex items-start gap-2 ${check.hasShop ? '' : 'opacity-50'}`}>
									<input
										type='radio'
										name='mode'
										checked={mode === 'existing'}
										disabled={!check.hasShop}
										onChange={() => setMode('existing')}
										className='mt-1'
									/>
									<span>
										<b>Підключитися до наявної бази</b> — товари, категорії й замовлення залишаться
										{!check.hasShop && ' (недоступно: немає таблиць магазину)'}
									</span>
								</label>
								<label className='flex items-start gap-2'>
									<input type='radio' name='mode' checked={mode === 'new'} onChange={() => setMode('new')} className='mt-1' />
									<span>
										<b>Видалити наявні таблиці й створити нову базу</b> — усі дані в цих таблицях буде втрачено
									</span>
								</label>
								{mode === 'new' && (
									<>
										<details className='text-xs text-slate-600'>
											<summary className='cursor-pointer'>Які таблиці буде видалено</summary>
											<p className='mt-1 break-words'>{check.tables.join(', ')}</p>
										</details>
										<label className='flex items-start gap-2 font-medium text-red-700'>
											<input type='checkbox' checked={confirmWipe} onChange={e => setConfirmWipe(e.target.checked)} className='mt-1' />
											<span>Так, видалити ці таблиці разом з усіма даними</span>
										</label>
									</>
								)}
							</div>
						)}
					</Card>

					{check && (
						<Card title='3. Магазин і адміністратор'>
							<div className='grid gap-3 sm:grid-cols-2'>
								<Field label='Назва магазину' htmlFor='store-name' hint={mode === 'existing' ? 'Порожньо — залишити як є' : undefined}>
									<input
										id='store-name'
										value={store.storeName}
										onChange={e => setStore({ ...store, storeName: e.target.value })}
										className={inputClass}
										required={mode === 'new'}
										placeholder='Lite store'
									/>
								</Field>
								<Field label='Ел. пошта магазину' htmlFor='store-email' hint='Необов’язково'>
									<input
										id='store-email'
										type='email'
										value={store.email}
										onChange={e => setStore({ ...store, email: e.target.value })}
										className={inputClass}
									/>
								</Field>
							</div>
							{mode === 'new' && (
								<label className='mt-3 flex items-start gap-2 text-sm'>
									<input type='checkbox' checked={demo} onChange={e => setDemo(e.target.checked)} className='mt-1' />
									<span>
										<b>Додати демонстраційні товари</b> — 5 розділів по 5 категорій, 250 товарів з фото й фільтрами, щоб одразу побачити, як виглядає
										магазин. Їх можна видалити в адмінці
									</span>
								</label>
							)}
							{existingAdmins && (
								<p className='mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600'>
									В адмінці вже є користувачі ({check.adminUsers}) — входьте під своїм логіном. Заповніть поля нижче, лише якщо треба додати ще одного
									адміністратора.
								</p>
							)}
							<div className='grid gap-3 pt-3 sm:grid-cols-2'>
								<Field label="Ім'я адміністратора" htmlFor='admin-name'>
									<input id='admin-name' value={admin.name} onChange={e => setAdmin({ ...admin, name: e.target.value })} className={inputClass} />
								</Field>
								<Field label='Логін' htmlFor='admin-login' hint='Латиниця, цифри, . _ - @'>
									<input
										id='admin-login'
										value={admin.login}
										onChange={e => setAdmin({ ...admin, login: e.target.value })}
										className={inputClass}
										autoComplete='off'
										required={!existingAdmins}
									/>
								</Field>
								<Field label='Пароль' htmlFor='admin-password' hint='Щонайменше 8 символів'>
									<input
										id='admin-password'
										type='password'
										value={admin.password}
										onChange={e => setAdmin({ ...admin, password: e.target.value })}
										className={inputClass}
										autoComplete='new-password'
										required={!existingAdmins}
									/>
								</Field>
								<Field label='Пароль ще раз' htmlFor='admin-repeat'>
									<input
										id='admin-repeat'
										type='password'
										value={admin.repeat}
										onChange={e => setAdmin({ ...admin, repeat: e.target.value })}
										className={inputClass}
										autoComplete='new-password'
										required={!existingAdmins}
									/>
								</Field>
							</div>
						</Card>
					)}

					{error && <p className='rounded-lg bg-red-50 p-3 text-sm text-red-700'>{error}</p>}

					{check && (
						<div className='flex justify-end'>
							<Button type='submit' variant='primary' disabled={busy || !serverOk || (mode === 'new' && check.tables.length > 0 && !confirmWipe)}>
								{busy ? 'Встановлення…' : mode === 'existing' ? 'Підключити магазин' : 'Встановити магазин'}
							</Button>
						</div>
					)}
				</form>
			)}

			{error && !state && <p className='rounded-lg bg-red-50 p-3 text-sm text-red-700'>{error}</p>}
		</main>
	);
};

export default InstallPage;
