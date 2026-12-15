import Image from 'next/image';
import Car from '../../public/images/car.jpg';
import { getSiteSettings } from '@/server/siteSettings';
import { sanitizeHtml } from '@/server/html';

// Опис компанії на головній — редагується в адмінці («Налаштування сайту»)
export const AboutUs = async () => {
	const settings = await getSiteSettings();
	if (!settings.aboutHtml.trim()) return null;
	return (
		<div className='bg-about-us bg-no-repeat bg-contain bg-center md:bg-none md:grid md:grid-cols-2 md:gap-6 md:py-10 lg:py-14 lg:gap-20 3xl:gap-32 3xl:py-20 md:items-center'>
			<Image src={Car} alt={settings.companyName} className='hidden md:block w-full h-auto' />
			<div
				className='about-text bg-cwhite bg-opacity-70 md:bg-opacity-0 py-10 md:py-0 text-xl xl:text-2xl 2xl:text-[32px] 3xl:text-[40px] 3xl:leading-snug [&_p]:mb-6 3xl:[&_p]:mb-10 [&_p:last-child]:mb-0'
				dangerouslySetInnerHTML={{ __html: sanitizeHtml(settings.aboutHtml) }}
			/>
		</div>
	);
};
