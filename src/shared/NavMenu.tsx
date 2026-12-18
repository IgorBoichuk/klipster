'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { usePopup } from '@/app/hooks/usePopup';
import { cn } from '@/config';
import { useSite } from '@/app/providers/SiteProvider';

interface NavMenuProps {
	custom?: string;
	footer?: boolean;
	burger?: boolean;
	header?: boolean;
}

export const NavMenu = ({ custom, footer, burger, header }: NavMenuProps) => {
	const { closePopup } = usePopup();
	const pathname = usePathname();
	const { menu } = useSite();

	return (
		<nav
			onClick={burger ? closePopup : undefined}
			className={cn(
				!burger && !footer && 'hidden lg:block',
				burger &&
					'absolute right-4 h-max w-max min-w-[220px] max-w-[calc(100vw-2rem)] px-4 top-[60px] rounded-xl lg:hidden bg-cyellow shadow-[5px_10px_30px_0px_rgba(187,187,211,0.50)]'
			)}
		>
			<ul
				className={cn(
					'flex',
					burger && 'flex-col text-start gap-2 text-xl py-3',
					header && 'flex flex-wrap justify-center text-center gap-x-8 gap-y-2 3xl:gap-12 text-sm lg:text-base xl:text-lg 3xl:text-2xl',
					footer && 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 3xl:gap-6 text-center text-xs xl:text-lg 3xl:text-2xl',
					custom
				)}
			>
				{menu.map(item => {
					const isActive = pathname === item.href;
					return (
						<li
							key={item.href}
							className={cn(
								burger && 'rounded-xl shadow-md',
								burger && (isActive ? 'bg-cdark' : 'bg-cwhite'),
								header && 'flex-1 text-[var(--hdr-text,#fafaff)] rounded-t-lg border-cdarkgray border-t-[1px] hover:bg-[var(--hdr-accent,#ffc722)]',
								header && isActive && 'bg-[var(--hdr-accent,#ffc722)]'
							)}
						>
							<Link
								href={item.href}
								aria-current={isActive ? 'page' : undefined}
								className={cn(
									'block w-full',
									burger && 'py-2 px-6',
									burger && (isActive ? 'text-cyellow' : 'text-cdark'),
									header && 'flex justify-center gap-6 items-center text-nowrap px-6 py-2 3xl:py-4',
									footer && 'text-[var(--ftr-text,#fafaff)] hover:text-cyellow text-center',
									footer && isActive && 'text-cyellow'
								)}
							>
								{item.title}
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
};
