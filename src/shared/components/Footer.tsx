import type { CSSProperties } from 'react';
import Link from 'next/link';
import { Container } from '../Container';
import { NavMenu } from '../NavMenu';
import { Socials } from '../Socials';
import { Logo } from '../Logo';
import { ScrollTopButton } from '../ScrollTopButton';
import { getSiteSettings } from '@/server/siteSettings';
import { getLayoutSettings } from '@/server/layoutSettings';
import { sanitizeHtml } from '@/server/html';
import { cn } from '@/config';

// Підвал сайту; кольори, розміри й блоки — з адмінки («Сторінки → Футер»)
export const Footer = async () => {
	const [settings, { footer }] = await Promise.all([getSiteSettings(), getLayoutSettings()]);
	const light = footer.scheme === 'light';
	const style = {
		backgroundColor: footer.background,
		borderTop: footer.borderWidth ? `${footer.borderWidth}px solid ${footer.borderColor}` : 'none',
		'--ftr-text': light ? '#1d2020' : '#fafaff',
		'--logo-m': `${footer.logoHeight.mobile}px`,
		'--logo-d': `${footer.logoHeight.desktop}px`,
		'--logo-w': `${footer.logoHeight.wide}px`,
		'--pad-m': `${footer.paddingY.mobile}px`,
		'--pad-d': `${footer.paddingY.desktop}px`,
		'--pad-w': `${footer.paddingY.wide}px`,
	} as CSSProperties;
	const copyright = footer.copyright.replaceAll('{year}', String(new Date().getFullYear())).replaceAll('{company}', settings.companyName).trim();
	const hasAddress = footer.showAddress && (settings.address || settings.workHours);
	const textClass = 'text-xs xl:text-base 3xl:text-xl';

	return (
		<footer
			style={style}
			className={cn('text-[var(--ftr-text)] py-[var(--pad-m)] xl:py-[var(--pad-d)] 3xl:py-[var(--pad-w)]', light && '[&_[data-icon]>img]:invert')}
		>
			<Container custom='grid gap-4 3xl:gap-8'>
				<div className='grid grid-cols-2 lg:flex justify-between gap-4'>
					<div className='flex flex-col gap-3 justify-between'>
						{footer.showLogo && (
							<Link
								href='/'
								aria-label={`${settings.companyName} — на головну`}
								className='relative block h-[var(--logo-m)] w-[calc(var(--logo-m)*2.24)] xl:h-[var(--logo-d)] xl:w-[calc(var(--logo-d)*2.24)] 3xl:h-[var(--logo-w)] 3xl:w-[calc(var(--logo-w)*2.24)]'
							>
								<Logo settings={settings} />
							</Link>
						)}
						{footer.showContacts && <Socials custom='lg:hidden grid grid-cols-4 gap-3 w-max' />}
					</div>
					<div className='flex flex-col lg:flex-row gap-3 3xl:gap-12 justify-center'>
						{footer.showMenu && <NavMenu footer />}
						{footer.showContacts && <Socials custom='hidden lg:grid grid-cols-2 gap-y-4 gap-x-6 3xl:gap-y-6 3xl:gap-x-10' />}
					</div>
				</div>
				{hasAddress && (
					<div className={cn('flex flex-wrap gap-x-8 gap-y-1', textClass)}>
						{settings.address && <p>Адреса: {settings.address}</p>}
						{settings.workHours && <p>Графік роботи: {settings.workHours}</p>}
					</div>
				)}
				{footer.textHtml.trim() && (
					<div
						className={cn('opacity-80 [&_a]:underline [&_p]:mb-2 [&_p:last-child]:mb-0', textClass)}
						dangerouslySetInnerHTML={{ __html: sanitizeHtml(footer.textHtml) }}
					/>
				)}
				{copyright && <p className={cn('opacity-70', textClass)}>{copyright}</p>}
			</Container>
			{footer.showScrollTop && <ScrollTopButton />}
		</footer>
	);
};
