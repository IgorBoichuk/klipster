'use client';
import { useEffect, useState } from 'react';
import { SectionTitle } from './SectionTitle';
import { ProductTile } from './ProductCard';
import { readViewedProducts, VIEWED_EVENT } from '@/helpers/viewedProducts';
import type { ProductSummary } from '@/types';

// Останні переглянуті товари (зберігаються в браузері користувача)
export const ReviewedGoods = ({ title }: { title: string }) => {
	const [products, setProducts] = useState<ProductSummary[]>([]);

	useEffect(() => {
		const update = () => setProducts(readViewedProducts());
		update();
		window.addEventListener(VIEWED_EVENT, update);
		return () => window.removeEventListener(VIEWED_EVENT, update);
	}, []);

	if (products.length === 0) return null;

	return (
		<div className='pb-10 3xl:pb-16'>
			<SectionTitle title={title} />
			<ul className='grid grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4 3xl:gap-8'>
				{products.slice(0, 6).map(product => (
					<li key={product.id}>
						<ProductTile product={product} />
					</li>
				))}
			</ul>
		</div>
	);
};
