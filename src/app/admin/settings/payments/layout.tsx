'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/config';

const PAYMENT_TABS = [
	{ href: '/admin/settings/payments/liqpay', label: 'LiqPay' },
	{ href: '/admin/settings/payments/wayforpay', label: 'WayForPay' },
	{ href: '/admin/settings/payments/monobank', label: 'plata by mono' },
	{ href: '/admin/settings/payments/rozetkapay', label: 'RozetkaPay' },
	{ href: '/admin/settings/payments/transfer', label: 'За реквізитами' },
	{ href: '/admin/settings/payments/cod', label: 'При отриманні' },
];

// Методи оплати: вкладки сервісів
export default function PaymentSettingsLayout({ children }: { children: React.ReactNode }) {
	const pathname = usePathname() ?? '';
	return (
		<div>
			<p className='pb-2 text-sm 3xl:text-lg text-slate-500'>Налаштування → Методи оплати</p>
			<nav aria-label='Методи оплати' className='mb-4 flex flex-wrap gap-1 border-b border-slate-200'>
				{PAYMENT_TABS.map(tab => (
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
