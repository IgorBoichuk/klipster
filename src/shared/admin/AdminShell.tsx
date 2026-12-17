'use client';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/config';
import { adminFetch, useAdminData } from './api';
import type { AdminMe } from '@/types/admin';
import { Spinner } from './ui';
import { ORDERS_CHANGED_EVENT } from './OrderStatusSelect';

interface NavItem {
	href: string;
	label: string;
	exact?: boolean; // активний лише на цій адресі, не на вкладених
	badge?: 'newOrders'; // лічильник біля назви
	children?: NavItem[]; // пункт-група: розгортається, а не відкриває сторінку
}

const NAV: NavItem[] = [
	{ href: '/admin/orders', label: 'Замовлення', badge: 'newOrders' },
	{
		href: '/admin/catalog',
		label: 'Каталог',
		children: [
			{ href: '/admin/categories', label: 'Категорії' },
			{ href: '/admin/products', label: 'Товари' },
			{ href: '/admin/attributes', label: 'Характеристики' },
			{ href: '/admin/import', label: 'Імпорт' },
			{ href: '/admin/export', label: 'Експорт' },
			{ href: '/admin/ie-tasks', label: 'Автозавдання' },
		],
	},
	{
		href: '/admin/settings',
		label: 'Налаштування',
		children: [
			{
				href: '/admin/settings/shipping',
				label: 'Поштові сервіси',
				children: [
					{ href: '/admin/settings/shipping/novaposhta', label: 'Нова Пошта' },
					{ href: '/admin/settings/shipping/ukrposhta', label: 'Укрпошта' },
				],
			},
			{
				href: '/admin/settings/payments',
				label: 'Методи оплати',
				children: [
					{ href: '/admin/settings/payments/liqpay', label: 'LiqPay' },
					{ href: '/admin/settings/payments/wayforpay', label: 'WayForPay' },
					{ href: '/admin/settings/payments/monobank', label: 'plata by mono' },
					{ href: '/admin/settings/payments/rozetkapay', label: 'RozetkaPay' },
					{ href: '/admin/settings/payments/transfer', label: 'За реквізитами' },
					{ href: '/admin/settings/payments/cod', label: 'При отриманні' },
				],
			},
			{
				href: '/admin/settings/prro',
				label: 'ПРРО',
				children: [{ href: '/admin/settings/checkbox', label: 'Чеки (Checkbox)' }],
			},
			{ href: '/admin/pages', label: 'Сторінки' },
			{ href: '/admin/users', label: 'Користувачі' },
			{ href: '/admin/settings', label: 'Загальні', exact: true },
		],
	},
];

// «Налаштування» — окремо, внизу бічної панелі
const MAIN_NAV = NAV.filter(item => item.href !== '/admin/settings');
const SETTINGS_NAV = NAV.filter(item => item.href === '/admin/settings');

// Група активна, якщо активний будь-який її пункт (адреси пунктів можуть бути й поза /admin/settings)
const isActive = (item: NavItem, pathname: string): boolean =>
	item.children
		? item.children.some(child => isActive(child, pathname))
		: item.exact
			? pathname === item.href
			: pathname === item.href || pathname.startsWith(`${item.href}/`);

/** Пункт меню; група розгортається кліком і відкрита, поки ви в її розділі */
/** Кількість нових замовлень: раз на хвилину, при переходах і після зміни статусу */
const useNewOrdersCount = (enabled: boolean, pathname: string) => {
	const [count, setCount] = useState(0);
	useEffect(() => {
		if (!enabled) return;
		let alive = true;
		const load = () =>
			adminFetch<{ new: number }>('GET', '/orders/counts')
				.then(result => alive && setCount(result.new))
				.catch(() => undefined);
		load();
		const timer = setInterval(load, 60_000);
		window.addEventListener(ORDERS_CHANGED_EVENT, load);
		return () => {
			alive = false;
			clearInterval(timer);
			window.removeEventListener(ORDERS_CHANGED_EVENT, load);
		};
	}, [enabled, pathname]);
	return count;
};

const NavEntry = ({
	item,
	pathname,
	depth,
	onNavigate,
	newOrders,
}: {
	item: NavItem;
	pathname: string;
	depth: number;
	onNavigate: () => void;
	newOrders: number;
}) => {
	const inside = isActive(item, pathname);
	const [open, setOpen] = useState(inside);
	useEffect(() => {
		if (inside) setOpen(true);
	}, [inside]);
	const indent = depth === 0 ? 'px-3' : depth === 1 ? 'pl-7 pr-3' : 'pl-11 pr-3';
	const size = depth === 0 ? '3xl:text-xl' : 'text-sm 3xl:text-lg';

	if (item.children) {
		return (
			<div className='grid gap-1'>
				<button
					type='button'
					onClick={() => setOpen(prev => !prev)}
					aria-expanded={open}
					className={cn('flex items-center justify-between rounded-lg py-2 text-left hover:bg-white/10', indent, size, inside && 'text-amber-300')}
				>
					{item.label}
					<span aria-hidden='true' className={cn('text-xs transition-transform', open && 'rotate-90')}>
						▶
					</span>
				</button>
				{open &&
					item.children.map(child => (
						<NavEntry
							key={child.href + child.label}
							item={child}
							pathname={pathname}
							depth={depth + 1}
							onNavigate={onNavigate}
							newOrders={newOrders}
						/>
					))}
			</div>
		);
	}
	return (
		<Link
			href={item.href}
			onClick={onNavigate}
			aria-current={inside ? 'page' : undefined}
			className={cn(
				'flex items-center justify-between gap-2 rounded-lg py-2 hover:bg-white/10',
				indent,
				size,
				inside && 'bg-white/15 text-amber-300'
			)}
		>
			{item.label}
			{item.badge === 'newOrders' && newOrders > 0 && (
				<span
					className='grid h-5 min-w-5 3xl:h-7 3xl:min-w-7 place-items-center rounded-full bg-amber-300 px-1.5 text-xs 3xl:text-base font-semibold text-cblack'
					aria-label={`нових: ${newOrders}`}
					title={`Нових замовлень: ${newOrders}`}
				>
					{newOrders > 99 ? '99+' : newOrders}
				</span>
			)}
		</Link>
	);
};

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
	const newOrders = useNewOrdersCount(Boolean(me) && !mustChange, pathname);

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
			<aside className='md:w-56 3xl:w-72 shrink-0 bg-cblack text-white flex flex-col md:sticky md:top-0 md:h-screen'>
				<div className='flex items-center justify-between px-4 py-4'>
					<Link href='/admin/products' className='text-lg 3xl:text-2xl font-semibold text-amber-400'>
						{me?.companyName ?? 'Магазин'} · адмінка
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
				<nav className={cn('flex-1 min-h-0 flex flex-col px-2 pb-4', !menuOpen && 'hidden md:flex')}>
					{/* Основні пункти: якщо не вміщаються — прокручуються всередині панелі */}
					<div className='flex-1 min-h-0 overflow-y-auto flex flex-col gap-1'>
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
						{!mustChange &&
							MAIN_NAV.map(item => (
								<NavEntry key={item.href} item={item} pathname={pathname} depth={0} onNavigate={() => setMenuOpen(false)} newOrders={newOrders} />
							))}
						<hr className='my-3 border-white/10' />
						<Link href='/' target='_blank' className='rounded-lg px-3 py-2 text-sm text-white/70 hover:bg-white/10'>
							Відкрити сайт ↗
						</Link>
						<button type='button' onClick={logout} className='rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/10'>
							Вийти
						</button>
					</div>
					{!mustChange && (
						<div className='shrink-0 grid gap-1 max-h-[60vh] overflow-y-auto border-t border-white/10 pt-3 mt-2'>
							{SETTINGS_NAV.map(item => (
								<NavEntry key={item.href} item={item} pathname={pathname} depth={0} onNavigate={() => setMenuOpen(false)} newOrders={newOrders} />
							))}
						</div>
					)}
				</nav>
			</aside>
			<main className='flex-1 min-w-0 p-4 md:p-6 3xl:p-10'>
				<Suspense fallback={<Spinner />}>{children}</Suspense>
			</main>
		</div>
	);
};
