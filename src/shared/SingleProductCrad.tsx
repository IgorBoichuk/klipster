'use client';
import { Fragment, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { ProductAttribute } from '@/types';
import useSingleProduct from '@/app/hooks/useSingleProduct';
import { useCart } from '@/app/providers/CartContext';
import { addViewedProduct } from '@/helpers/viewedProducts';
import { cn, formatPrice } from '@/config';
import { QuantityInput } from './QuantityInput';
import { Loader } from './Loader';
import { ErrorPage } from './ErrorPage';
import BreadCrumb from './BreadCrumb';
import Placeholder from '../../public/images/avatar/avatar2.png';

interface CharacteristicProps {
	attribute: ProductAttribute;
	categorySlug?: string; // категорія товару — туди ведуть посилання-фільтри
}

const Characteristic = ({ attribute, categorySlug }: CharacteristicProps) => {
	const { name, value, filterKey, values } = attribute;
	const isFilter = Boolean(categorySlug && filterKey && values?.length);

	return (
		<div className='flex items-end gap-1'>
			<span className='shrink-0 text-slate-500'>{name}</span>
			<div className='flex-1 min-w-4 border-b-2 border-dotted border-gray-300 mb-1'></div>
			<span className='text-right max-w-[60%]'>
				{isFilter
					? values!.map((item, index) => (
							<Fragment key={item}>
								{index > 0 && ', '}
								<Link
									href={`/categories/${encodeURIComponent(categorySlug!)}?${new URLSearchParams({ [filterKey!]: item })}`}
									title={`Показати товари категорії: ${name} — ${item}`}
									className='text-amber-700 underline decoration-dotted underline-offset-2 hover:text-amber-500'
								>
									{item}
								</Link>
							</Fragment>
					  ))
					: value}
			</span>
		</div>
	);
};

export const SingleProductCrad = () => {
	const [quantity, setQuantity] = useState(1);
	const [activeImage, setActiveImage] = useState(0);
	const { singleProduct: product, error } = useSingleProduct();
	const { addToCart } = useCart();

	useEffect(() => {
		if (product) {
			addViewedProduct(product);
			setActiveImage(0);
			setQuantity(1);
		}
	}, [product]);

	if (error) {
		return <ErrorPage message='Товар не знайдено' />;
	}

	if (!product) {
		return <Loader />;
	}

	const canBuy = product.inStock && product.price > 0;
	const mainImage = product.images[activeImage] ?? product.image;

	return (
		<div className='pt-4'>
			<BreadCrumb items={product.breadcrumbs} current={product.name} />

			<div className='grid grid-cols-1 md:grid-cols-2 gap-6 3xl:gap-12 rounded-xl shadow-md bg-cwhite text-cblack p-6 3xl:p-12 mt-6'>
				{/* Галерея */}
				<div>
					<div className='relative aspect-square w-full max-w-[600px] 3xl:max-w-[900px] mx-auto'>
						<Image
							src={mainImage ?? Placeholder}
							alt={product.name}
							fill
							priority
							sizes='(min-width: 768px) 50vw, 100vw'
							className='object-contain'
						/>
					</div>
					{product.images.length > 1 && (
						<ul className='flex gap-2 3xl:gap-4 mt-4 overflow-x-auto'>
							{product.images.map((image, index) => (
								<li key={image}>
									<button
										type='button'
										onClick={() => setActiveImage(index)}
										aria-label={`Фото ${index + 1}`}
										className={cn(
											'relative block w-16 h-16 3xl:w-24 3xl:h-24 rounded border-2',
											index === activeImage ? 'border-cyellow' : 'border-transparent'
										)}
									>
										<Image src={image} alt='' fill sizes='96px' className='object-contain' />
									</button>
								</li>
							))}
						</ul>
					)}
				</div>

				{/* Інформація про товар */}
				<div className='grid grid-cols-1 gap-3 3xl:gap-5 content-start 3xl:text-xl'>
					<h1 className='text-2xl xl:text-[28px] 3xl:text-[40px] leading-tight font-medium'>{product.name}</h1>
					<div className='flex flex-wrap justify-between gap-x-4 gap-y-1 text-base xl:text-xl 3xl:text-2xl text-slate-500'>
						{product.manufacturer && <p>Бренд: {product.manufacturer}</p>}
						<p>Артикул: {product.sku}</p>
					</div>
					<p className={cn('font-medium', product.inStock ? 'text-green-700' : 'text-red-600')}>{product.stockStatus}</p>
					<div className='grid grid-cols-2 gap-4 items-center py-2'>
						<p className='text-2xl 3xl:text-4xl font-semibold'>
							{formatPrice(canBuy ? quantity * product.price : product.price)}
						</p>
						{canBuy && <QuantityInput value={quantity} onChange={setQuantity} custom='h-10 3xl:h-14' />}
					</div>
					<button
						type='button'
						disabled={!canBuy}
						className='add-to-cart rounded-xl bg-amber-300 h-10 3xl:h-14 w-4/5 m-auto disabled:bg-cgray disabled:cursor-not-allowed'
						onClick={() =>
							addToCart({
								id: product.id,
								title: product.name,
								image: product.image ?? Placeholder.src,
								price: product.price,
								article: product.sku,
								quantity,
							})
						}
					>
						В корзину
					</button>

					{product.attributes.length > 0 && (
						<>
							<h2 className='text-lg 3xl:text-2xl font-semibold pt-2'>Характеристики</h2>
							<div className='grid gap-2'>
								{product.attributes.map(attribute => (
									<Characteristic
										key={attribute.name}
										attribute={attribute}
										categorySlug={product.breadcrumbs.at(-1)?.slug}
									/>
								))}
							</div>
						</>
					)}
				</div>

				{/* Опис — HTML з адмінки OpenCart, очищений на сервері */}
				{product.description && (
					<div className='md:col-span-2 3xl:text-xl'>
						<h2 className='text-lg 3xl:text-2xl font-semibold pb-2'>Опис</h2>
						<div className='product-description' dangerouslySetInnerHTML={{ __html: product.description }} />
					</div>
				)}
			</div>
		</div>
	);
};
