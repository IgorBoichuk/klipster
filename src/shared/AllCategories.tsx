import { CategoryCard } from './CategoryCard';
import type { Category } from '@/types';

interface AllCategoriesProps {
	title?: string;
	categories: Category[];
}

export const AllCategories = ({ title, categories }: AllCategoriesProps) => {
	return (
		<div>
			{title && <h2 className='text-2xl 3xl:text-4xl text-red-600 py-4 3xl:py-8'>{title}</h2>}
			<ul className='grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 3xl:grid-cols-5 3xl:gap-8'>
				{categories.map(category => (
					<li key={category.id} className='h-full'>
						<CategoryCard
							title={category.name}
							image={category.image}
							count={category.productCount}
							href={`/categories/${encodeURIComponent(category.slug)}`}
						/>
					</li>
				))}
			</ul>
		</div>
	);
};
