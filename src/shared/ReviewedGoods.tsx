'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { SectionTitle } from './SectionTitle';
import { ProductCarousel } from './ProductCarousel';
import { readViewedProducts, VIEWED_EVENT, VIEWED_STORAGE_KEY } from '@/helpers/viewedProducts';
import type { ProductSummary } from '@/types';

// Останні переглянуті товари (до 24, зберігаються в браузері користувача) — карусель з ручною прокруткою
export const ReviewedGoods = ({ title }: { title: string }) => {
	const [products, setProducts] = useState<ProductSummary[]>([]);
	const pathname = usePathname();

	useEffect(() => {
		const update = () => setProducts(readViewedProducts());
		// Товар відкрили в іншій вкладці — оновлюємося і тут
		const onStorage = (event: StorageEvent) => {
			if (event.key === null || event.key === VIEWED_STORAGE_KEY) update();
		};
		// Повернення «Назад» зі збереженої браузером сторінки або перехід на цю вкладку
		const onVisible = () => {
			if (document.visibilityState === 'visible') update();
		};
		update();
		window.addEventListener(VIEWED_EVENT, update);
		window.addEventListener('storage', onStorage);
		window.addEventListener('pageshow', update);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			window.removeEventListener(VIEWED_EVENT, update);
			window.removeEventListener('storage', onStorage);
			window.removeEventListener('pageshow', update);
			document.removeEventListener('visibilitychange', onVisible);
		};
	}, []);

	// Кожен перехід на іншу сторінку — перечитати список
	useEffect(() => {
		setProducts(readViewedProducts());
	}, [pathname]);

	if (products.length === 0) return null;

	return (
		<div className='pb-10 3xl:pb-16'>
			<SectionTitle title={title} />
			<ProductCarousel products={products.slice(0, 24)} label={title} />
		</div>
	);
};
