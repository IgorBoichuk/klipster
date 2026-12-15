'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/config';

// Перемикач розділу: характеристики / групи характеристик
export const AttributeTabs = () => {
	const pathname = usePathname() ?? '';
	const tabs = [
		{ href: '/admin/attributes', label: 'Характеристики', active: !pathname.startsWith('/admin/attributes/groups') },
		{ href: '/admin/attributes/groups', label: 'Групи характеристик', active: pathname.startsWith('/admin/attributes/groups') },
	];
	return (
		<nav className='mb-4 flex gap-1 border-b border-slate-200'>
			{tabs.map(tab => (
				<Link
					key={tab.href}
					href={tab.href}
					className={cn(
						'-mb-px rounded-t-lg border px-4 py-2 text-sm 3xl:text-lg',
						tab.active ? 'border-slate-200 border-b-white bg-white font-medium text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
					)}
				>
					{tab.label}
				</Link>
			))}
		</nav>
	);
};
