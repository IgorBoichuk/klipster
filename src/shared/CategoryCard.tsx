import Image from 'next/image';
import Link from 'next/link';
import Placeholder from '../../public/images/clipsest.png';

interface CategoryCardProps {
	title: string;
	href: string;
	image: string | null;
	count?: number;
}

export const CategoryCard = ({ image, title, href, count }: CategoryCardProps) => {
	return (
		<Link href={href} className='relative block rounded-xl shadow-md overflow-hidden h-full bg-cwhite group'>
			<div className='relative aspect-square'>
				<Image
					src={image ?? Placeholder}
					alt={title}
					fill
					sizes='(min-width: 2560px) 15vw, (min-width: 1024px) 20vw, (min-width: 768px) 30vw, 50vw'
					className='object-contain p-2 transition-transform group-hover:scale-105'
				/>
			</div>
			<div className='absolute flex flex-col justify-center items-center inset-x-0 bottom-0 bg-slate-500 bg-opacity-15 backdrop-blur-md rounded-b-xl w-full min-h-[20%] px-1 py-1'>
				<p className='leading-tight text-sm md:text-base 3xl:text-2xl text-center'>{title}</p>
				{count !== undefined && <p className='text-xs 3xl:text-base text-slate-600'>{count} товарів</p>}
			</div>
		</Link>
	);
};
