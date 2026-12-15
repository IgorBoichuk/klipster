'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import useCategories from '../hooks/useCategories';
import { RecommendedProducts } from '@/shared/RecommendedProducts';
import { AllCategories } from '@/shared/AllCategories';
import FilterBySection from '@/shared/FilterBySection';
import { Loader } from '@/shared/Loader';

const Categories = () => {
	const searchParams = useSearchParams();
	const sectionSlug = searchParams?.get('section') || null;

	// Один виклик хука на сторінку: і фільтр, і список отримують однакові дані
	const { filteredCategories, sections, selectedSection, isLoading, error } = useCategories(sectionSlug);

	return (
		<>
			<div className='grid grid-cols-1 lg:grid-cols-7 3xl:grid-cols-8 gap-4 3xl:gap-8'>
				<div className='hidden lg:block col-span-1'>
					<FilterBySection sections={sections} activeSlug={sectionSlug} />
				</div>
				<div className='lg:col-span-6 3xl:col-span-7'>
					{isLoading ? (
						<Loader />
					) : error ? (
						<p className='py-6 text-red-600'>Не вдалося завантажити категорії</p>
					) : (
						<>
							<AllCategories title={selectedSection?.name ?? 'Всі категорії'} categories={filteredCategories} />
							{selectedSection && (
								<Link
									href={`/categories/${encodeURIComponent(selectedSection.slug)}`}
									className='inline-block mt-6 rounded-xl bg-cyellow px-4 py-2 3xl:px-6 3xl:py-3 3xl:text-xl'
								>
									Усі товари розділу ({selectedSection.productCount})
								</Link>
							)}
						</>
					)}
				</div>
			</div>
			<RecommendedProducts title='Рекомендовані товари' />
		</>
	);
};

export default Categories;
