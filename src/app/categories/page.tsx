import { Suspense } from 'react';
import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import { CategoriesView } from './CategoriesView';

export const metadata: Metadata = {
	title: 'Всі категорії',
	description: 'Каталог автомобільних кліпс і кріплень за розділами: оберіть категорію або марку авто.',
	alternates: { canonical: '/categories' },
};

interface PageProps {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CategoriesPage({ searchParams }: PageProps) {
	// Старі посилання /categories?section=<розділ> — одразу на сторінку розділу з товарами
	const section = (await searchParams).section;
	const slug = Array.isArray(section) ? section[0] : section;
	if (slug) permanentRedirect(`/categories/${encodeURIComponent(slug)}`);

	return (
		<Suspense>
			<CategoriesView />
		</Suspense>
	);
}
