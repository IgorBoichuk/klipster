'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Pagination } from './Pagination';

// Пагінація, що змінює ?page= в адресі (сторінку рендерить сервер)
export const UrlPagination = ({ page, maxPages }: { page: number; maxPages: number }) => {
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();

	const onPageChange = (newPage: number) => {
		const next = new URLSearchParams(searchParams?.toString());
		if (newPage > 1) next.set('page', String(newPage));
		else next.delete('page');
		const query = next.toString();
		router.push(query ? `${pathname}?${query}` : (pathname ?? '/'));
	};

	return <Pagination page={page} maxPages={maxPages} onPageChange={onPageChange} />;
};
