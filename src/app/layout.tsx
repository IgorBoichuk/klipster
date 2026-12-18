import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Lora } from 'next/font/google';
import './globals.css';
import { Header } from '@/shared/components/Header';
import { Footer } from '@/shared/components/Footer';
import { PopupProvider } from './providers/PopupProvider';
import { CartProvider } from './providers/CartContext';
import { SiteProvider } from './providers/SiteProvider';
import { getPublicShipping } from '@/server/shipping/settings';
import { getPublicPayments } from '@/server/payments/settings';
import { ReviewedGoods } from '@/shared/ReviewedGoods';
import { SiteFrame } from '@/shared/SiteFrame';
import { getBaseUrl, getSiteSettings } from '@/server/siteSettings';
import { getMenu } from '@/server/pages';
import { isInstalled } from '@/server/config';

// Усі сторінки беруть дані з бази (налаштування, каталог) — рендеримо на кожен запит
export const dynamic = 'force-dynamic';

const lora = Lora({
	subsets: ['latin', 'cyrillic'],
	variable: '--font-lora',
	display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
	if (!isInstalled()) return { title: 'Установка магазину', robots: { index: false } };
	const [settings, baseUrl] = await Promise.all([getSiteSettings(), getBaseUrl()]);
	return {
		metadataBase: new URL(baseUrl),
		title: { default: settings.homeTitle || settings.companyName, template: `%s | ${settings.companyName}` },
		description: settings.homeDescription,
		applicationName: settings.companyName,
		// Власний фавікон з адмінки; інакше — стандартні іконки (SVG, ICO для старих браузерів, PNG для iPhone)
		icons: settings.favicon
			? { icon: settings.favicon, apple: settings.favicon }
			: {
					icon: [
						{ url: '/favicon.svg', type: 'image/svg+xml' },
						{ url: '/favicon.ico', sizes: '48x48' },
					],
					apple: '/apple-touch-icon.png',
				},
		openGraph: { siteName: settings.companyName, locale: 'uk_UA', type: 'website' },
	};
}

export default async function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	// Магазин ще не встановлено — лише майстер установки
	if (!isInstalled()) {
		if (!(await headers()).get('x-pathname')?.startsWith('/install')) redirect('/install');
		return (
			<html lang='uk' className={lora.variable} suppressHydrationWarning>
				<body className='font-sans min-h-screen bg-slate-100'>{children}</body>
			</html>
		);
	}

	const [settings, menu, shipping, payments] = await Promise.all([getSiteSettings(), getMenu(), getPublicShipping(), getPublicPayments()]);

	return (
		<html lang='uk' className={lora.variable} suppressHydrationWarning>
			<body className='font-sans flex flex-col min-h-screen'>
				<SiteProvider site={{ settings, menu, shipping, payments }}>
					<CartProvider>
						<PopupProvider>
							<SiteFrame header={<Header />} footer={<Footer />} after={<ReviewedGoods title='Ви переглядали' />}>
								{children}
							</SiteFrame>
						</PopupProvider>
					</CartProvider>
				</SiteProvider>
			</body>
		</html>
	);
}
