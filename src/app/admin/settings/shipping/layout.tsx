'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/config';

const SHIPPING_TABS = [
	{ href: '/admin/settings/shipping/novaposhta', label: 'Нова Пошта' },
	{ href: '/admin/settings/shipping/ukrposhta', label: 'Укрпошта' },
];

// Поштові сервіси: вкладки служб
export default function ShippingSettingsLayout({ children }: { children: React.ReactNode }) {
	const pathname = usePathname() ?? '';
	return (
		<div>
			<p className='pb-2 text-sm 3xl:text-lg text-slate-500'>Налаштування → Поштові сервіси</p>
			<nav aria-label='Поштові сервіси' className='mb-4 flex flex-wrap gap-1 border-b border-slate-200'>
				{SHIPPING_TABS.map(tab => (
					<Link
						key={tab.href}
						href={tab.href}
						aria-current={pathname === tab.href ? 'page' : undefined}
						className={cn(
							'-mb-px border-b-2 px-4 py-2 text-sm 3xl:text-lg font-medium',
							pathname === tab.href ? 'border-amber-500 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
						)}
					>
						{tab.label}
					</Link>
				))}
			</nav>
			{children}
		</div>
	);
}
