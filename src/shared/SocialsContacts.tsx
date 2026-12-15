import Image from 'next/image';
import Phone from '/public/svg/phoneblack.svg';
import Viber from '/public/svg/viberblack.svg';
import Telegram from '/public/svg/telegramblack.svg';
import Email from '/public/svg/emailblack.svg';
import Circle from '/public/svg/ellipse.svg';
import { socialLinks, type SocialKind } from './Socials';
import type { SiteSettings } from '@/types/site';

const ICONS: Record<SocialKind, typeof Phone> = { phone: Phone, email: Email, viber: Viber, telegram: Telegram };

// Великий блок контактів (на сторінці «Контакти»: [contacts] у тексті сторінки)
export const SocialsContacts = ({ settings }: { settings: SiteSettings }) => (
	<div className='not-prose grid gap-4'>
		<div className='grid grid-cols-2 gap-4 3xl:gap-10 py-12 3xl:py-20 px-4 lg:px-24 lg:w-2/3 m-auto'>
			{socialLinks(settings).map(link => (
				<a
					key={link.kind}
					href={link.href}
					{...(link.external && { target: '_blank', rel: 'noopener noreferrer' })}
					className='flex gap-2 3xl:gap-4 items-center no-underline'
				>
					<div className='relative shrink-0'>
						<Image src={Circle} alt='' className='block w-10 h-10 lg:w-12 lg:h-12 3xl:w-16 3xl:h-16 animate-spin' />
						<Image
							src={ICONS[link.kind]}
							alt={link.alt}
							className='absolute z-10 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 block w-6 h-6 lg:w-8 lg:h-8 3xl:w-11 3xl:h-11'
						/>
					</div>
					<span className='text-cblack break-all text-sm lg:text-base 3xl:text-2xl'>{link.label}</span>
				</a>
			))}
		</div>
		{(settings.address || settings.workHours) && (
			<div className='text-center text-lg 3xl:text-2xl pb-6'>
				{settings.address && <p>Адреса: {settings.address}</p>}
				{settings.workHours && <p>Графік роботи: {settings.workHours}</p>}
			</div>
		)}
	</div>
);
