'use client';
import { Suspense, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Container } from '@/shared/Container';
import { Loader } from '@/shared/Loader';

interface SiteFrameProps {
	header: ReactNode;
	footer: ReactNode;
	after?: ReactNode;
	children: ReactNode;
}

// Шапка й підвал магазину — на всіх сторінках, крім адмінки (у неї власний макет)
export const SiteFrame = ({ header, footer, after, children }: SiteFrameProps) => {
	const pathname = usePathname() ?? '';
	if (pathname === '/admin' || pathname.startsWith('/admin/')) return <>{children}</>;

	return (
		<>
			{header}
			<Container custom='flex-1 w-full'>
				<Suspense fallback={<Loader />}>{children}</Suspense>
				{after}
			</Container>
			{footer}
		</>
	);
};
