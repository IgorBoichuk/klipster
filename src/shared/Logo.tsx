import Image from 'next/image';
import LogoImg from '../../public/logo/logo.svg';
import type { SiteSettings } from '@/types/site';

// Логотип з налаштувань сайту або стандартний. Батьківський елемент задає розмір (relative)
export const Logo = ({ settings, priority = false }: { settings: SiteSettings; priority?: boolean }) =>
	settings.logo ? (
		// eslint-disable-next-line @next/next/no-img-element
		<img src={settings.logo} alt={settings.companyName} className='absolute inset-0 h-full w-full object-contain object-left' />
	) : (
		<Image src={LogoImg} fill priority={priority} alt={settings.companyName} className='object-contain object-left' />
	);
