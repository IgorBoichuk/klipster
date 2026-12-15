import Image from 'next/image';
import Phone from '/public/svg/phone.svg';
import Viber from '/public/svg/viber.svg';
import Telegram from '/public/svg/telegram.svg';
import Email from '/public/svg/email.svg';
import { CONTACTS } from '@/config';

interface SocialsProps {
	custom?: string;
}

export const SOCIAL_LINKS = [
	{ href: `tel:${CONTACTS.phone}`, label: CONTACTS.phone, alt: 'Телефон', external: false },
	{ href: `mailto:${CONTACTS.email}`, label: CONTACTS.email, alt: 'Email', external: false },
	{ href: CONTACTS.viber, label: CONTACTS.phone, alt: 'Viber', external: false },
	{ href: CONTACTS.telegram, label: CONTACTS.phone, alt: 'Telegram', external: true },
];

const ICONS = [Phone, Email, Viber, Telegram];

export const Socials = ({ custom }: SocialsProps) => {
	return (
		<div className={custom}>
			{SOCIAL_LINKS.map((link, index) => (
				<a
					key={link.alt}
					href={link.href}
					{...(link.external && { target: '_blank', rel: 'noopener noreferrer' })}
					className='flex gap-2 3xl:gap-3 items-center'
				>
					<Image src={ICONS[index]} alt={link.alt} className='block w-5 h-5 lg:w-6 lg:h-6 3xl:w-9 3xl:h-9' />
					<span className='hidden lg:block text-cwhite 3xl:text-xl'>{link.label}</span>
				</a>
			))}
		</div>
	);
};
