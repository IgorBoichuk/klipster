'use client';
import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSite } from '@/app/providers/SiteProvider';
import { Logo } from './Logo';

interface CategoryCardProps {
	title: string;
	href: string;
	image: string | null;
	count?: number;
}

export const CategoryCard = ({ image, title, href, count }: CategoryCardProps) => {
	const { settings } = useSite();
	const [imageFailed, setImageFailed] = useState(false);
	const hasImage = Boolean(image) && !imageFailed;

	return (
		<Link href={href} className='relative block rounded-xl shadow-md overflow-hidden h-full bg-cwhite group'>
			<div className='relative aspect-square'>
				{hasImage ? (
					<Image
						src={image!}
						alt={title}
						fill
						sizes='(min-width: 2560px) 15vw, (min-width: 1024px) 20vw, (min-width: 768px) 30vw, 50vw'
						className='object-contain p-2 transition-transform group-hover:scale-105'
						onError={() => setImageFailed(true)}
					/>
				) : (
					// Фото категорії немає — показуємо логотип магазину
					<div className='absolute inset-x-[15%] top-[15%] bottom-[35%] opacity-60'>
						<div className='relative h-full w-full [&>img]:object-contain [&>img]:object-center'>
							<Logo settings={settings} />
						</div>
					</div>
				)}
			</div>
			<div className='absolute flex flex-col justify-center items-center inset-x-0 bottom-0 bg-slate-500 bg-opacity-15 backdrop-blur-md rounded-b-xl w-full min-h-[20%] px-1 py-1'>
				<p className='leading-tight text-sm md:text-base 3xl:text-2xl text-center'>{title}</p>
				{count !== undefined && <p className='text-xs 3xl:text-base text-slate-600'>{count} товарів</p>}
			</div>
		</Link>
	);
};
