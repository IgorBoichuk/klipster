import type { Metadata } from 'next';
import { Lora } from 'next/font/google';
import { Suspense } from 'react';
import './globals.css';
import { Header } from '@/shared/components/Header';
import { Footer } from '@/shared/components/Footer';
import { PopupProvider } from './providers/PopupProvider';
import { CartProvider } from './providers/CartContext';
import { ReviewedGoods } from '@/shared/ReviewedGoods';
import { Container } from '@/shared/Container';
import { Loader } from '@/shared/Loader';

const lora = Lora({
	subsets: ['latin', 'cyrillic'],
	variable: '--font-lora',
	display: 'swap',
});

export const metadata: Metadata = {
	title: 'Klipster',
	description: 'Магазин автомобільних кріплень та аксесуарів',
	icons: { icon: '/favicon.svg' },
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang='uk' className={lora.variable}>
			<body className='font-sans flex flex-col min-h-screen'>
				<CartProvider>
					<PopupProvider>
						<Header />
						<Container custom='flex-1 w-full'>
							<Suspense fallback={<Loader />}>{children}</Suspense>
							<ReviewedGoods title='Ви переглядали' />
						</Container>
						<Footer />
					</PopupProvider>
				</CartProvider>
			</body>
		</html>
	);
}
