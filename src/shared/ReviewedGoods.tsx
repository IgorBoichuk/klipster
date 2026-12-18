'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { SectionTitle } from './SectionTitle';
import { ProductCarousel } from './ProductCarousel';
import { readViewedProducts, syncViewedProducts, VIEWED_EVENT, VIEWED_STORAGE_KEY } from '@/helpers/viewedProducts';
import { fetchProductsByIds } from '@/helpers/api';
import type { ProductSummary } from '@/types';

const MAX_ITEMS = 24;

// Останні переглянуті товари (до 24, зберігаються в браузері користувача) — карусель з ручною прокруткою.
// Браузер пам'ятає лише знімки товарів, тому перед показом список звіряється з сервером:
// видалені й вимкнені товари зникають, ціни й наявність — актуальні
export const ReviewedGoods = ({ title }: { title: string }) => {
	const [products, setProducts] = useState<ProductSummary[]>([]);
	const pathname = usePathname();
	// Список id, який уже звірено (або звіряється) — щоб не питати сервер на кожному переході
	const checkedKey = useRef<string | null>(null);
	const request = useRef<AbortController | null>(null);

	const update = useRef(() => {
		const ids = readViewedProducts()
			.slice(0, MAX_ITEMS)
			.map(item => item.id);
		const key = ids.join(',');
		if (key === checkedKey.current) return;
		checkedKey.current = key;
		request.current?.abort();
		if (ids.length === 0) {
			setProducts([]);
			return;
		}
		const controller = new AbortController();
		request.current = controller;
		fetchProductsByIds(ids, controller.signal)
			.then(fresh => {
				syncViewedProducts(ids, fresh);
				// Після очищення список міг змінитися — запам'ятовуємо вже його, щоб не звіряти вдруге
				checkedKey.current = readViewedProducts()
					.slice(0, MAX_ITEMS)
					.map(item => item.id)
					.join(',');
				setProducts(fresh);
			})
			.catch(() => {
				if (controller.signal.aborted) return;
				// Сервер недоступний — не показуємо неперевірене, спробуємо на наступному переході
				checkedKey.current = null;
			});
	}).current;

	useEffect(() => {
		// Товар відкрили в іншій вкладці — оновлюємося і тут
		const onStorage = (event: StorageEvent) => {
			if (event.key === null || event.key === VIEWED_STORAGE_KEY) update();
		};
		// Повернення «Назад» зі збереженої браузером сторінки або перехід на цю вкладку
		const onVisible = () => {
			if (document.visibilityState === 'visible') update();
		};
		window.addEventListener(VIEWED_EVENT, update);
		window.addEventListener('storage', onStorage);
		window.addEventListener('pageshow', update);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			window.removeEventListener(VIEWED_EVENT, update);
			window.removeEventListener('storage', onStorage);
			window.removeEventListener('pageshow', update);
			document.removeEventListener('visibilitychange', onVisible);
			request.current?.abort();
		};
	}, [update]);

	// Кожен перехід на іншу сторінку — перечитати список (сервер питаємо, лише якщо він змінився)
	useEffect(() => {
		update();
	}, [pathname, update]);

	if (products.length === 0) return null;

	return (
		<div className='pb-10 3xl:pb-16'>
			<SectionTitle title={title} />
			<ProductCarousel products={products} label={title} />
		</div>
	);
};
