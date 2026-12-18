import type { CSSProperties } from 'react';
import Image from 'next/image';
import Form from 'next/form';
import Link from 'next/link';
import { Container } from '../Container';
import Phone from '../../../public/svg/phone.svg';
import Find from '../../../public/svg/find.svg';
import User from '../../../public/svg/user.svg';
import { Burger } from '../Burger';
import { NavMenu } from '../NavMenu';
import { Logo } from '../Logo';
import { ShoppingCart } from '../ShoppingCart';
import { TopBar } from '../TopBar';
import { getSiteSettings } from '@/server/siteSettings';
import { getLayoutSettings } from '@/server/layoutSettings';
import { cn } from '@/config';

const iconClass = 'relative block w-6 h-6 lg:w-8 lg:h-8 3xl:w-11 3xl:h-11';

// Шапка сайту; розміри, кольори й елементи — з адмінки («Сторінки → Хедер»)
export const Header = async () => {
	const [settings, { header }] = await Promise.all([getSiteSettings(), getLayoutSettings()]);
	const light = header.scheme === 'light';
	const style = {
		backgroundColor: header.background,
		borderBottom: header.borderWidth ? `${header.borderWidth}px solid ${header.accentColor}` : 'none',
		'--hdr-text': light ? '#1d2020' : '#fafaff',
		'--hdr-accent': header.accentColor,
		'--logo-m': `${header.logoHeight.mobile}px`,
		'--logo-d': `${header.logoHeight.desktop}px`,
		'--logo-w': `${header.logoHeight.wide}px`,
		'--pad-m': `${header.paddingY.mobile}px`,
		'--pad-d': `${header.paddingY.desktop}px`,
		'--pad-w': `${header.paddingY.wide}px`,
	} as CSSProperties;

	return (
		<>
			{header.topBar.enabled && header.topBar.text && <TopBar {...header.topBar} />}
			<header
				style={style}
				className={cn(
					'z-[100] text-[var(--hdr-text)]',
					header.sticky && 'sticky top-0',
					// Іконки білі; на світлому фоні робимо їх темними
					light && '[&_[data-icon]>img]:invert'
				)}
			>
				<Container>
					<div className='py-[var(--pad-m)] xl:py-[var(--pad-d)] 3xl:py-[var(--pad-w)] flex justify-between items-center gap-2 min-[400px]:gap-4'>
						<Link
							href='/'
							aria-label={`${settings.companyName} — на головну`}
							// На вузьких телефонах (320 px) логотип стискається, щоб іконки не виходили за край
							className='relative block min-w-[72px] shrink h-[var(--logo-m)] w-[calc(var(--logo-m)*2.24)] xl:h-[var(--logo-d)] xl:w-[calc(var(--logo-d)*2.24)] 3xl:h-[var(--logo-w)] 3xl:w-[calc(var(--logo-w)*2.24)]'
						>
							<Logo settings={settings} priority />
						</Link>
						{header.showSearch && (
							// Після відправки значення поля додається до URL: /search?query=abc
							<Form action='/search' className='relative hidden lg:block w-1/2 h-8 xl:h-10 3xl:h-14'>
								<input
									name='query'
									type='search'
									aria-label='Пошук товарів'
									placeholder={header.searchPlaceholder}
									className={cn(
										'absolute w-full px-2 3xl:px-4 h-full rounded-lg bg-transparent border text-[var(--hdr-text)] 3xl:text-xl',
										light ? 'border-slate-400 placeholder:text-slate-500' : 'border-cdarkgray'
									)}
								/>
								<button
									type='submit'
									aria-label='Шукати'
									data-icon
									className='absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 xl:h-8 xl:w-8 3xl:h-11 3xl:w-11 3xl:right-2'
								>
									<Image src={Find} fill alt='' />
								</button>
							</Form>
						)}
						<div className='flex shrink-0 items-center gap-3 min-[400px]:gap-6 3xl:gap-10'>
							{header.showPhone && settings.phone && (
								<a href={`tel:${settings.phone}`} className='flex items-center gap-2 3xl:gap-3' aria-label={`Зателефонувати ${settings.phone}`}>
									<span data-icon className={iconClass}>
										<Image src={Phone} fill alt='' />
									</span>
									{header.showPhoneNumber && <span className='hidden xl:inline whitespace-nowrap 3xl:text-xl'>{settings.phone}</span>}
								</a>
							)}
							{header.showSearch && (
								<Link href='/search' data-icon className={`${iconClass} lg:hidden`} aria-label='Пошук'>
									<Image src={Find} fill alt='' />
								</Link>
							)}
							{header.showAccount && (
								<button type='button' data-icon className={iconClass} aria-label='Увійти'>
									<Image src={User} fill alt='' />
								</button>
							)}
							<ShoppingCart />
							<Burger />
						</div>
					</div>
					{header.showMenu && <NavMenu header />}
				</Container>
			</header>
		</>
	);
};
