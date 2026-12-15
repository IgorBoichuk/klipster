import { ProductCard } from './ProductCard';
import type { ProductSummary } from '@/types';

export const Articles = ({ products }: { products: ProductSummary[] }) => {
	return (
		<ul className='grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 3xl:grid-cols-6 3xl:gap-8'>
			{products.map(product => (
				<li key={product.id} className='h-full'>
					<ProductCard product={product} />
				</li>
			))}
		</ul>
	);
};
