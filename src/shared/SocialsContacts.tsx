import Image from 'next/image';
import Phone from '/public/svg/phoneblack.svg';
import Viber from '/public/svg/viberblack.svg';
import Telegram from '/public/svg/telegramblack.svg';
import Email from '/public/svg/emailblack.svg';
import Circle from '/public/svg/ellipse.svg';
import { SOCIAL_LINKS } from './Socials';

interface SocialsProps {
	custom?: string;
}

const ICONS = [Phone, Email, Viber, Telegram];

export const SocialsContacts = ({ custom }: SocialsProps) => {
	return (
		<div className={`${custom ?? ''} grid grid-cols-2 gap-4 3xl:gap-10 py-12 3xl:py-20 px-24 w-2/3 m-auto`}>
			{SOCIAL_LINKS.map((link, index) => (
				<a
					key={link.alt}
					href={link.href}
					{...(link.external && { target: '_blank', rel: 'noopener noreferrer' })}
					className='flex gap-2 3xl:gap-4 items-center'
				>
					<div className='relative'>
						<Image src={Circle} alt='' className='block w-5 h-5 lg:w-12 lg:h-12 3xl:w-16 3xl:h-16 animate-spin' />
						<Image
							src={ICONS[index]}
							alt={link.alt}
							className='absolute z-10 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 block w-5 h-5 lg:w-8 lg:h-8 3xl:w-11 3xl:h-11'
						/>
					</div>
					<span className='hidden lg:block text-cblack 3xl:text-2xl'>{link.label}</span>
				</a>
			))}
		</div>
	);
};
