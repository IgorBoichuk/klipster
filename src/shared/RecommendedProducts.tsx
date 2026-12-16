'use client';
import { SectionTitle } from './SectionTitle';
import { ProductTile } from './ProductCard';
import { useRequest } from '@/app/hooks/useRequest';
import { fetchRecommended } from '@/helpers/api';

// Популярні товари в наявності з бази
export const RecommendedProducts = ({ title, count = 6 }: { title: string; count?: number }) => {
	const { data: products } = useRequest(signal => fetchRecommended(count, signal), [count]);

	if (!products?.length) return null;

	return (
		<div>
			{title && <SectionTitle title={title} />}
			<ul className='grid grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4 3xl:gap-8'>
				{products.map(product => (
					<li key={product.id}>
						<ProductTile product={product} />
					</li>
				))}
			</ul>
		</div>
	);
};
