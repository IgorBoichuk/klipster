'use client';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/config';
import { adminFetch, useAdminData } from './api';
import type { AdminMe } from '@/types/admin';
import { Spinner } from './ui';

const NAV = [
	{ href: '/admin/products', label: 'Товари' },
	{ href: '/admin/categories', label: 'Категорії' },
	{ href: '/admin/attributes', label: 'Характеристики' },
	{ href: '/admin/import-export', label: 'Імпорт / експорт' },
	{ href: '/admin/pages', label: 'Сторінки' },
	{ href: '/admin/settings', label: 'Налаштування' },
	{ href: '/admin/users', label: 'Користувачі' },
];

// Каркас адмінки: бокове меню + вміст. Сторінка входу — без меню
export const AdminShell = ({ children }: { children: ReactNode }) => {
	const pathname = usePathname() ?? '';
	const isLogin = pathname === '/admin/login';
	return isLogin ? <LoginFrame>{children}</LoginFrame> : <SignedInShell pathname={pathname}>{children}</SignedInShell>;
};

const LoginFrame = ({ children }: { children: ReactNode }) => (
	<main className='flex-1 grid place-items-center bg-slate-100 p-4'>
		<Suspense fallback={<Spinner />}>{children}</Suspense>
	</main>
);

const SignedInShell = ({ pathname, children }: { pathname: string; children: ReactNode }) => {
	const router = useRouter();
	const [menuOpen, setMenuOpen] = useState(false);
	const { data: me } = useAdminData<AdminMe>('/me');
	const mustChange = Boolean(me?.mustChangePassword);

	// Поки пароль після першого входу не змінено, доступна лише сторінка профілю
	useEffect(() => {
		if (mustChange && pathname !== '/admin/account') router.replace('/admin/account');
	}, [mustChange, pathname, router]);

	const logout = async () => {
		await adminFetch('POST', '/logout').catch(() => undefined);
		window.location.href = '/admin/login';
	};

	return (
		<div className='flex-1 flex flex-col md:flex-row bg-slate-100 text-slate-900 font-[system-ui,sans-serif]'>
			<aside className='md:w-56 3xl:w-72 shrink-0 bg-cblack text-white md:min-h-screen'>
				<div className='flex items-center justify-between px-4 py-4'>
					<Link href='/admin/products' className='text-lg 3xl:text-2xl font-semibold text-amber-400'>
						Klipster · адмінка
					</Link>
					<button
						type='button'
						className='md:hidden rounded border border-white/30 px-2 py-1 text-sm'
						onClick={() => setMenuOpen(prev => !prev)}
						aria-expanded={menuOpen}
					>
						Меню
					</button>
				</div>
				<nav className={cn('grid gap-1 px-2 pb-4', !menuOpen && 'hidden md:grid')}>
					{me && (
						<Link
							href='/admin/account'
							onClick={() => setMenuOpen(false)}
							className={cn('mb-2 rounded-lg px-3 py-2 text-sm hover:bg-white/10', pathname === '/admin/account' && 'bg-white/15')}
						>
							<span className='block text-white/50 text-xs'>Ви увійшли як</span>
							{me.name} <span className='text-white/50'>({me.login})</span>
						</Link>
					)}
					{!mustChange && NAV.map(item => (
						<Link
							key={item.href}
							href={item.href}
							onClick={() => setMenuOpen(false)}
							className={cn(
								'rounded-lg px-3 py-2 3xl:text-xl hover:bg-white/10',
								pathname.startsWith(item.href) && 'bg-white/15 text-amber-300'
							)}
						>
							{item.label}
						</Link>
					))}
					{!mustChange && <span className='px-3 pt-4 text-xs uppercase tracking-wide text-white/40'>Скоро</span>}
					<span className='px-3 py-1 text-sm text-white/40'>Імпорт / експорт</span>
					<span className='px-3 py-1 text-sm text-white/40'>Замовлення</span>
					<hr className='my-3 border-white/10' />
					<Link href='/' target='_blank' className='rounded-lg px-3 py-2 text-sm text-white/70 hover:bg-white/10'>
						Відкрити сайт ↗
					</Link>
					<button type='button' onClick={logout} className='rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/10'>
						Вийти
					</button>
				</nav>
			</aside>
			<main className='flex-1 min-w-0 p-4 md:p-6 3xl:p-10'>
				<Suspense fallback={<Spinner />}>{children}</Suspense>
			</main>
		</div>
	);
};
