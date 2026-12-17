'use client';
import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import Placeholder from '../../public/logo/logo.svg'; // фото немає — логотип магазину
import { useCart } from '@/app/providers/CartContext';
import { QuantityInput } from './QuantityInput';
import { cn, formatPrice } from '@/config';
import type { ProductSummary } from '@/types';

export const ProductCard = ({ product }: { product: ProductSummary }) => {
	const { id, name, sku, price, image, inStock, stockStatus, url, imageAlt } = product;
	const [quantity, setQuantity] = useState(1);
	const [imageFailed, setImageFailed] = useState(false);
	const { addToCart } = useCart();
	const canBuy = inStock && price > 0;

	return (
		<div className='flex flex-col rounded-xl shadow-md overflow-hidden h-full bg-cwhite'>
			<Link href={url} className='relative block aspect-square'>
				<Image
					src={!image || imageFailed ? Placeholder : image}
					alt={imageAlt || name}
					fill
					sizes='(min-width: 2560px) 14vw, (min-width: 1366px) 18vw, (min-width: 768px) 30vw, 50vw'
					className={!image || imageFailed ? 'object-contain p-8' : 'object-contain p-2'}
					onError={() => setImageFailed(true)} // заглушка, якщо фото немає на сервері
				/>
			</Link>
			<div className='w-4/5 h-px bg-slate-300 mx-auto'></div>
			<div className='p-3 3xl:p-6 flex flex-col gap-2 3xl:gap-3 flex-1 text-xs 3xl:text-lg'>
				<Link href={url} className='line-clamp-3 hover:text-amber-600 font-medium'>
					{name}
				</Link>
				<p className='text-slate-500'>Артикул: {sku}</p>
				<p className={cn('font-medium', inStock ? 'text-green-700' : 'text-red-600')}>{stockStatus}</p>
				<div className='mt-auto grid grid-cols-2 gap-2 items-center'>
					<p className='text-sm 3xl:text-xl font-semibold'>{price > 0 ? formatPrice(quantity * price) : formatPrice(0)}</p>
					{canBuy && <QuantityInput value={quantity} onChange={setQuantity} custom='h-9 3xl:h-12' />}
				</div>
				<button
					type='button'
					disabled={!canBuy}
					className='add-to-cart rounded-xl bg-amber-300 h-9 w-28 3xl:h-12 3xl:w-40 m-auto disabled:bg-cgray disabled:cursor-not-allowed'
					onClick={() => addToCart({ id, title: name, image: image ?? Placeholder.src, price, article: sku, quantity })}
				>
					В корзину
				</button>
			</div>
		</div>
	);
};

// Компактна картка для «Рекомендованих» і «Ви переглядали»
export const ProductTile = ({ product }: { product: ProductSummary }) => (
	<Link href={product.url} className='flex flex-col h-full rounded-xl shadow-md overflow-hidden bg-cwhite hover:shadow-lg'>
		<div className='relative aspect-square'>
			<Image
				src={product.image ?? Placeholder}
				alt={product.imageAlt || product.name}
				fill
				sizes='(min-width: 1024px) 15vw, (min-width: 768px) 20vw, 33vw'
				className={product.image ? 'object-contain p-2' : 'object-contain p-8'}
			/>
		</div>
		<div className='p-2 3xl:p-4 flex flex-col gap-1 flex-1 text-xs 3xl:text-lg'>
			<p className='line-clamp-2'>{product.name}</p>
			<p className='mt-auto font-semibold'>{formatPrice(product.price)}</p>
		</div>
	</Link>
);
