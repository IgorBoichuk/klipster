import type { Metadata } from 'next';
import { RecommendedProducts } from '@/shared/RecommendedProducts';
import { AboutUs } from '@/shared/AboutUs';
import { Sections } from '@/shared/Sections';
import { getSiteSettings } from '@/server/siteSettings';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default async function Home() {
	const settings = await getSiteSettings();
	return (
		<>
			<h1 className='sr-only'>{settings.homeTitle || settings.companyName}</h1>
			<Sections />
			<RecommendedProducts title='Рекомендовані товари' />
			<AboutUs />
		</>
	);
}
