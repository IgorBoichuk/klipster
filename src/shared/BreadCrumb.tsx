import Image from 'next/image';
import Link from 'next/link';
import Home from '../../public/svg/home.svg';
import type { CategoryRef } from '@/types';

interface BreadCrumbProps {
	items: CategoryRef[]; // шлях від розділу до поточної категорії
	current?: string; // назва товару, якщо це сторінка товару
}

const Separator = () => <span className='text-gray-500'>›</span>;

export const BreadCrumb = ({ items, current }: BreadCrumbProps) => {
	return (
		<nav
			aria-label='Навігація'
			className='flex flex-wrap items-center gap-x-2 gap-y-1 3xl:gap-x-4 bg-gray-100 p-4 3xl:p-6 rounded-lg shadow-md text-sm md:text-base 3xl:text-xl'
		>
			<Link href='/' aria-label='На головну' className='shrink-0'>
				<Image src={Home} alt='' className='3xl:w-8 3xl:h-8' />
			</Link>
			<Separator />
			<Link href='/categories' className='text-black font-semibold hover:text-gray-700'>
				Категорії
			</Link>
			{items.map((item, index) => {
				const isLast = index === items.length - 1 && !current;
				return (
					<span key={item.id} className='flex items-center gap-2 3xl:gap-4'>
						<Separator />
						{isLast ? (
							<span className='text-gray-600'>{item.name}</span>
						) : (
							<Link href={`/categories/${encodeURIComponent(item.slug)}`} className='text-black hover:text-gray-700'>
								{item.name}
							</Link>
						)}
					</span>
				);
			})}
			{current && (
				<>
					<Separator />
					<span className='text-gray-600 truncate max-w-full'>{current}</span>
				</>
			)}
		</nav>
	);
};

export default BreadCrumb;
