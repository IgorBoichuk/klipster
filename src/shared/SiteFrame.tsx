'use client';
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Container } from '@/shared/Container';

interface SiteFrameProps {
	header: ReactNode;
	footer: ReactNode;
	after?: ReactNode;
	children: ReactNode;
}

// Шапка й підвал магазину — на всіх сторінках, крім адмінки (у неї власний макет) і майстра установки
export const SiteFrame = ({ header, footer, after, children }: SiteFrameProps) => {
	const pathname = usePathname() ?? '';
	if (pathname === '/admin' || pathname.startsWith('/admin/') || pathname === '/install') return <>{children}</>;

	return (
		<>
			{header}
			<Container custom='flex-1 w-full'>
				{/* Без Suspense: сторінка рендериться до відправки відповіді, тож працюють коди 404 і 301/308 */}
				{children}
				{after}
			</Container>
			{footer}
		</>
	);
};
