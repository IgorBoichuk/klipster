import { Suspense } from 'react';
import type { Metadata } from 'next';
import { CategoriesView } from './CategoriesView';

export const metadata: Metadata = {
	title: 'Всі категорії',
	description: 'Каталог автомобільних кліпс і кріплень за розділами: оберіть категорію або марку авто.',
	alternates: { canonical: '/categories' },
};

export default function CategoriesPage() {
	return (
		<Suspense>
			<CategoriesView />
		</Suspense>
	);
}
