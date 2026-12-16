'use client';

import useCategories from '../hooks/useCategories';
import { RecommendedProducts } from '@/shared/RecommendedProducts';
import { AllCategories } from '@/shared/AllCategories';
import FilterBySection from '@/shared/FilterBySection';
import { Loader } from '@/shared/Loader';

// Усі категорії першого рівня; розділ відкривається власною сторінкою /categories/<розділ> одразу з товарами
export const CategoriesView = () => {
	const { filteredCategories, sections, isLoading, error } = useCategories();

	return (
		<>
			<div className='grid grid-cols-1 lg:grid-cols-7 3xl:grid-cols-8 gap-4 3xl:gap-8'>
				<div className='hidden lg:block col-span-1'>
					<FilterBySection sections={sections} activeSlug={null} />
				</div>
				<div className='lg:col-span-6 3xl:col-span-7'>
					{isLoading ? (
						<Loader />
					) : error ? (
						<p className='py-6 text-red-600'>Не вдалося завантажити категорії</p>
					) : (
						<AllCategories title='Всі категорії' categories={filteredCategories} />
					)}
				</div>
			</div>
			<RecommendedProducts title='Рекомендовані товари' />
		</>
	);
};
