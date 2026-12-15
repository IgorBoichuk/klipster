'use client';
import { SectionTitle } from './SectionTitle';
import { CategoryCard } from './CategoryCard';
import { Loader } from './Loader';
import useCategories from '@/app/hooks/useCategories';

// Кореневі розділи каталогу на головній
export const Sections = () => {
	const { sections, isLoading, error } = useCategories();

	return (
		<div>
			<SectionTitle title='Розділи' />
			{isLoading && <Loader />}
			{error && <p className='text-red-600'>Не вдалося завантажити розділи</p>}
			<ul className='grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 3xl:grid-cols-5 3xl:gap-8'>
				{sections.map(section => (
					<li key={section.id} className='h-full'>
						<CategoryCard
							title={section.name}
							image={section.image}
							count={section.productCount}
							href={`/categories?section=${encodeURIComponent(section.slug)}`}
						/>
					</li>
				))}
			</ul>
		</div>
	);
};
