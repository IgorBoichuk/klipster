import Link from 'next/link';
import { cn } from '@/config';
import type { Category } from '@/types';

interface FilterBySectionProps {
	sections: Category[];
	activeSlug: string | null;
}

const buttonClass = (isActive: boolean) =>
	cn(
		'block border rounded-xl p-2 text-sm 3xl:text-xl 3xl:p-4 text-center',
		isActive ? 'bg-cyellow text-cwhite' : 'bg-cwhite text-cblack hover:border-cyellow'
	);

// Активний розділ визначається з URL, тому підсвічування коректне і після переходу з головної
const FilterBySection = ({ sections, activeSlug }: FilterBySectionProps) => {
	return (
		<nav className='grid grid-cols-1 gap-4 3xl:gap-6 py-4'>
			<Link href='/categories' className={buttonClass(!activeSlug)}>
				Всі категорії
			</Link>
			{sections.map(section => (
				<Link
					key={section.id}
					href={`/categories?section=${encodeURIComponent(section.slug)}`}
					className={buttonClass(activeSlug === section.slug)}
				>
					{section.name}
				</Link>
			))}
		</nav>
	);
};

export default FilterBySection;
