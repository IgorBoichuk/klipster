import Image from 'next/image';
import Viber from '../../../public/svg/viberblack.svg';
import Telegram from '../../../public/svg/telegramblack.svg';
import { cn } from '@/config';

/** Номер у міжнародному форматі без «+»: 0931234567 → 380931234567 */
export const internationalPhone = (phone: string) => {
	const digits = phone.replace(/\D/g, '');
	if (digits.length === 10 && digits.startsWith('0')) return `38${digits}`;
	if (digits.length === 9) return `380${digits}`;
	return digits;
};

const WhatsAppIcon = () => (
	<svg
		viewBox='0 0 24 24'
		aria-hidden
		className='h-4 w-4 3xl:h-6 3xl:w-6'
		fill='none'
		stroke='white'
		strokeWidth={1.8}
		strokeLinecap='round'
		strokeLinejoin='round'
	>
		<path d='M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.4z' />
		<path
			d='M9.2 8.2c.2-.4.5-.4.8-.4h.5c.2 0 .4.1.5.4l.6 1.5c.1.2 0 .4-.1.6l-.5.6c-.1.1-.1.3 0 .5.6 1 1.4 1.8 2.4 2.3.2.1.4.1.5-.1l.6-.7c.1-.2.4-.2.6-.1l1.4.7c.2.1.3.3.3.5 0 .9-.7 1.7-1.6 1.8-1 .1-2.3-.2-3.8-1.4-1.6-1.3-2.4-2.8-2.6-3.9-.1-.9.2-1.7.4-2.3z'
			fill='white'
			stroke='none'
		/>
	</svg>
);

const buttonClass = 'inline-grid h-7 w-7 3xl:h-10 3xl:w-10 place-items-center rounded-full shadow-sm transition-transform hover:scale-110';

/**
 * Кнопки чату з покупцем: відкривають застосунок з чатом за номером телефону.
 * Telegram відкриє чат, лише якщо покупець дозволив знаходити себе за номером.
 */
export const MessengerLinks = ({ phone, className }: { phone: string; className?: string }) => {
	const number = internationalPhone(phone);
	if (number.length < 10) return null;
	const links = [
		{
			name: 'Viber',
			href: `viber://chat?number=%2B${number}`,
			bg: 'bg-[#7360F2]',
			icon: <Image src={Viber} alt='' className='h-4 w-4 3xl:h-6 3xl:w-6 invert' />,
		},
		{
			name: 'Telegram',
			href: `https://t.me/+${number}`,
			bg: 'bg-[#229ED9]',
			icon: <Image src={Telegram} alt='' className='h-4 w-4 3xl:h-6 3xl:w-6 invert' />,
		},
		{ name: 'WhatsApp', href: `https://wa.me/${number}`, bg: 'bg-[#25D366]', icon: <WhatsAppIcon /> },
	];
	return (
		<span className={cn('inline-flex items-center gap-1.5 3xl:gap-2', className)}>
			{links.map(link => (
				<a
					key={link.name}
					href={link.href}
					target={link.href.startsWith('http') ? '_blank' : undefined}
					rel='noopener noreferrer'
					title={`Написати у ${link.name}`}
					aria-label={`Написати покупцю у ${link.name}`}
					className={cn(buttonClass, link.bg)}
				>
					{link.icon}
				</a>
			))}
		</span>
	);
};
