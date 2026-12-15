'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { usePopup } from '@/app/hooks/usePopup';
import { cn } from '@/config';

interface NavMenuProps {
	custom?: string;
	footer?: boolean;
	burger?: boolean;
	header?: boolean;
}

const MENU = [
	{ name: 'Головна', href: '/' },
	{ name: 'Всі категорії', href: '/categories' },
	{ name: 'Оплата і доставка', href: '/delivery' },
	{ name: 'Контакти', href: '/contacts' },
];

export const NavMenu = ({ custom, footer, burger, header }: NavMenuProps) => {
	const { closePopup } = usePopup();
	const pathname = usePathname();

	return (
		<nav
			onClick={burger ? closePopup : undefined}
			className={cn(
				!burger && !footer && 'hidden lg:block',
				burger &&
					'absolute right-4 h-max w-max px-4 top-[60px] rounded-xl lg:hidden bg-cyellow shadow-[5px_10px_30px_0px_rgba(187,187,211,0.50)]'
			)}
		>
			<ul
				className={cn(
					'flex',
					burger && 'text-start gap-2 text-xl py-3',
					header && 'grid grid-cols-4 text-center gap-8 3xl:gap-12 text-sm lg:text-base xl:text-lg 3xl:text-2xl',
					footer && 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 3xl:gap-6 text-center text-xs xl:text-lg 3xl:text-2xl',
					custom
				)}
			>
				{MENU.map(item => {
					const isActive = pathname === item.href;
					return (
						<li
							key={item.href}
							className={cn(
								burger && 'rounded-xl bg-cwhite shadow-md',
								header && 'text-cwhite rounded-t-lg border-cdarkgray border-t-[1px] hover:bg-cyellow',
								header && isActive && 'bg-cyellow'
							)}
						>
							<Link
								href={item.href}
								aria-current={isActive ? 'page' : undefined}
								className={cn(
									'block w-full',
									burger && 'py-2 px-6',
									burger && isActive && 'text-cyellow',
									header && 'flex justify-center gap-6 items-center text-nowrap px-6 py-2 3xl:py-4',
									footer && 'text-cwhite hover:text-cyellow text-center',
									footer && isActive && 'text-cyellow'
								)}
							>
								{item.name}
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
};
