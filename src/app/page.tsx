import type { Metadata } from 'next';
import { RecommendedProducts } from '@/shared/RecommendedProducts';
import { AboutUs } from '@/shared/AboutUs';
import { Sections } from '@/shared/Sections';
import { HomeBanner } from '@/shared/HomeBanner';
import { getSiteSettings } from '@/server/siteSettings';
import { getHomeView } from '@/server/home';
import type { HomeBlock, HomeView } from '@/types/home';

export const metadata: Metadata = { alternates: { canonical: '/' } };

const renderBlock = (key: HomeBlock, home: HomeView, companyName: string) => {
	switch (key) {
		case 'banner':
			return (
				<HomeBanner
					banners={home.banners}
					autoplay={home.bannerAutoplay}
					interval={home.bannerInterval}
					aspect={home.bannerAspect}
					mobileAspect={home.bannerMobileAspect}
				/>
			);
		case 'sections':
			return (
				<Sections
					title={home.sectionsTitle}
					columns={home.sectionsColumns}
					hidden={home.hiddenSections}
					order={home.sectionOrder}
					showCount={home.sectionsShowCount}
				/>
			);
		case 'recommended':
			return <RecommendedProducts title={home.recommendedTitle} count={home.recommendedCount} />;
		case 'about':
			return <AboutUs html={home.aboutHtml} title={home.aboutTitle} image={home.aboutImage} alt={companyName} />;
	}
};

// Блоки головної в порядку й з видимістю з адмінки («Головна сторінка»)
export default async function Home() {
	const [settings, home] = await Promise.all([getSiteSettings(), getHomeView()]);
	return (
		<>
			<h1 className='sr-only'>{settings.homeTitle || settings.companyName}</h1>
			{home.blocks
				.filter(block => block.enabled)
				.map(block => (
					<div key={block.key}>{renderBlock(block.key, home, settings.companyName)}</div>
				))}
		</>
	);
}
