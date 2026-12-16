import Image from 'next/image';
import Phone from '/public/svg/phone.svg';
import Viber from '/public/svg/viber.svg';
import Telegram from '/public/svg/telegram.svg';
import Email from '/public/svg/email.svg';
import { telegramLink, viberLink } from '@/config';
import { getSiteSettings } from '@/server/siteSettings';
import type { SiteSettings } from '@/types/site';

interface SocialsProps {
	custom?: string;
}

export type SocialKind = 'phone' | 'email' | 'viber' | 'telegram';

/** Контакти з налаштувань сайту; незаповнені не показуємо */
export const socialLinks = (settings: SiteSettings) =>
	[
		{ kind: 'phone' as const, href: settings.phone && `tel:${settings.phone}`, label: settings.phone, alt: 'Телефон', external: false },
		{ kind: 'email' as const, href: settings.email && `mailto:${settings.email}`, label: settings.email, alt: 'Email', external: false },
		{ kind: 'viber' as const, href: viberLink(settings.viber), label: settings.viber, alt: 'Viber', external: false },
		{
			kind: 'telegram' as const,
			href: telegramLink(settings.telegram),
			label: settings.telegram.replace(/^https?:\/\/t\.me\//, '@').replace(/^@\+/, '+'),
			alt: 'Telegram',
			external: true,
		},
	].filter(link => link.href);

const ICONS: Record<SocialKind, typeof Phone> = { phone: Phone, email: Email, viber: Viber, telegram: Telegram };

export const Socials = async ({ custom }: SocialsProps) => {
	const settings = await getSiteSettings();
	return (
		<div className={custom}>
			{socialLinks(settings).map(link => (
				<a
					key={link.kind}
					href={link.href}
					{...(link.external && { target: '_blank', rel: 'noopener noreferrer' })}
					data-icon
					className='flex gap-2 3xl:gap-3 items-center'
				>
					<Image src={ICONS[link.kind]} alt={link.alt} className='block w-5 h-5 lg:w-6 lg:h-6 3xl:w-9 3xl:h-9' />
					<span className='hidden lg:block text-[var(--ftr-text,#fafaff)] 3xl:text-xl'>{link.label}</span>
				</a>
			))}
		</div>
	);
};
